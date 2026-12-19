import type { Disc, Entry, FileMeta } from '@/lib/api'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const dateOnly = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export const formatDate = (ms: number | null | undefined) => (ms == null ? '' : dateTime.format(ms))
export const formatDay = (ms: number) => dateOnly.format(ms)

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

// "Jul 14" this year, "Jul 14, 2019" otherwise.
export function tileDate(ms: number | null) {
  if (ms === null) return ''
  return new Date(ms).getFullYear() === new Date().getFullYear() ? shortDay.format(ms) : dateOnly.format(ms)
}

// "Jun 2 – Aug 30, 2024"
export const formatDayRange = (from: number, to: number) =>
  from === to ? dateOnly.format(from) : dateOnly.formatRange(from, to)

// The server stores scanned_at as UTC "YYYY-MM-DD HH:MM:SS".
export const scannedAt = (disc: Disc) => new Date(disc.scanned_at.replace(' ', 'T') + 'Z').getTime()

export const plural = (n: number, word: string, many = `${word}s`) =>
  `${n.toLocaleString()} ${n === 1 ? word : many}`

// "0:48", "1:02:03"
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

// "4K", "1080p" from a video's size; falls back to "W × H".
export function resolutionLabel(width: number, height: number): string {
  const short = Math.min(width, height)
  if (short >= 2100) return '4K'
  for (const p of [1440, 1080, 720, 480]) if (short >= p - 20 && short <= p + 20) return `${p}p`
  return `${width} × ${height}`
}

export function formatPixels(meta: FileMeta): string {
  if (!meta.width || !meta.height) return ''
  return `${meta.width} × ${meta.height}`
}

export const megapixels = (meta: FileMeta) =>
  meta.width && meta.height ? Math.round((meta.width * meta.height) / 1e6) : 0

// "1/1200 s", "2.5 s"
export function formatExposure(seconds: number): string {
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`
  return `1/${Math.round(1 / seconds)} s`
}

// "NIKON CORPORATION" → "Nikon", "SONY" → "Sony", "Canon" stays.
function makerName(make: string): string {
  const word = make.trim().split(/\s+/)[0]
  return word === word.toUpperCase() || word === word.toLowerCase()
    ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    : word
}

// "iPhone 15 Pro", "Sony ILCE-6400". The maker is left out when the model already names it,
// and for Apple, whose models (iPhone, iPad) say enough on their own.
export function cameraName(meta: FileMeta): string {
  const { make, model } = meta
  if (!make) return model ?? ''
  const maker = makerName(make)
  if (!model) return maker
  if (maker === 'Apple' || model.toLowerCase().includes(maker.toLowerCase())) return model
  return `${maker} ${model}`
}

// "24 mm f/1.78"
export function lensSummary(meta: FileMeta): string {
  const focal = meta.focal35 ?? meta.focal
  return [focal ? `${Math.round(focal)} mm` : '', meta.fnumber ? `f/${meta.fnumber}` : '']
    .filter(Boolean)
    .join(' ')
}

// "Size in px · Length" cell: "4032 × 3024", or "0:48 · 4K" for videos.
export function pixelsOrLength(meta: FileMeta | null): string {
  if (!meta) return ''
  if (meta.duration) {
    const res = meta.width && meta.height ? resolutionLabel(meta.width, meta.height) : ''
    return [formatDuration(meta.duration), res].filter(Boolean).join(' · ')
  }
  return formatPixels(meta)
}

// Where an entry is, for display: "/projects/a.zip", or "/projects/a.zip › 2024/img.jpg" inside a ZIP.
export function displayPath(entry: Pick<Entry, 'path' | 'archive_path'>): string {
  if (entry.archive_path) {
    return `/${entry.archive_path} › ${entry.path.slice(entry.archive_path.length + 1)}`
  }
  return `/${entry.path}`
}

// The folder an entry is in, for display: "/projects", "/projects/a.zip › 2024".
export function displayFolder(entry: Pick<Entry, 'path' | 'name' | 'archive_path'>): string {
  const folder = entry.path.slice(0, Math.max(0, entry.path.length - entry.name.length - 1))
  if (entry.archive_path && folder.length > entry.archive_path.length) {
    return `/${entry.archive_path} › ${folder.slice(entry.archive_path.length + 1)}`
  }
  return `/${folder}`
}
