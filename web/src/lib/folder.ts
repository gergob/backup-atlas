import type { Entry } from '@/lib/api'
import { cameraName, formatBytes, formatDay, formatDuration, plural } from '@/lib/format'
import { extensionOf, kindGroup, kindLabel } from '@/lib/kinds'
import { albumFolder, audioFormat, byTrack, isAudio, mostlyAudio, trackTitle } from '@/lib/music'

// What a folder holds and how its rows are sorted, for the table, the grid and the phone's list.

// "files": Name, Kind, Size, Modified. "media" (a folder of mostly photos and videos): Name,
// Taken, Camera, Size in px · Length, Size. "music" (mostly audio): Name, Length, Artist, Album,
// Size. "album" (one album): #, Title, Artist, Length, Quality, Size.
export type TableMode = 'files' | 'media' | 'music' | 'album'

export type SortKey =
  | 'name' | 'kind' | 'size' | 'modified' | 'taken' | 'camera' | 'pixels'
  | 'track' | 'title' | 'artist' | 'album' | 'length' | 'quality'
export type Sort = { key: SortKey; desc: boolean }

export const tag = (e: Entry, key: 'artist' | 'album') => (isAudio(e) ? (e.meta?.[key] ?? '') : '')

const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
const num = (a: number | null | undefined, b: number | null | undefined) => (a ?? -Infinity) - (b ?? -Infinity)

const compare: Record<SortKey, (a: Entry, b: Entry) => number> = {
  name: (a, b) => text(a.name, b.name),
  kind: (a, b) => text(kindLabel(a), kindLabel(b)) || text(extensionOf(a), extensionOf(b)) || text(a.name, b.name),
  size: (a, b) => a.size - b.size,
  modified: (a, b) => num(a.modified, b.modified),
  taken: (a, b) => num(a.taken, b.taken) || text(a.name, b.name),
  camera: (a, b) => text(a.meta ? cameraName(a.meta) : '', b.meta ? cameraName(b.meta) : '') || text(a.name, b.name),
  pixels: (a, b) =>
    num(a.meta?.duration, b.meta?.duration) ||
    num((a.meta?.width ?? 0) * (a.meta?.height ?? 0), (b.meta?.width ?? 0) * (b.meta?.height ?? 0)),
  track: byTrack,
  title: (a, b) => text(trackTitle(a), trackTitle(b)),
  artist: (a, b) => text(tag(a, 'artist'), tag(b, 'artist')) || byTrack(a, b),
  album: (a, b) => text(tag(a, 'album'), tag(b, 'album')) || byTrack(a, b),
  length: (a, b) => num(a.meta?.duration, b.meta?.duration),
  quality: (a, b) => text(audioFormat(a), audioFormat(b)) || num(a.size / (a.meta?.duration ?? Infinity), b.size / (b.meta?.duration ?? Infinity)),
}

// Rows with nothing to show in the sort column go last, whichever way it's sorted.
const missing: Partial<Record<SortKey, (e: Entry) => boolean>> = {
  taken: (e) => e.taken === null,
  camera: (e) => !e.meta?.make && !e.meta?.model,
  pixels: (e) => !e.meta?.duration && !e.meta?.width,
  modified: (e) => e.modified === null,
  // Files that aren't tracks (cover.jpg, a .cue) come after the tracks.
  track: (e) => !isAudio(e),
  title: (e) => !isAudio(e),
  artist: (e) => !tag(e, 'artist'),
  album: (e) => !tag(e, 'album'),
  length: (e) => !e.meta?.duration,
  quality: (e) => !isAudio(e),
}

// The order a folder starts in: photos by date taken, albums by track.
export const defaultSort = (mode: TableMode): Sort => ({
  key: mode === 'media' ? 'taken' : mode === 'album' ? 'track' : 'name',
  desc: false,
})

// Folders first, then the files in order.
export function sortEntries(rows: Entry[], { key, desc }: Sort): Entry[] {
  const dir = desc ? -1 : 1
  const isMissing = missing[key] ?? (() => false)
  return [...rows].sort(
    (a, b) =>
      Number(b.is_dir) - Number(a.is_dir) ||
      Number(isMissing(a)) - Number(isMissing(b)) ||
      dir * compare[key](a, b),
  )
}

// What a folder is shown as, from what's in it.
export function folderInfo(rows: Entry[]) {
  const stats = mediaStats(rows)
  const album = albumFolder(rows)
  const mode: TableMode = album ? 'album' : mostlyAudio(rows) ? 'music' : stats.mostlyMedia ? 'media' : 'files'
  return { stats, album, mode }
}

// Photo and video counts and the range of dates taken. "Mostly media" when more than half
// of the files are photos or videos.
export function mediaStats(rows: Entry[]) {
  let files = 0
  let photos = 0
  let videos = 0
  let from: number | null = null
  let to: number | null = null
  for (const e of rows) {
    if (e.is_dir) continue
    files++
    const group = kindGroup(e)
    if (group === 'image') photos++
    else if (group === 'video') videos++
    else continue
    if (e.taken !== null) {
      from = from === null ? e.taken : Math.min(from, e.taken)
      to = to === null ? e.taken : Math.max(to, e.taken)
    }
  }
  return { photos, videos, from, to, mostlyMedia: files > 0 && (photos + videos) * 2 > files }
}

// ---------------------------------------------------------------- the phone's list

const PHONE_SORTS: Record<TableMode, SortKey[]> = {
  files: ['name', 'size', 'modified', 'kind'],
  media: ['taken', 'name', 'size', 'kind'],
  music: ['name', 'artist', 'album', 'length', 'size'],
  album: [], // always by track
}
const SORT_NAMES: Partial<Record<SortKey, string>> = {
  name: 'Name', size: 'Size', modified: 'Date modified', kind: 'Kind', taken: 'Date taken', artist: 'Artist', album: 'Album', length: 'Length',
}
export const phoneSorts = (mode: TableMode) => PHONE_SORTS[mode].map((key) => ({ key, label: SORT_NAMES[key]! }))

// The line under a name: items and size of a folder, artist and length of a track, size and date
// of any other file.
export function rowLine(e: Entry): string {
  const size = formatBytes(e.size)
  if (e.is_dir) return [e.items == null ? '' : plural(e.items, 'item'), size].filter(Boolean).join(' · ')
  if (isAudio(e)) return [tag(e, 'artist'), e.meta?.duration ? formatDuration(e.meta.duration) : '', size].filter(Boolean).join(' · ')
  const date = e.taken ?? e.modified
  return [size, date === null ? '' : formatDay(date)].filter(Boolean).join(' · ')
}
