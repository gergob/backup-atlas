import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type Database from 'better-sqlite3'
import { Hono } from 'hono'
import { SCHEMA_VERSION, catalogChanged, connect, dataDir, db, dbPath, foreignCode, migrate, reopen } from './db.js'
import { BadRequest, readJson } from './http.js'
import { logSecurity } from './security.js'
import { mergePlans, plansToImport } from './plans.js'
import pkg from '../package.json' with { type: 'json' }

// Catalog backup (download the whole database), CSV export, and import of a backup.

const setting = (key: string) =>
  (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null
const setSetting = (key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)

// SQLite's own datetime format, as discs.scanned_at uses: "YYYY-MM-DD HH:MM:SS" in UTC.
const sqlNow = () => new Date().toISOString().replace('T', ' ').slice(0, 19)
const today = () => new Date().toISOString().slice(0, 10)

function backupInfo() {
  const pageSize = db.pragma('page_size', { simple: true }) as number
  const pages = db.pragma('page_count', { simple: true }) as number
  const free = db.pragma('freelist_count', { simple: true }) as number
  const previews = (db.prepare('SELECT coalesce(sum(length(data)), 0) AS n FROM thumbnails').get() as { n: number }).n
  const counts = db.prepare('SELECT count(*) AS discs, coalesce(sum(file_count + archive_file_count), 0) AS files FROM discs').get() as {
    discs: number
    files: number
  }
  const last = setting('last_backup')
  const newDisc = last
    ? !!db.prepare('SELECT 1 FROM discs WHERE scanned_at > ? LIMIT 1').get(last)
    : false
  return {
    file_name: `backup-atlas-${today()}.db`,
    size: (pages - free) * pageSize,
    previews_size: previews,
    discs: counts.discs,
    files: counts.files,
    last_backup: last, // UTC "YYYY-MM-DD HH:MM:SS", or null
    disc_added_since: newDisc,
    version: pkg.version, // of the app: raised for a release
  }
}

// Makes a consistent copy (safe while the app runs; WAL included) in DATA_DIR, without previews
// if asked, compacted, and in the plain rollback-journal mode so it is one self-contained file.
async function makeBackup(previews: boolean): Promise<string> {
  const file = path.join(dataDir, `backup-${randomUUID()}.db`)
  await db.backup(file)
  const copy = connect(file)
  try {
    if (!previews) copy.exec('DELETE FROM thumbnails')
    copy.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('backup_made', sqlNow())
    copy.pragma('journal_mode = DELETE')
    copy.exec('VACUUM')
  } finally {
    copy.close()
  }
  return file
}

// Streams a file and removes it: on Linux and macOS an open file can be unlinked right away.
function sendAndDelete(file: string, name: string, type: string) {
  const fd = fs.openSync(file, 'r')
  const { size } = fs.fstatSync(fd)
  fs.rmSync(file, { force: true })
  const stream = Readable.toWeb(fs.createReadStream('', { fd })) as ReadableStream
  return new Response(stream, {
    headers: {
      'Content-Type': type,
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  })
}

// ---------------------------------------------------------------- CSV export

export const csvCell = (v: string | number | null) => {
  if (v === null) return ''
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
export const csvDate = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().replace('T', ' ').slice(0, 19))

function camera(meta: string | null): string | null {
  if (!meta) return null
  try {
    const { make, model } = JSON.parse(meta) as { make?: string; model?: string }
    if (!make) return model ?? null
    if (!model) return make
    return model.toLowerCase().includes(make.split(/\s+/)[0].toLowerCase()) ? model : `${make} ${model}`
  } catch {
    return null
  }
}

// One row per file (ZIP contents included), disc by disc. Each disc is read in one query and
// sent before the next, so the connection is never held between chunks.
function exportCsv(): ReadableStream<Uint8Array> {
  type Row = { id: number; name: string; kind: string; plan: string | null; offsite_at: string | null; location: string | null }
  const discs = db
    .prepare(
      `SELECT d.id, d.name, d.kind, p.name AS plan, pd.offsite_at, pd.location
       FROM discs d LEFT JOIN plan_discs pd ON pd.disc_id = d.id LEFT JOIN backup_plans p ON p.id = pd.plan_id
       ORDER BY d.name COLLATE NOCASE`,
    )
    .all() as Row[]
  const encoder = new TextEncoder()
  let i = 0
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('﻿disc,source,path,size,modified,taken,camera,plan,offsite,location\r\n'))
    },
    pull(controller) {
      const disc = discs[i++]
      if (!disc) return controller.close()
      const rows = db
        .prepare('SELECT path, size, modified, taken, meta FROM entries WHERE disc_id = ? AND is_dir = 0 ORDER BY path')
        .raw()
        .all(disc.id) as [string, number, number | null, number | null, string | null][]
      const lines = rows.map(([p, size, modified, taken, meta]) =>
        [disc.name, disc.kind, `/${p}`, size, csvDate(modified), csvDate(taken), camera(meta), disc.plan, disc.offsite_at, disc.location].map(csvCell).join(','),
      )
      if (lines.length) controller.enqueue(encoder.encode(lines.join('\r\n') + '\r\n'))
    },
  })
}

// ---------------------------------------------------------------- import

const IMPORT_DIR = path.join(dataDir, 'imports')
const IMPORT_TTL = 60 * 60 * 1000
const MAX_IMPORT_BYTES = 4 * 1024 ** 3
const imports = new Map<string, { file: string; name: string; timer: NodeJS.Timeout }>()

// Leftovers from before a restart are never resumed.
fs.rmSync(IMPORT_DIR, { recursive: true, force: true })

function dropImport(id: string) {
  const item = imports.get(id)
  if (!item) return
  clearTimeout(item.timer)
  imports.delete(id)
  fs.rmSync(item.file, { force: true })
}

type DiscRow = {
  id: number
  name: string
  notes: string
  file_count: number
  dir_count: number
  total_bytes: number
  archive_file_count: number
  scanned_at: string
  kind: string
}

// Checks an uploaded file is a Backup Atlas catalog, upgrades it to our schema, and describes it.
function inspect(file: string) {
  let src: Database.Database
  try {
    src = connect(file, { fileMustExist: true })
    src.pragma('user_version')
  } catch {
    throw new BadRequest("This isn't a Backup Atlas catalog (not an SQLite database).")
  }
  try {
    const tables = new Set(
      (src.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name),
    )
    const version = src.pragma('user_version', { simple: true }) as number
    if (!tables.has('discs') || !tables.has('entries') || version < 1) {
      throw new BadRequest("This isn't a Backup Atlas catalog (it has no discs and files).")
    }
    if (version > SCHEMA_VERSION) {
      throw new BadRequest('This backup was made by a newer version of Backup Atlas. Update the app first.')
    }
    // Before anything is read or upgraded: what's in there would run along.
    if (foreignCode(src).length) {
      throw new BadRequest("This isn't a plain Backup Atlas catalog: it has triggers or views added to it.")
    }
    const upgraded = version < SCHEMA_VERSION
    if (upgraded) migrate(src, false)
    const theirs = src.prepare('SELECT * FROM discs ORDER BY name COLLATE NOCASE').all() as DiscRow[]
    const ours = new Map((db.prepare('SELECT * FROM discs').all() as DiscRow[]).map((d) => [d.name, d]))
    const ourSaved = new Set((db.prepare('SELECT name FROM saved_searches').all() as { name: string }[]).map((s) => s.name))
    const theirSaved = (src.prepare('SELECT name FROM saved_searches').all() as { name: string }[]).map((s) => s.name)
    const made = (src.prepare("SELECT value FROM settings WHERE key = 'backup_made'").get() as { value: string } | undefined)?.value
    return {
      made_at: made ?? null,
      size: fs.statSync(file).size,
      upgraded,
      discs: theirs.map((d) => {
        const mine = ours.get(d.name)
        const status = !mine
          ? 'missing'
          : mine.file_count === d.file_count && mine.total_bytes === d.total_bytes && mine.scanned_at === d.scanned_at
            ? 'same'
            : mine.scanned_at >= d.scanned_at ? 'yours_newer' : 'file_newer'
        return { name: d.name, file_count: d.file_count, archive_file_count: d.archive_file_count, total_bytes: d.total_bytes, scanned_at: d.scanned_at, status }
      }),
      saved_searches: theirSaved.length,
      new_saved_searches: theirSaved.filter((n) => !ourSaved.has(n)),
      new_plans: plansToImport(src, 'main').map((p) => p.name),
      only_yours: [...ours.keys()].filter((name) => !theirs.some((d) => d.name === name)).sort(),
    }
  } finally {
    src.close()
  }
}

// Copies in the discs (with entries, details and previews), saved searches and backup plans we don't have.
// Entry ids are shifted past ours, keeping parent and archive links. Nothing existing changes.
function merge(file: string) {
  db.prepare('ATTACH DATABASE ? AS src').run(file)
  try {
    return db.transaction(() => {
      const ours = new Set((db.prepare('SELECT name FROM main.discs').all() as { name: string }[]).map((d) => d.name))
      const missing = (db.prepare('SELECT * FROM src.discs ORDER BY name COLLATE NOCASE').all() as DiscRow[]).filter(
        (d) => !ours.has(d.name),
      )
      const plans = plansToImport(db, 'src')
      const insertDisc = db.prepare(
        `INSERT INTO main.discs (name, notes, file_count, dir_count, total_bytes, scanned_at, archive_file_count, kind)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const maxId = db.prepare('SELECT coalesce(max(id), 0) AS n FROM main.entries')
      const minId = db.prepare('SELECT min(id) AS n FROM src.entries WHERE disc_id = ?')
      const copyEntries = db.prepare(
        `INSERT INTO main.entries
           (id, disc_id, parent_id, name, path, is_dir, size, modified, is_archive, archive_id, taken, meta, ext)
         SELECT id + :off, :disc, parent_id + :off, name, path, is_dir, size, modified, is_archive,
                archive_id + :off, taken, meta, ext
         FROM src.entries WHERE disc_id = :old ORDER BY id`,
      )
      const copyThumbs = db.prepare(
        `INSERT INTO main.thumbnails (entry_id, data, width, height)
         SELECT t.entry_id + :off, t.data, t.width, t.height
         FROM src.thumbnails t JOIN src.entries e ON e.id = t.entry_id WHERE e.disc_id = :old`,
      )
      const added = new Map<number, number>() // their id to ours
      for (const d of missing) {
        const discId = Number(
          insertDisc.run(d.name, d.notes, d.file_count, d.dir_count, d.total_bytes, d.scanned_at, d.archive_file_count, d.kind).lastInsertRowid,
        )
        added.set(d.id, discId)
        const first = (minId.get(d.id) as { n: number | null }).n
        if (first === null) continue
        const off = (maxId.get() as { n: number }).n + 1 - first
        copyEntries.run({ off, disc: discId, old: d.id })
        copyThumbs.run({ off, old: d.id })
      }
      const saved = db
        .prepare(
          `INSERT INTO main.saved_searches (name, query, filters, created_at)
           SELECT name, query, filters, created_at FROM src.saved_searches
           WHERE name NOT IN (SELECT name FROM main.saved_searches)`,
        )
        .run().changes
      mergePlans(plans, added)
      return { discs: missing.length, saved_searches: saved, plans: plans.length }
    })()
  } finally {
    db.exec('DETACH DATABASE src')
    catalogChanged()
  }
}

// Saves the current catalog next to it, then puts the uploaded file in its place.
async function replace(file: string) {
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '')
  const kept = path.join(dataDir, `catalog-before-import-${stamp}.db`)
  await db.backup(kept)
  reopen(() => {
    fs.renameSync(file, dbPath)
    fs.rmSync(`${dbPath}-wal`, { force: true })
    fs.rmSync(`${dbPath}-shm`, { force: true })
  })
  return { kept: path.basename(kept) }
}

function fileName(header = 'catalog.db') {
  try {
    return decodeURIComponent(header).slice(0, 200)
  } catch {
    throw new BadRequest('invalid file name')
  }
}

export const backupRoutes = new Hono()
  .get('/backup/info', (c) => c.json(backupInfo()))
  // A GET so a plain link can download it; it changes nothing but the "last backup" time.
  .get('/backup', async (c) => {
    const file = await makeBackup(c.req.query('previews') !== '0')
    logSecurity(c, 'catalog downloaded')
    setSetting('last_backup', sqlNow())
    return sendAndDelete(file, backupInfo().file_name, 'application/vnd.sqlite3')
  })
  .get('/export.csv', (c) => {
    logSecurity(c, 'CSV downloaded')
    return new Response(exportCsv(), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="backup-atlas-${today()}.csv"`,
        'Cache-Control': 'no-store',
      },
    })
  })
  // The one write that isn't JSON: the raw file, with a header a cross-site form can't send
  // (see the CSRF rule in app.ts). Saved under an id for the next step, for an hour.
  .post('/import', async (c) => {
    if (!c.req.raw.body) throw new BadRequest('no file')
    const name = fileName(c.req.header('x-file-name'))
    fs.mkdirSync(IMPORT_DIR, { recursive: true })
    const id = randomUUID()
    const file = path.join(IMPORT_DIR, `${id}.db`)
    let bytes = 0
    try {
      await pipeline(
        Readable.fromWeb(c.req.raw.body as import('node:stream/web').ReadableStream),
        async function* (chunks: AsyncIterable<Buffer>) {
          for await (const chunk of chunks) {
            bytes += chunk.length
            if (bytes > MAX_IMPORT_BYTES) throw new BadRequest('That file is too large to be a catalog.')
            yield chunk
          }
        },
        fs.createWriteStream(file),
      )
      const summary = inspect(file)
      imports.set(id, { file, name, timer: setTimeout(() => dropImport(id), IMPORT_TTL).unref() })
      logSecurity(c, 'catalog uploaded', { name })
      return c.json({ id, name, ...summary })
    } catch (e) {
      fs.rmSync(file, { force: true })
      throw e
    }
  })
  .post('/import/:id', async (c) => {
    const id = c.req.param('id')
    const item = imports.get(id)
    if (!item) return c.json({ error: 'That upload has expired. Choose the file again.' }, 404)
    const body = await readJson(c)
    if (body.mode !== 'merge' && body.mode !== 'replace') throw new BadRequest('mode must be merge or replace')
    try {
      if (body.mode === 'merge') {
        const added = merge(item.file)
        logSecurity(c, 'catalog merged', { name: item.name, discs: added.discs })
        return c.json({ mode: 'merge', ...added })
      }
      const { kept } = await replace(item.file)
      logSecurity(c, 'catalog replaced', { name: item.name, kept })
      return c.json({ mode: 'replace', kept })
    } finally {
      dropImport(id)
    }
  })
  .delete('/import/:id', (c) => {
    dropImport(c.req.param('id'))
    return c.body(null, 204)
  })
