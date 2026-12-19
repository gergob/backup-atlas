import { Hono } from 'hono'
import { catalogVersion, db } from './db.js'
import { ENTRY_COLUMNS, toEntry, type EntryRow, type SearchResult } from './entries.js'
import { offsetParam, parseId } from './http.js'
import { KINDS, KIND_EXTS, extOf, type Kind } from './kinds.js'

// Backup copies: a file is "the same" on two discs when its name (ignoring case) and size match.
// The app never reads whole files, so there is no hash. Folders aren't compared, empty files
// are left out, and ZIP contents count. Copies on one disc don't make a file backed up.

// SQLite's NOCASE folds ASCII letters only; keys must fold the same way.
const fold = (name: string) => name.replace(/[A-Z]/g, (ch) => ch.toLowerCase())
const keyOf = (size: number, name: string) => `${size}\u0000${fold(name)}`

type Group = {
  name: string
  size: number
  ext: string
  copies: number // entries
  discIds: number[]
  inZip: boolean // at least one copy is inside a ZIP
}

type DiscCoverage = { disc_id: number; files: number; single_files: number; single_bytes: number; bytes: number }

type Analysis = {
  groups: Group[]
  byKey: Map<string, Group>
  discs: DiscCoverage[]
  copy_files: number // files with a copy on another disc
  copies: number
  copy_bytes: number // one copy of each
  single_files: number
  single_bytes: number
  covered_bytes: number // bytes on the discs (outside ZIPs) that have a copy elsewhere
  total_bytes: number
}

let cache: { version: number; analysis: Analysis } | null = null

// Worked out once per catalog change: a GROUP BY over the copies index, then one pass over the
// files on the discs themselves (outside ZIPs, like the disc totals).
function analyse(): Analysis {
  if (cache?.version === catalogVersion) return cache.analysis
  const rows = db
    .prepare(
      `SELECT min(name) AS name, size, count(*) AS copies, group_concat(DISTINCT disc_id) AS disc_ids,
              max(archive_id IS NOT NULL) AS in_zip
       FROM entries WHERE is_dir = 0 AND size > 0
       GROUP BY size, name COLLATE NOCASE HAVING count(DISTINCT disc_id) > 1`,
    )
    .all() as { name: string; size: number; copies: number; disc_ids: string; in_zip: number }[]
  const groups = rows.map<Group>((r) => ({
    name: r.name,
    size: r.size,
    ext: extOf(r.name),
    copies: r.copies,
    discIds: r.disc_ids.split(',').map(Number),
    inZip: !!r.in_zip,
  }))
  const byKey = new Map(groups.map((g) => [keyOf(g.size, g.name), g]))

  const discs = new Map<number, DiscCoverage>()
  let coveredBytes = 0
  let totalBytes = 0
  let singleFiles = 0
  let singleBytes = 0
  const files = db
    .prepare('SELECT disc_id, name, size FROM entries WHERE is_dir = 0 AND archive_id IS NULL')
    .raw()
    .iterate() as IterableIterator<[number, string, number]>
  for (const [discId, name, size] of files) {
    let d = discs.get(discId)
    if (!d) discs.set(discId, (d = { disc_id: discId, files: 0, single_files: 0, single_bytes: 0, bytes: 0 }))
    d.files++
    d.bytes += size
    totalBytes += size
    if (size > 0 && byKey.has(keyOf(size, name))) {
      coveredBytes += size
    } else {
      d.single_files++
      d.single_bytes += size
      singleFiles++
      singleBytes += size
    }
  }

  const analysis: Analysis = {
    groups,
    byKey,
    discs: [...discs.values()],
    copy_files: groups.length,
    copies: groups.reduce((n, g) => n + g.copies, 0),
    copy_bytes: groups.reduce((n, g) => n + g.size, 0),
    single_files: singleFiles,
    single_bytes: singleBytes,
    covered_bytes: coveredBytes,
    total_bytes: totalBytes,
  }
  cache = { version: catalogVersion, analysis }
  return analysis
}

export function hasCopyElsewhere(size: number, name: string) {
  return size > 0 && analyse().byKey.has(keyOf(size, name))
}

function kindOfExt(ext: string): Kind | 'other' {
  for (const kind of KINDS) {
    if (kind !== 'folder' && (KIND_EXTS[kind] as readonly string[]).includes(ext)) return kind
  }
  return 'other'
}

const GROUP_PAGE = 50

function listGroups(opts: { kind: string[]; disc: number[]; minCopies: number; sort: string; offset: number }) {
  let groups = analyse().groups
  if (opts.kind.length) groups = groups.filter((g) => opts.kind.includes(kindOfExt(g.ext)))
  if (opts.disc.length) groups = groups.filter((g) => g.discIds.some((id) => opts.disc.includes(id)))
  if (opts.minCopies > 2) groups = groups.filter((g) => g.copies >= opts.minCopies)
  const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  const sorted = [...groups].sort(
    opts.sort === 'name' ? byName
      : opts.sort === 'copies' ? (a, b) => b.copies - a.copies || b.size - a.size || byName(a, b)
      : (a, b) => b.size - a.size || byName(a, b),
  )
  const page = sorted.slice(opts.offset, opts.offset + GROUP_PAGE)
  const copiesOf = db.prepare(
    `SELECT ${ENTRY_COLUMNS}, d.name AS disc_name FROM entries e JOIN discs d ON d.id = e.disc_id
     WHERE e.is_dir = 0 AND e.size = ? AND e.name = ? COLLATE NOCASE
     ORDER BY d.name COLLATE NOCASE, e.path`,
  )
  return {
    total: groups.length,
    has_more: opts.offset + GROUP_PAGE < sorted.length,
    groups: page.map((g) => ({
      name: g.name,
      size: g.size,
      copies: g.copies,
      in_zip: g.inZip,
      entries: (copiesOf.all(g.size, g.name) as (EntryRow & { disc_name: string })[]).map(toEntry) as SearchResult[],
    })),
  }
}

// The folders whose files all have no copy on another disc, largest first. A folder is listed
// only when its parent doesn't qualify too, and never the disc root itself.
type FolderRow = { disc_id: number; id: number; path: string; files: number; bytes: number; kinds: string }

const LABELS: Record<string, string> = {
  photo: 'Photos', video: 'Videos', audio: 'Audio', document: 'Documents', archive: 'Archives', other: 'Other files',
}

function kindsLabel(counts: Map<string, number>): string {
  const total = [...counts.values()].reduce((a, b) => a + b, 0)
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).filter(([, n]) => n * 5 >= total).slice(0, 2)
  if (!top.length) return ''
  const words = top.map(([k]) => LABELS[k])
  return words.length === 2 ? `${words[0]} and ${words[1].toLowerCase()}` : words[0]
}

let folderCache: { version: number; rows: FolderRow[] } | null = null

function singleFolders(): FolderRow[] {
  if (folderCache?.version === catalogVersion) return folderCache.rows
  const { byKey } = analyse()
  const out: FolderRow[] = []
  const discIds = (db.prepare('SELECT id FROM discs').all() as { id: number }[]).map((d) => d.id)
  for (const discId of discIds) {
    type Node = { id: number; parent: number | null; path: string; files: number; single: number; bytes: number; kinds: Map<string, number> }
    const nodes = new Map<number, Node>()
    const items = db
      .prepare('SELECT id, parent_id, path, name, size, is_dir FROM entries WHERE disc_id = ? AND archive_id IS NULL')
      .raw()
      .all(discId) as [number, number | null, string, string, number, number][]
    for (const [id, parent, path, , , isDir] of items) {
      if (isDir) nodes.set(id, { id, parent, path, files: 0, single: 0, bytes: 0, kinds: new Map() })
    }
    for (const [, parent, , name, size, isDir] of items) {
      if (isDir) continue
      const single = !(size > 0 && byKey.has(keyOf(size, name)))
      const kind = kindOfExt(extOf(name))
      for (let n = parent === null ? undefined : nodes.get(parent); n; n = n.parent === null ? undefined : nodes.get(n.parent)) {
        n.files++
        n.bytes += size
        if (single) {
          n.single++
          n.kinds.set(kind, (n.kinds.get(kind) ?? 0) + 1)
        }
      }
    }
    const qualifies = (n: Node | undefined) => !!n && n.files > 0 && n.single === n.files
    for (const n of nodes.values()) {
      if (qualifies(n) && !(n.parent !== null && qualifies(nodes.get(n.parent)))) {
        out.push({ disc_id: discId, id: n.id, path: n.path, files: n.files, bytes: n.bytes, kinds: kindsLabel(n.kinds) })
      }
    }
  }
  out.sort((a, b) => b.bytes - a.bytes)
  folderCache = { version: catalogVersion, rows: out }
  return out
}

const FOLDER_PAGE = 100

const discFilter = (raw: string[] | undefined) => (raw ?? []).filter(Boolean).map((v) => parseId(v, 'disc id'))

export const duplicateRoutes = new Hono()
  .get('/duplicates/summary', (c) => {
    const a = analyse()
    const { groups: _g, byKey: _k, ...summary } = a
    return c.json(summary)
  })
  .get('/duplicates', (c) => {
    return c.json(
      listGroups({
        kind: c.req.queries('kind') ?? [],
        disc: discFilter(c.req.queries('disc')),
        minCopies: Math.max(2, Number(c.req.query('min_copies') ?? 2) || 2),
        sort: c.req.query('sort') ?? 'size',
        offset: offsetParam(c.req.query('offset')),
      }),
    )
  })
  .get('/duplicates/single', (c) => {
    const discs = discFilter(c.req.queries('disc'))
    const offset = offsetParam(c.req.query('offset'))
    const rows = singleFolders().filter((r) => !discs.length || discs.includes(r.disc_id))
    return c.json({ folders: rows.slice(offset, offset + FOLDER_PAGE), total: rows.length, has_more: offset + FOLDER_PAGE < rows.length })
  })
  // Every file on the disc(s) with no copy elsewhere, one "disc: /path" per line, for planning
  // the next burn. Files inside ZIPs are left out: the ZIP is what gets copied.
  .get('/duplicates/single/paths', (c) => {
    const discs = discFilter(c.req.queries('disc'))
    const { byKey } = analyse()
    const files = db
      .prepare(
        `SELECT d.name, e.path, e.name, e.size FROM entries e JOIN discs d ON d.id = e.disc_id
         WHERE e.is_dir = 0 AND e.archive_id IS NULL
         ${discs.length ? `AND e.disc_id IN (${discs.map(() => '?').join(',')})` : ''}
         ORDER BY d.name COLLATE NOCASE, e.path`,
      )
      .raw()
      .iterate(...discs) as IterableIterator<[string, string, string, number]>
    const lines: string[] = []
    for (const [disc, path, name, size] of files) {
      if (!(size > 0 && byKey.has(keyOf(size, name)))) lines.push(`${disc}: /${path}`)
    }
    return c.text(lines.join('\n'))
  })
  // The other copies of one file, for the details panel.
  .get('/entries/:id/copies', (c) => {
    const id = parseId(c.req.param('id'), 'entry id')
    const entry = db.prepare('SELECT name, size, is_dir FROM entries WHERE id = ?').get(id) as
      | { name: string; size: number; is_dir: number }
      | undefined
    if (!entry) return c.json({ error: 'Entry not found' }, 404)
    if (entry.is_dir || !entry.size) return c.json([])
    const rows = db
      .prepare(
        `SELECT ${ENTRY_COLUMNS}, d.name AS disc_name FROM entries e JOIN discs d ON d.id = e.disc_id
         WHERE e.is_dir = 0 AND e.size = ? AND e.name = ? COLLATE NOCASE AND e.id <> ?
         ORDER BY d.name COLLATE NOCASE, e.path`,
      )
      .all(entry.size, entry.name, id) as (EntryRow & { disc_name: string })[]
    return c.json(rows.map(toEntry) as SearchResult[])
  })
