import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { authRoutes, requireAuth } from './auth.js'
import { backupRoutes } from './backup.js'
import { catalogChanged, db } from './db.js'
import { getDisc, parseKind, parseName, parseNotes, type Disc } from './discs.js'
import { duplicateRoutes } from './duplicates.js'
import { ENTRY_COLUMNS, toEntry, type Entry, type EntryRow } from './entries.js'
import { BadRequest, parseId, readJson } from './http.js'
import { musicRoutes } from './music.js'
import { coverageRoutes } from './coverage.js'
import { statusRoutes } from './status.js'
import { suggestedDiscRoutes } from './suggestedDisc.js'
import { suggestionRoutes } from './suggestions.js'
import { planRoutes } from './plans.js'
import { dropScansOf, scanRoutes } from './scans.js'
import { searchRoutes } from './search.js'
import { logSecurity } from './security.js'

const smallBody = bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: 'Too much in one request' }, 413) })

export const api = new Hono()
  .onError((err, c) => {
    if (err instanceof BadRequest) return c.json({ error: err.message }, 400)
    if (err instanceof HTTPException) return err.getResponse()
    console.error(err)
    return c.json({ error: 'Internal server error' }, 500)
  })
  // CSRF protection: write requests must be JSON. A cross-site page can't send that without a
  // CORS preflight, which this API never allows, and the session cookie is SameSite=Lax.
  // The one exception, uploading a catalog file, needs a custom header instead: also something
  // only a preflighted (so refused) cross-site request can carry.
  .use('*', async (c, next) => {
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)
    const json = c.req.header('content-type')?.startsWith('application/json')
    const upload = c.req.method === 'POST' && c.req.path.endsWith('/api/import') && c.req.header('x-where-is-it') === 'import'
    if (write && !json && !upload) {
      return c.json({ error: 'Expected a JSON request' }, 415)
    }
    return next()
  })
  // Nothing but a scan, previews or a catalog file is large; those have limits of their own, after the login.
  .use('*', async (c, next) => (/\/(entries|thumbs|import)$/.test(c.req.path) ? next() : smallBody(c, next)))
  .get('/health', (c) => c.json({ ok: true }))
  .route('/', authRoutes)
  // Everything below needs a signed-in session.
  .use('*', requireAuth)
  .get('/discs', (c) => {
    const discs = db
      .prepare('SELECT * FROM discs ORDER BY name COLLATE NOCASE')
      .all() as Disc[]
    return c.json(discs)
  })
  .patch('/discs/:id', async (c) => {
    const id = parseId(c.req.param('id'))
    const body = await readJson(c)
    const disc = getDisc(id)
    if (!disc) return c.json({ error: 'Disc not found' }, 404)
    const name = body.name === undefined ? disc.name : parseName(body.name)
    const notes = body.notes === undefined ? disc.notes : parseNotes(body.notes)
    const kind = body.kind === undefined ? disc.kind : parseKind(body.kind)
    if (kind !== 'folder' && disc.kind === 'folder' && db.prepare('SELECT 1 FROM backup_plans WHERE source_id = ?').get(id)) {
      return c.json({ error: 'A backup plan uses this folder, so it has to stay a folder' }, 409)
    }
    db.prepare('UPDATE discs SET name = ?, notes = ?, kind = ? WHERE id = ?').run(name, notes, kind, id)
    catalogChanged('no entries')
    return c.json(getDisc(id)!)
  })
  // The contents of one folder, or of the disc root when parent is omitted. Folders first.
  .get('/discs/:id/entries', (c) => {
    const discId = parseId(c.req.param('id'))
    const parentRaw = c.req.query('parent')
    const parent = parentRaw ? parseId(parentRaw) : null
    if (!getDisc(discId)) return c.json({ error: 'Disc not found' }, 404)
    const rows = db
      .prepare(
        `SELECT ${ENTRY_COLUMNS},
           CASE WHEN e.is_dir OR e.is_archive THEN (SELECT count(*) FROM entries c WHERE c.parent_id = e.id) END AS items
         FROM entries e
         WHERE e.disc_id = ? AND e.parent_id IS ?
         ORDER BY e.is_dir DESC, e.name COLLATE NOCASE`,
      )
      .all(discId, parent) as EntryRow[]
    return c.json(rows.map(toEntry) as Entry[])
  })
  // An entry with the folders above it: path runs from the top folder down to the entry itself.
  .get('/entries/:id', (c) => {
    const id = parseId(c.req.param('id'))
    const rows = db
      .prepare(
        `WITH RECURSIVE chain(id, depth) AS (
           SELECT id, 0 FROM entries WHERE id = ?
           UNION ALL
           SELECT p.parent_id, chain.depth + 1 FROM chain JOIN entries p ON p.id = chain.id
           WHERE p.parent_id IS NOT NULL
         )
         SELECT ${ENTRY_COLUMNS} FROM chain JOIN entries e ON e.id = chain.id
         ORDER BY chain.depth DESC`,
      )
      .all(id) as EntryRow[]
    if (!rows.length) return c.json({ error: 'Entry not found' }, 404)
    return c.json({ path: rows.map(toEntry) as Entry[] })
  })
  .delete('/discs/:id', (c) => {
    const id = parseId(c.req.param('id'))
    const disc = getDisc(id)
    if (!disc) return c.json({ error: 'Disc not found' }, 404)
    db.prepare('DELETE FROM discs WHERE id = ?').run(id)
    logSecurity(c, 'source deleted', { name: disc.name })
    dropScansOf(id)
    catalogChanged(id)
    return c.body(null, 204)
  })
  // Previews made in the browser, sent in batches after the disc is saved (or later, with
  // "Add previews"). Matched by path; unknown paths are skipped. JSON with base64 keeps the
  // JSON-only rule.
  .post(
    '/discs/:id/thumbs',
    bodyLimit({ maxSize: 32 * 1024 * 1024, onError: (c) => c.json({ error: 'Too many previews at once' }, 413) }),
    async (c) => {
      const discId = parseId(c.req.param('id'))
      if (!getDisc(discId)) return c.json({ error: 'Disc not found' }, 404)
      const body = await readJson(c)
      if (!Array.isArray(body.items)) throw new BadRequest('items must be an array')
      const find = db.prepare('SELECT id FROM entries WHERE disc_id = ? AND path = ? AND is_dir = 0')
      const save = db.prepare('INSERT OR REPLACE INTO thumbnails (entry_id, data, width, height) VALUES (?, ?, ?, ?)')
      let saved = 0
      db.transaction(() => {
        for (const item of body.items as Record<string, unknown>[]) {
          if (typeof item?.path !== 'string' || typeof item.data !== 'string') continue
          const data = Buffer.from(item.data, 'base64')
          if (!data.length || data.length > 256 * 1024 || !isImage(data)) continue
          const row = find.get(discId, item.path) as { id: number } | undefined
          if (!row) continue
          const dim = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 10000 ? (v as number) : null)
          save.run(row.id, data, dim(item.width), dim(item.height))
          saved++
        }
      })()
      return c.json({ saved })
    },
  )
  .get('/entries/:id/thumb', (c) => {
    const id = parseId(c.req.param('id'))
    const row = db.prepare('SELECT data FROM thumbnails WHERE entry_id = ?').get(id) as { data: Buffer } | undefined
    if (!row) return c.json({ error: 'No preview' }, 404)
    // The URL carries the preview's size as a version, so it can be cached for good.
    return c.body(new Uint8Array(row.data), 200, {
      'Content-Type': row.data[0] === 0xff ? 'image/jpeg' : 'image/webp',
      'Cache-Control': 'private, max-age=31536000, immutable',
    })
  })
  .route('/', scanRoutes)
  .route('/', searchRoutes)
  .route('/', duplicateRoutes)
  .route('/', backupRoutes)
  .route('/', musicRoutes)
  .route('/', planRoutes)
  .route('/', coverageRoutes)
  .route('/', suggestionRoutes)
  .route('/', suggestedDiscRoutes)
  .route('/', statusRoutes)

// WebP ("RIFF....WEBP") or, from browsers that can't encode WebP, JPEG.
function isImage(data: Buffer) {
  const webp = data.length > 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP'
  return webp || (data[0] === 0xff && data[1] === 0xd8)
}
