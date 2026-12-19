import type { Album, Entry } from '@/lib/api'
import { extensionOf, kindGroup } from '@/lib/kinds'

// Music: formats, quality, albums and the generated cover tiles. Everything comes from the tags
// the scan reads (meta: title, artist, album, track, duration).

export const isAudio = (entry: Pick<Entry, 'name' | 'is_dir'>) => kindGroup(entry) === 'audio'

const LOSSLESS = new Set(['flac', 'wav', 'aif', 'aiff', 'alac'])

// "FLAC", "MP3": the extension in upper case.
export const audioFormat = (entry: Pick<Entry, 'name' | 'is_dir'>) => extensionOf(entry).toUpperCase()

export const isLossless = (entry: Pick<Entry, 'name' | 'is_dir'>) => LOSSLESS.has(extensionOf(entry))

// Average bitrate from size and length, rounded to 10 kbps. Null without a length.
export function kbps(size: number, duration: number | undefined | null): number | null {
  if (!duration || duration <= 0 || !size) return null
  return Math.round((size * 8) / duration / 1000 / 10) * 10
}

// "~880 kbps", with ", lossless" for FLAC and WAV when asked. Empty without a length.
export function audioQuality(entry: Pick<Entry, 'name' | 'is_dir' | 'size' | 'meta'>, withLossless = false): string {
  const rate = kbps(entry.size, entry.meta?.duration)
  if (rate === null) return ''
  return `~${rate.toLocaleString()} kbps${withLossless && isLossless(entry) ? ', lossless' : ''}`
}

const clean = (s: string | undefined | null) => (s && s.trim() ? s.trim() : undefined)

// The tag title, or the file name when there is none.
export const trackTitle = (entry: Pick<Entry, 'name' | 'meta'>) => clean(entry.meta?.title) ?? entry.name

export const albumOf = (entry: Pick<Entry, 'meta'>) => clean(entry.meta?.album)

// Same album: the album tags match (any case).
export const sameAlbum = (a: string | undefined, b: string | undefined) =>
  !!a && !!b && a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0

// Track order: track number first (missing last), then file name.
export const byTrack = (a: Entry, b: Entry) =>
  (a.meta?.track ?? Infinity) - (b.meta?.track ?? Infinity) ||
  a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })

// The folder is one album: at least 80% of its files are audio and they share one album tag.
export type AlbumFolder = {
  album: string
  artist: string // "Various artists" when the tracks disagree
  tracks: Entry[] // in track order
  duration: number
  size: number
  formats: string[] // "FLAC", most used first
  cover: Entry | null // a track with a saved cover picture
}

// Files that come with an album and don't count against "mostly audio": cover pictures and
// rip sidecars (cue sheets, logs, playlists). Keep in step with server/src/music.ts.
const SIDECAR_EXTS = new Set(['cue', 'log', 'm3u', 'm3u8', 'nfo', 'txt', 'sfv', 'md5', 'accurip', 'pls'])
const COVER_NAME = /^(cover|folder|front|back|albumart\w*|artwork)\.(jpe?g|png|gif|webp)$/i
export const isSidecar = (e: Pick<Entry, 'name' | 'is_dir'>) => !e.is_dir && (SIDECAR_EXTS.has(extensionOf(e)) || COVER_NAME.test(e.name))

export function albumFolder(rows: Entry[]): AlbumFolder | null {
  const files = rows.filter((e) => !e.is_dir && !isSidecar(e))
  const tracks = files.filter(isAudio)
  if (!tracks.length || tracks.length * 5 < files.length * 4) return null
  const album = albumOf(tracks[0])
  if (!album || !tracks.every((t) => sameAlbum(albumOf(t), album))) return null
  return { album, ...albumTotals(tracks) }
}

// Artist, length, size, formats and cover of a set of tracks.
export function albumTotals(tracks: Entry[]) {
  const artists = new Set(tracks.map((t) => clean(t.meta?.artist)?.toLowerCase()).filter(Boolean))
  const counts = new Map<string, number>()
  for (const t of tracks) counts.set(audioFormat(t), (counts.get(audioFormat(t)) ?? 0) + 1)
  return {
    artist: artists.size > 1 ? 'Various artists' : (clean(tracks.find((t) => clean(t.meta?.artist))?.meta?.artist) ?? 'Unknown artist'),
    tracks: [...tracks].sort(byTrack),
    duration: tracks.reduce((n, t) => n + (t.meta?.duration ?? 0), 0),
    size: tracks.reduce((n, t) => n + t.size, 0),
    formats: [...counts].sort((a, b) => b[1] - a[1]).map(([f]) => f),
    cover: [...tracks].sort(byTrack).find((t) => t.thumb) ?? null,
  }
}

// A folder of loose audio (not one album): at least 80% of its files are audio.
export function mostlyAudio(rows: Entry[]) {
  const files = rows.filter((e) => !e.is_dir && !isSidecar(e))
  return files.length > 0 && files.filter(isAudio).length * 5 >= files.length * 4
}

// The generated cover: one of six muted colors from a hash of the album name, and its initials.
const COVER_COLORS = ['#3B5B7A', '#7A4B3B', '#4B6B4F', '#5D4B7A', '#7A6A3B', '#3B6F73']

export function coverTile(album: string | null | undefined) {
  const name = (album ?? '').trim()
  let hash = 0
  for (const ch of name.toLowerCase()) hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) | 0
  const words = name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w))
  const initials = words
    .slice(0, 2)
    .map((w) => [...w.replace(/^[^\p{L}\p{N}]+/u, '')][0] ?? '')
    .join('')
    .toUpperCase()
  return { color: COVER_COLORS[Math.abs(hash) % COVER_COLORS.length], initials: initials || '♪' }
}

export const NOT_IN_ALBUM = 'Not in an album'

// Identifies an album on the shelf.
export const albumKey = (a: Pick<Album, 'artist' | 'album'>) => `${a.artist ?? ''}\u0000${a.album ?? ''}`
