import { Hono } from 'hono'
import { db } from './db.js'
import { BadRequest, parseId } from './http.js'
import { kindSql } from './kinds.js'

// Albums built from the audio files' tags (not from the folder layout), for the album shelf.

export type Album = {
  artist: string | null // null for "Not in an album"; "Various artists" for compilations
  album: string | null
  tracks: number
  duration: number // seconds, of the tracks that have a length
  size: number
  formats: string[] // extensions, most used first
  folder: { id: number; path: string; archive_path: string | null } | null // holds most of its tracks
  cover: { id: number; thumb: number } | null // a track with a saved cover picture
}

export type AlbumShelf = {
  files: number // files under the folder, at any depth (ZIP contents included)
  audio_files: number
  artists: number
  bytes: number // of the audio files
  albums: Album[] // sorted by artist then album; "Not in an album" last
}

type Row = {
  id: number
  parent_id: number | null
  ext: string
  size: number
  duration: number | null
  artist: string | null
  album: string | null
  thumb: number | null
}

const VARIOUS = 'Various artists'
const COVER_NAMES = ['cover', 'folder', 'front', 'back', 'artwork']
  .flatMap((n) => ['jpg', 'jpeg', 'png'].map((x) => `'${n}.${x}'`))
  .join(', ')
const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
const clean = (s: string | null) => (s && s.trim() ? s.trim() : null)

export function albumShelf(discId: number, parentId: number | null): AlbumShelf {
  // Everything under a folder shares its path prefix: "a/b/" up to "a/b0" ('0' sorts right
  // after '/'), which the (disc_id, path) index can scan.
  let range = ''
  const params: unknown[] = [discId]
  if (parentId !== null) {
    const parent = db.prepare('SELECT path FROM entries WHERE id = ? AND disc_id = ?').get(parentId, discId) as
      | { path: string }
      | undefined
    if (!parent) throw new BadRequest('folder not found')
    range = 'AND e.path > ? AND e.path < ?'
    params.push(`${parent.path}/`, `${parent.path}0`)
  }
  // Cover pictures and rip sidecars (cue sheets, logs) don't count against "mostly audio".
  // Keep in step with web/src/lib/music.ts.
  const counts = db
    .prepare(
      `SELECT count(*) AS files, coalesce(sum(${kindSql('audio')}), 0) AS audio
       FROM entries e WHERE e.disc_id = ? AND e.is_dir = 0 ${range}
         AND e.ext NOT IN ('cue', 'log', 'm3u', 'm3u8', 'nfo', 'txt', 'sfv', 'md5', 'accurip', 'pls')
         AND lower(e.name) NOT IN (${COVER_NAMES})`,
    )
    .get(...params) as { files: number; audio: number }
  const rows = db
    .prepare(
      `SELECT e.id, e.parent_id, e.ext, e.size,
              json_extract(e.meta, '$.duration') AS duration,
              json_extract(e.meta, '$.artist') AS artist,
              json_extract(e.meta, '$.album') AS album,
              (SELECT length(t.data) FROM thumbnails t WHERE t.entry_id = e.id) AS thumb
       FROM entries e WHERE e.disc_id = ? AND ${kindSql('audio')} ${range}
       ORDER BY e.path`,
    )
    .all(...params) as Row[]

  // Compilations: one album name in one folder with more than three artists is "Various artists".
  const artistsIn = new Map<string, Set<string>>()
  for (const r of rows) {
    const album = clean(r.album)
    if (!album) continue
    const key = `${r.parent_id}\u0000${album.toLowerCase()}`
    const set = artistsIn.get(key) ?? new Set()
    set.add((clean(r.artist) ?? '').toLowerCase())
    artistsIn.set(key, set)
  }

  type Group = Omit<Album, 'formats' | 'folder'> & { exts: Map<string, number>; folders: Map<number, number> }
  const groups = new Map<string, Group>()
  for (const r of rows) {
    const album = clean(r.album)
    let artist: string | null = null
    if (album) {
      const various = (artistsIn.get(`${r.parent_id}\u0000${album.toLowerCase()}`)?.size ?? 0) > 3
      artist = various ? VARIOUS : (clean(r.artist) ?? 'Unknown artist')
    }
    const key = album ? `${artist!.toLowerCase()}\u0000${album.toLowerCase()}` : ''
    let g = groups.get(key)
    if (!g) {
      g = { artist, album, tracks: 0, duration: 0, size: 0, cover: null, exts: new Map(), folders: new Map() }
      groups.set(key, g)
    }
    g.tracks++
    g.size += r.size
    if (typeof r.duration === 'number') g.duration += r.duration
    g.exts.set(r.ext, (g.exts.get(r.ext) ?? 0) + 1)
    if (r.parent_id !== null) g.folders.set(r.parent_id, (g.folders.get(r.parent_id) ?? 0) + 1)
    if (!g.cover && r.thumb) g.cover = { id: r.id, thumb: r.thumb }
  }

  const folderOf = db.prepare(
    `SELECT e.id, e.path, (SELECT a.path FROM entries a WHERE a.id = e.archive_id) AS archive_path
     FROM entries e WHERE e.id = ?`,
  )
  const top = <K,>(m: Map<K, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
  const albums: Album[] = [...groups.values()].map(({ exts, folders, ...g }) => {
    const folderId = top(folders)[0]
    return {
      ...g,
      formats: top(exts),
      folder: folderId === undefined ? null : (folderOf.get(folderId) as Album['folder']),
    }
  })
  albums.sort((a, b) => {
    if (!a.album || !b.album) return Number(!a.album) - Number(!b.album)
    return text(a.artist!, b.artist!) || text(a.album, b.album)
  })

  return {
    files: counts.files,
    audio_files: counts.audio,
    artists: new Set(albums.filter((a) => a.album).map((a) => a.artist!.toLowerCase())).size,
    bytes: albums.reduce((n, a) => n + a.size, 0),
    albums,
  }
}

export const musicRoutes = new Hono().get('/discs/:id/albums', (c) => {
  const discId = parseId(c.req.param('id'))
  if (!db.prepare('SELECT 1 FROM discs WHERE id = ?').get(discId)) return c.json({ error: 'Disc not found' }, 404)
  const parentRaw = c.req.query('parent')
  return c.json(albumShelf(discId, parentRaw ? parseId(parentRaw, 'parent') : null))
})
