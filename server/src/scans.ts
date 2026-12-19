import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { catalogChanged, db } from './db.js'
import { getDisc, parseKind, parseName, parseNotes, type Disc, type DiscKind } from './discs.js'
import { META_NUMBERS, META_STRINGS, type EntryRow, type FileMeta } from './entries.js'
import { BadRequest, parseId, readJson } from './http.js'
import { extOf } from './kinds.js'

// Saving a scan. A big source holds millions of entries, too many for one request, so the browser
// starts a scan, sends its entries in parts, and finishes it. Parts wait in a temporary table;
// finishing turns them into a new source, or the new contents of an existing one, in a single
// transaction. Until then the catalog doesn't change.

type Target = { discId: number } | { name: string; notes: string; kind: DiscKind }

type Scan = {
  target: Target
  table: string // temporary, so it's never in a backup and goes away with the connection
  conn: typeof db
  savedAs: number | null // the source's id once finished
  timer?: NodeJS.Timeout
}

const SCAN_TTL = 60 * 60 * 1000 // since the last request
const PART_BYTES = 32 * 1024 * 1024
const PAGE = 20_000 // rows read at a time
const SCAN_PAGE = 50_000 // entries of the last scan sent at a time

const scans = new Map<string, Scan>()
let tables = 0

function startScan(target: Target): string {
  const id = randomUUID()
  const table = `temp.scan_${++tables}`
  db.exec(`CREATE TABLE ${table} (
    path TEXT PRIMARY KEY, is_dir INTEGER NOT NULL, size INTEGER NOT NULL, modified INTEGER,
    is_archive INTEGER NOT NULL, taken INTEGER, meta TEXT
  ) WITHOUT ROWID`)
  scans.set(id, { target, table, conn: db, savedAs: null })
  touch(id)
  return id
}

function touch(id: string) {
  const scan = scans.get(id)!
  clearTimeout(scan.timer)
  scan.timer = setTimeout(() => dropScan(id), SCAN_TTL).unref()
}

// Null when the id is unknown or expired, or the catalog was replaced by an import since.
function findScan(id: string): Scan | null {
  const scan = scans.get(id)
  if (!scan) return null
  if (scan.conn !== db) {
    dropScan(id)
    return null
  }
  touch(id)
  return scan
}

function dropScan(id: string) {
  const scan = scans.get(id)
  if (!scan) return
  clearTimeout(scan.timer)
  scans.delete(id)
  if (scan.conn === db) db.exec(`DROP TABLE IF EXISTS ${scan.table}`)
}

// For a deleted source: SQLite may give its id to the next one, which a rescan still under way
// would then overwrite.
export function dropScansOf(discId: number) {
  for (const [id, scan] of scans) {
    if (scan.savedAs === discId || ('discId' in scan.target && scan.target.discId === discId)) dropScan(id)
  }
}

// ---------------------------------------------------------------- what the browser sends

// One scanned file or folder. Paths are relative to the source's root. Files inside a ZIP have
// paths through it ("photos/a.zip/2024/img.jpg"); the ZIP itself is sent with is_archive. Which
// entries are inside an archive is worked out when the scan is finished, from the paths.
type ScanRow = {
  path: string
  is_dir: number
  size: number
  modified: number | null
  is_archive: number
  taken: number | null
  meta: string | null // JSON
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// Keeps only the known detail fields with the right types; returns JSON or null.
function parseMeta(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null
  const src = raw as Record<string, unknown>
  const meta: Record<string, string | number> = {}
  for (const key of META_NUMBERS) {
    if (finite(src[key]) && src[key] >= 0) meta[key] = src[key]
  }
  for (const key of META_STRINGS) {
    const v = src[key]
    if (typeof v === 'string' && v.trim()) meta[key] = v.trim().slice(0, 200)
  }
  return Object.keys(meta).length ? JSON.stringify(meta) : null
}

// Turns "\\Photos\\./2024//img.jpg" into "Photos/2024/img.jpg". Returns null for the root itself.
function normalizePath(raw: unknown): string | null {
  if (typeof raw !== 'string') throw new BadRequest('entry path must be a string')
  const parts = raw.split(/[\\/]+/).filter((p) => p && p !== '.')
  if (parts.includes('..')) throw new BadRequest(`invalid path: ${raw}`)
  return parts.length ? parts.join('/') : null
}

function parseEntry(value: unknown): ScanRow | null {
  if (typeof value !== 'object' || value === null) throw new BadRequest('invalid entry')
  const raw = value as Record<string, unknown>
  const path = normalizePath(raw.path)
  if (path === null) return null
  const isDir = Boolean(raw.is_dir)
  const size = Number(raw.size ?? 0)
  if (!Number.isFinite(size) || size < 0) throw new BadRequest(`invalid size for ${path}`)
  return {
    path,
    is_dir: isDir ? 1 : 0,
    size: isDir ? 0 : Math.trunc(size),
    modified: finite(raw.modified) ? Math.trunc(raw.modified) : null,
    is_archive: !isDir && raw.is_archive ? 1 : 0,
    taken: !isDir && finite(raw.taken) ? Math.trunc(raw.taken) : null,
    meta: isDir ? null : parseMeta(raw.meta),
  }
}

// Adds a part, all of it or nothing. Sending a part again replaces it.
function addPart(scan: Scan, value: unknown) {
  if (!Array.isArray(value)) throw new BadRequest('entries must be an array')
  const insert = db.prepare(
    `INSERT OR REPLACE INTO ${scan.table} (path, is_dir, size, modified, is_archive, taken, meta)
     VALUES (@path, @is_dir, @size, @modified, @is_archive, @taken, @meta)`,
  )
  db.transaction(() => {
    for (const raw of value) {
      const row = parseEntry(raw)
      if (row) insert.run(row)
    }
  })()
}

// ---------------------------------------------------------------- finishing

// A folder or ZIP. Only these are held in memory; files are read a page at a time.
type Container = ScanRow & { id: number; parent: Container | null; archive: Container | null }

const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

// Pages through a scan's rows by path, so writes can run in between.
function* pages<T extends { path: string }>(table: string, columns: string, where: string): Generator<T[]> {
  const read = db.prepare(`SELECT ${columns} FROM ${table} WHERE ${where} AND path > ? ORDER BY path LIMIT ${PAGE}`)
  for (let last = ''; ; ) {
    const rows = read.all(last) as T[]
    if (rows.length) yield rows
    if (rows.length < PAGE) return
    last = rows[rows.length - 1].path
  }
}

// The basic folder picker lists only files, and ZIPs may not list their folders, so add any
// missing parent folders. A file with children becomes a folder, unless it is a ZIP. Can be done again.
function addMissingFolders(table: string) {
  const known = new Set(db.prepare(`SELECT path FROM ${table} WHERE is_dir OR is_archive`).pluck().all() as string[])
  const missing: string[] = []
  for (const rows of pages(table, 'path', '1')) {
    for (const { path } of rows) {
      for (let parent = parentPath(path); parent && !known.has(parent); parent = parentPath(parent)) {
        known.add(parent)
        missing.push(parent)
      }
    }
  }
  const add = db.prepare(
    `INSERT INTO ${table} (path, is_dir, size, is_archive) VALUES (?, 1, 0, 0)
     ON CONFLICT (path) DO UPDATE SET is_dir = 1, size = 0, taken = NULL, meta = NULL`,
  )
  // A few at a time: until a transaction ends, every page of the table it changed is kept in memory.
  const addSome = db.transaction((paths: string[]) => paths.forEach((path) => add.run(path)))
  for (let i = 0; i < missing.length; i += 2000) addSome(missing.slice(i, i + 2000))
}

// Every folder and ZIP by path, parents first, linked up and with folder sizes worked out. A
// folder's size is the total of the files inside it, at any depth. Inside a ZIP that is the
// uncompressed size, and it stops at the ZIP: the ZIP's own size is its size on disc.
function readContainers(table: string): Map<string, Container> {
  const depth = (p: string) => p.split('/').length
  const rows = (db.prepare(`SELECT * FROM ${table} WHERE is_dir OR is_archive`).all() as ScanRow[])
    .map((row) => ({ row, depth: depth(row.path) }))
    .sort((a, b) => a.depth - b.depth)
  const containers = new Map<string, Container>()
  for (const { row } of rows) {
    const parent = containers.get(parentPath(row.path)) ?? null
    containers.set(row.path, { ...row, id: 0, parent, archive: parent?.is_archive ? parent : (parent?.archive ?? null) })
  }
  for (const files of pages<Pick<ScanRow, 'path' | 'size'>>(table, 'path, size', 'NOT is_dir')) {
    for (const { path, size } of files) {
      for (let c = containers.get(parentPath(path)); c && !c.is_archive; c = c.parent ?? undefined) c.size += size
    }
  }
  return containers
}

// Saves the scan as a source's entries and sets its totals. On a rescan, entries still there are
// updated in place and keep their ids, so the previews of unchanged files (same size and date)
// stay where they are instead of being rewritten. The table has all folders. Run inside a transaction.
function saveEntries(discId: number, table: string, rescan: boolean) {
  const findOld = db.prepare('SELECT id, size, modified FROM entries WHERE disc_id = ? AND path = ? AND is_dir = ?')
  const insertEntry = db.prepare(
    `INSERT INTO entries
       (disc_id, parent_id, name, path, is_dir, size, modified, is_archive, archive_id, taken, meta, ext)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  // Only rows that differ are written.
  const updateEntry = db.prepare(
    `UPDATE entries SET parent_id = @parentId, size = @size, modified = @modified, is_archive = @is_archive,
       archive_id = @archiveId, taken = @taken, meta = @meta
     WHERE id = @id AND (parent_id, size, modified, is_archive, archive_id, taken, meta)
       IS NOT (@parentId, @size, @modified, @is_archive, @archiveId, @taken, @meta)`,
  )
  const dropPreview = db.prepare('DELETE FROM thumbnails WHERE entry_id = ?')
  const totals = { files: 0, dirs: 0, bytes: 0, archiveFiles: 0 }

  function save(e: ScanRow, parent: Container | null, archive: Container | null): number {
    if (archive) {
      if (!e.is_dir) totals.archiveFiles++
    } else if (e.is_dir) {
      totals.dirs++
    } else {
      totals.files++
      totals.bytes += e.size
    }
    const parentId = parent?.id ?? null
    const archiveId = archive?.id ?? null
    const { path, is_dir, size, modified, is_archive, taken, meta } = e
    const old = rescan
      ? (findOld.get(discId, path, is_dir) as { id: number; size: number; modified: number | null } | undefined)
      : undefined
    if (old) {
      updateEntry.run({ id: old.id, parentId, size, modified, is_archive, archiveId, taken, meta })
      if (!is_dir && (old.size !== size || old.modified !== modified)) dropPreview.run(old.id)
      return old.id
    }
    const name = path.slice(path.lastIndexOf('/') + 1)
    return Number(
      insertEntry.run(
        discId, parentId, name, path, is_dir, size, modified, is_archive, archiveId, taken, meta, is_dir ? '' : extOf(name),
      ).lastInsertRowid,
    )
  }

  const containers = readContainers(table)
  for (const c of containers.values()) c.id = save(c, c.parent, c.archive)
  for (const files of pages<ScanRow>(table, '*', 'NOT is_dir AND NOT is_archive')) {
    for (const file of files) {
      const parent = containers.get(parentPath(file.path)) ?? null
      save(file, parent, parent?.is_archive ? parent : (parent?.archive ?? null))
    }
  }
  if (rescan) {
    // What's no longer there. Deleting a folder takes what's still inside it along; kept entries
    // have moved out by now.
    db.prepare(
      `DELETE FROM entries WHERE disc_id = ? AND NOT EXISTS (
         SELECT 1 FROM ${table} s WHERE s.path = entries.path AND s.is_dir = entries.is_dir
       )`,
    ).run(discId)
  }
  db.prepare('UPDATE discs SET file_count = ?, dir_count = ?, total_bytes = ?, archive_file_count = ? WHERE id = ?').run(
    totals.files, totals.dirs, totals.bytes, totals.archiveFiles, discId,
  )
}

// Returns null when the source to rescan was deleted meanwhile.
function finishScan(scan: Scan): Disc | null {
  const { target, table } = scan
  addMissingFolders(table) // before the transaction, which would keep all of it in memory
  return db.transaction(() => {
    const rescan = 'discId' in target
    let discId: number
    if (rescan) {
      discId = target.discId
      if (!getDisc(discId)) return null
      db.prepare("UPDATE discs SET scanned_at = datetime('now') WHERE id = ?").run(discId)
    } else {
      const insert = db.prepare('INSERT INTO discs (name, notes, kind) VALUES (?, ?, ?)')
      discId = Number(insert.run(target.name, target.notes, target.kind).lastInsertRowid)
    }
    saveEntries(discId, table, rescan)
    catalogChanged(discId)
    return getDisc(discId)!
  })()
}

// ---------------------------------------------------------------- routes

const EXPIRED = { error: 'This scan has expired. Scan the folder again.' }

export const scanRoutes = new Hono()
  // Start: with disc_id to rescan that source, or the name, notes and kind of a new one.
  .post('/scans', async (c) => {
    const body = await readJson(c)
    if (body.disc_id !== undefined) {
      const discId = parseId(String(body.disc_id), 'disc_id')
      if (!getDisc(discId)) return c.json({ error: 'Disc not found' }, 404)
      return c.json({ id: startScan({ discId }) }, 201)
    }
    const kind = body.kind === undefined ? 'disc' : parseKind(body.kind)
    return c.json({ id: startScan({ name: parseName(body.name), notes: parseNotes(body.notes), kind }) }, 201)
  })
  .post(
    '/scans/:id/entries',
    bodyLimit({ maxSize: PART_BYTES, onError: (c) => c.json({ error: 'Too many files at once' }, 413) }),
    async (c) => {
      const body = await readJson(c)
      const scan = findScan(c.req.param('id'))
      if (!scan || scan.savedAs !== null) return c.json(EXPIRED, 404)
      addPart(scan, body.entries)
      return c.json({ ok: true })
    },
  )
  // Finishing again returns the same source, so the browser can retry when the answer got lost.
  .post('/scans/:id/finish', (c) => {
    const scan = findScan(c.req.param('id'))
    if (!scan) return c.json(EXPIRED, 404)
    const disc = scan.savedAs === null ? finishScan(scan) : getDisc(scan.savedAs)
    if (!disc) return c.json({ error: 'Disc not found' }, 404)
    if (scan.savedAs === null) {
      scan.savedAs = disc.id
      db.exec(`DROP TABLE ${scan.table}`)
    }
    return c.json(disc, 'discId' in scan.target ? 200 : 201)
  })
  .delete('/scans/:id', (c) => {
    dropScan(c.req.param('id'))
    return c.body(null, 204)
  })
  // Everything on a source in the form a scan is sent in, plus which files have a preview, so the
  // browser can tell what a rescan changed and reuse the details of files that didn't change. In
  // pages: `next` goes into the next request's `after`, until it's null.
  .get('/discs/:id/scan', (c) => {
    const id = parseId(c.req.param('id'))
    if (!getDisc(id)) return c.json({ error: 'Disc not found' }, 404)
    const after = Math.trunc(Number(c.req.query('after') ?? 0)) || 0
    const limit = Math.min(SCAN_PAGE, Math.max(1, Math.trunc(Number(c.req.query('limit'))) || SCAN_PAGE))
    const rows = db
      .prepare(
        `SELECT id, path, is_dir, size, modified, is_archive, taken, meta,
           EXISTS (SELECT 1 FROM thumbnails t WHERE t.entry_id = entries.id) AS preview
         FROM entries WHERE +disc_id = ? AND id > ? ORDER BY id LIMIT ?`,
      )
      .all(id, after, limit + 1) as (Pick<EntryRow, 'id' | keyof ScanRow> & { preview: number })[]
    const more = rows.length > limit
    if (more) rows.pop()
    return c.json({
      entries: rows.map((e) => ({
        path: e.path,
        is_dir: !!e.is_dir,
        size: e.is_dir ? 0 : e.size,
        modified: e.modified,
        is_archive: e.is_archive ? true : undefined,
        taken: e.taken ?? undefined,
        meta: e.meta ? (JSON.parse(e.meta) as FileMeta) : undefined,
        preview: e.preview ? true : undefined,
      })),
      next: more ? rows[rows.length - 1].id : null,
    })
  })
