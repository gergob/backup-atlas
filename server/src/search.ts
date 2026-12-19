import { Hono } from 'hono'
import { catalogChanged, db } from './db.js'
import { ENTRY_COLUMNS, toEntry, type EntryRow, type SearchResult } from './entries.js'
import { BadRequest, offsetParam, parseId, readJson } from './http.js'
import { KINDS, kindCaseSql, kindSql, type Kind } from './kinds.js'

// What to look for: name text plus optional filters. The same shape is kept in the URL and in
// saved searches (as JSON, without q).
export type Filters = {
  q: string
  kind: Kind[]
  taken_from: number | null // ms since epoch; files without a date taken use their modified time
  taken_to: number | null
  camera: string[] // camera model as stored in meta (make when there's no model)
  size_min: number | null // bytes
  size_max: number | null
  disc: string[] // disc names
  sort: Sort
}

const SORTS = ['relevance', 'taken', 'size', 'name'] as const
type Sort = (typeof SORTS)[number]

type Facet = 'kind' | 'camera' | 'disc'

const PAGE = 100

const num = (v: unknown) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map(String).filter(Boolean).slice(0, 50)

// From URL query values or a saved search's JSON. Unknown kinds and sorts are dropped.
export function parseFilters(get: (key: string) => unknown): Filters {
  const sort = String(get('sort') ?? '')
  return {
    q: String(get('q') ?? '').trim(),
    kind: list(get('kind')).filter((k): k is Kind => (KINDS as string[]).includes(k)),
    taken_from: num(get('taken_from')),
    taken_to: num(get('taken_to')),
    camera: list(get('camera')),
    size_min: num(get('size_min')),
    size_max: num(get('size_max')),
    disc: list(get('disc')),
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as Sort) : 'relevance',
  }
}

export const hasCriteria = (f: Filters) =>
  !!(f.q || f.kind.length || f.taken_from !== null || f.taken_to !== null || f.camera.length ||
    f.size_min !== null || f.size_max !== null || f.disc.length)

// The camera an entry was taken with, as filters and facets name it.
const CAMERA_SQL = `coalesce(json_extract(e.meta, '$.model'), json_extract(e.meta, '$.make'))`

// FROM and WHERE for a search. `skip` leaves one filter out, for that filter's menu counts.
function buildQuery(f: Filters, skip?: Facet) {
  const where: string[] = []
  const params: (string | number)[] = []
  let from = 'entries e JOIN discs d ON d.id = e.disc_id'

  // Each word must appear in the name. Words of 3+ characters use the trigram index; shorter
  // ones can't, so they become LIKE filters (which, like the index, ignore ASCII case).
  const words = f.q.split(/\s+/).filter(Boolean)
  const long = words.filter((w) => w.length >= 3)
  if (long.length) {
    from = 'entries_fts fts JOIN entries e ON e.id = fts.rowid JOIN discs d ON d.id = e.disc_id'
    where.push('entries_fts MATCH ?')
    params.push(long.map((w) => `"${w.replaceAll('"', '""')}"`).join(' AND '))
  }
  for (const w of words.filter((w) => w.length < 3)) {
    where.push("e.name LIKE ? ESCAPE '\\'")
    params.push(`%${w.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`)
  }

  if (f.kind.length && skip !== 'kind') where.push(`(${f.kind.map((k) => kindSql(k)).join(' OR ')})`)
  if (f.taken_from !== null || f.taken_to !== null) {
    where.push('e.is_dir = 0')
    if (f.taken_from !== null) {
      where.push('coalesce(e.taken, e.modified) >= ?')
      params.push(f.taken_from)
    }
    if (f.taken_to !== null) {
      where.push('coalesce(e.taken, e.modified) <= ?')
      params.push(f.taken_to)
    }
  }
  if (f.camera.length && skip !== 'camera') {
    where.push(`e.meta IS NOT NULL AND ${CAMERA_SQL} IN (${f.camera.map(() => '?').join(', ')})`)
    params.push(...f.camera)
  }
  if (f.size_min !== null || f.size_max !== null) {
    where.push('e.is_dir = 0')
    if (f.size_min !== null) {
      where.push('e.size >= ?')
      params.push(f.size_min)
    }
    if (f.size_max !== null) {
      where.push('e.size <= ?')
      params.push(f.size_max)
    }
  }
  if (f.disc.length && skip !== 'disc') {
    where.push(`d.name IN (${f.disc.map(() => '?').join(', ')})`)
    params.push(...f.disc)
  }
  return { from, where: where.length ? `WHERE ${where.join(' AND ')}` : '', params }
}

function orderBy(f: Filters): { sql: string; params: string[] } {
  switch (f.sort) {
    case 'taken':
      return { sql: 'coalesce(e.taken, e.modified) IS NULL, coalesce(e.taken, e.modified) DESC, e.id', params: [] }
    case 'size':
      return { sql: 'e.size DESC, e.id', params: [] }
    case 'name':
      return { sql: 'e.name COLLATE NOCASE, e.id', params: [] }
    default:
      // Relevance: the exact name, then names starting with the text, then the rest by name.
      if (!f.q) return { sql: 'e.name COLLATE NOCASE, e.id', params: [] }
      return {
        sql: `(e.name = ? COLLATE NOCASE) DESC, (e.name LIKE ? ESCAPE '\\') DESC, e.name COLLATE NOCASE, e.id`,
        params: [f.q, `${f.q.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`],
      }
  }
}

export function countMatches(f: Filters): number {
  if (!hasCriteria(f)) return 0
  const { from, where, params } = buildQuery(f)
  return (db.prepare(`SELECT count(*) AS n FROM ${from} ${where}`).get(...params) as { n: number }).n
}

export function search(f: Filters, offset: number) {
  if (!hasCriteria(f)) return { items: [], has_more: false, total: 0 }
  const { from, where, params } = buildQuery(f)
  const order = orderBy(f)
  const rows = db
    .prepare(
      `SELECT ${ENTRY_COLUMNS}, d.name AS disc_name FROM ${from} ${where}
       ORDER BY ${order.sql} LIMIT ? OFFSET ?`,
    )
    .all(...params, ...order.params, PAGE + 1, offset) as (EntryRow & { disc_name: string })[]
  return {
    items: rows.slice(0, PAGE).map(toEntry) as SearchResult[],
    has_more: rows.length > PAGE,
    total: offset === 0 && rows.length <= PAGE ? rows.length : countMatches(f),
  }
}

// Counts for the filter menus: each one counts with every filter but its own.
function facets(f: Filters) {
  const run = <T>(skip: Facet, select: string, group: string, extra = '') => {
    const { from, where, params } = buildQuery(f, skip)
    const cond = extra ? (where ? `${where} AND ${extra}` : `WHERE ${extra}`) : where
    return db.prepare(`SELECT ${select}, count(*) AS count FROM ${from} ${cond} GROUP BY ${group} ORDER BY count DESC`).all(...params) as T[]
  }
  const kinds = run<{ kind: string; count: number }>('kind', `${kindCaseSql()} AS kind`, '1') // by position: discs have a kind too
  const cameras = run<{ camera: string; make: string | null; model: string | null; count: number }>(
    'camera',
    `${CAMERA_SQL} AS camera, max(json_extract(e.meta, '$.make')) AS make, max(json_extract(e.meta, '$.model')) AS model`,
    'camera',
    `e.meta IS NOT NULL AND ${CAMERA_SQL} IS NOT NULL`,
  ).slice(0, 200)
  const discs = run<{ disc: string; count: number }>('disc', 'd.name AS disc', 'd.name')
  return { kinds: kinds.filter((k) => k.kind !== 'other'), cameras, discs }
}

type SavedRow = { id: number; name: string; query: string; filters: string; created_at: string }

// A saved search's filters as stored: everything but the text, with empty values left out.
function storedFilters(f: Filters): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(f)) {
    if (key === 'q' || value === null || (Array.isArray(value) && !value.length)) continue
    if (key === 'sort' && value === 'relevance') continue
    out[key] = value
  }
  return out
}

function savedFilters(row: SavedRow): Filters {
  let stored: Record<string, unknown> = {}
  try {
    stored = JSON.parse(row.filters) as Record<string, unknown>
  } catch {
    // A damaged row searches by its text alone.
  }
  return parseFilters((key) => (key === 'q' ? row.query : stored[key]))
}

const toSaved = (row: SavedRow) => {
  const filters = savedFilters(row)
  return { id: row.id, name: row.name, query: row.query, filters: storedFilters(filters), count: countMatches(filters) }
}

function parseSavedName(v: unknown): string {
  if (typeof v !== 'string' || !v.trim()) throw new BadRequest('name is required')
  return v.trim().slice(0, 200)
}

const getSaved = (id: number) => db.prepare('SELECT * FROM saved_searches WHERE id = ?').get(id) as SavedRow | undefined

export const searchRoutes = new Hono()
  .get('/search', (c) => {
    const f = parseFilters((key) => c.req.queries(key) ?? undefined)
    return c.json(search(f, offsetParam(c.req.query('offset'))))
  })
  .get('/search/facets', (c) => c.json(facets(parseFilters((key) => c.req.queries(key) ?? undefined))))
  .get('/saved-searches', (c) => {
    const rows = db.prepare('SELECT * FROM saved_searches ORDER BY name COLLATE NOCASE, id').all() as SavedRow[]
    return c.json(rows.map(toSaved))
  })
  .post('/saved-searches', async (c) => {
    const body = await readJson(c)
    const raw = (body.filters ?? {}) as Record<string, unknown>
    const filters = parseFilters((key) => (key === 'q' ? body.query : raw[key]))
    if (!hasCriteria(filters)) throw new BadRequest('a saved search needs text or a filter')
    const { lastInsertRowid } = db
      .prepare('INSERT INTO saved_searches (name, query, filters) VALUES (?, ?, ?)')
      .run(parseSavedName(body.name), filters.q, JSON.stringify(storedFilters(filters)))
    catalogChanged('no entries')
    return c.json(toSaved(getSaved(Number(lastInsertRowid))!), 201)
  })
  .patch('/saved-searches/:id', async (c) => {
    const id = parseId(c.req.param('id'), 'saved search id')
    const body = await readJson(c)
    if (!getSaved(id)) return c.json({ error: 'Saved search not found' }, 404)
    db.prepare('UPDATE saved_searches SET name = ? WHERE id = ?').run(parseSavedName(body.name), id)
    catalogChanged('no entries')
    return c.json(toSaved(getSaved(id)!))
  })
  .delete('/saved-searches/:id', (c) => {
    const id = parseId(c.req.param('id'), 'saved search id')
    const { changes } = db.prepare('DELETE FROM saved_searches WHERE id = ?').run(id)
    if (!changes) return c.json({ error: 'Saved search not found' }, 404)
    catalogChanged('no entries')
    return c.body(null, 204)
  })
