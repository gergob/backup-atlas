import { cameraName, formatBytes, formatDay, formatDayRange } from '@/lib/format'

// A search: name text plus filters. Kept in the URL (so back, forward and reload keep it) and,
// without the text, in saved searches. The server parses the same keys (server/src/search.ts).
export type Kind = 'photo' | 'video' | 'audio' | 'document' | 'archive' | 'folder'
export type Sort = 'relevance' | 'taken' | 'size' | 'name'

export type Filters = {
  q: string
  kind: Kind[]
  taken_from: number | null // ms since epoch, inclusive; files without a date taken use modified
  taken_to: number | null
  camera: string[] // camera model as stored (make when there's no model)
  size_min: number | null // bytes
  size_max: number | null
  disc: string[] // disc names
  sort: Sort
}

// The camera's display name ("iPhone 15 Pro", "Sony ILCE-6400") from a facet row.
export const facetCameraLabel = (c: { camera: string; make: string | null; model: string | null }) =>
  cameraName({ make: c.make ?? undefined, model: c.model ?? undefined }) || c.camera

export const EMPTY_FILTERS: Filters = {
  q: '', kind: [], taken_from: null, taken_to: null, camera: [], size_min: null, size_max: null, disc: [], sort: 'relevance',
}

export const KINDS: Kind[] = ['photo', 'video', 'audio', 'document', 'archive', 'folder']
export const KIND_LABELS: Record<Kind, string> = {
  photo: 'Photos', video: 'Videos', audio: 'Audio', document: 'Documents', archive: 'Archives', folder: 'Folders',
}
const KIND_NOUNS: Record<Kind, [string, string]> = {
  photo: ['photo', 'photos'], video: ['video', 'videos'], audio: ['audio file', 'audio files'],
  document: ['document', 'documents'], archive: ['archive', 'archives'], folder: ['folder', 'folders'],
}
export const SORT_LABELS: Record<Sort, string> = { relevance: 'Relevance', taken: 'Date taken', size: 'Size', name: 'Name' }

const LIST_KEYS = ['kind', 'camera', 'disc'] as const
const NUMBER_KEYS = ['taken_from', 'taken_to', 'size_min', 'size_max'] as const

export function filtersToParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.q.trim()) p.set('q', f.q.trim())
  for (const key of LIST_KEYS) for (const v of f[key]) p.append(key, v)
  for (const key of NUMBER_KEYS) if (f[key] !== null) p.set(key, String(f[key]))
  if (f.sort !== 'relevance') p.set('sort', f.sort)
  return p
}

export function paramsToFilters(p: URLSearchParams): Filters {
  const n = (key: string) => {
    const v = p.get(key)
    return v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null
  }
  const sort = p.get('sort')
  return {
    q: p.get('q') ?? '',
    kind: p.getAll('kind').filter((k): k is Kind => (KINDS as string[]).includes(k)),
    taken_from: n('taken_from'),
    taken_to: n('taken_to'),
    camera: p.getAll('camera'),
    size_min: n('size_min'),
    size_max: n('size_max'),
    disc: p.getAll('disc'),
    sort: sort && sort in SORT_LABELS ? (sort as Sort) : 'relevance',
  }
}

// A saved search's stored filters back into a full search.
export const savedToFilters = (query: string, stored: Partial<Filters>): Filters => ({ ...EMPTY_FILTERS, ...stored, q: query })

export const hasFilters = (f: Filters) =>
  !!(f.kind.length || f.camera.length || f.disc.length || f.taken_from !== null || f.taken_to !== null ||
    f.size_min !== null || f.size_max !== null)
export const hasCriteria = (f: Filters) => !!f.q.trim() || hasFilters(f)

export const sameFilters = (a: Filters, b: Filters) => filtersToParams(a).toString() === filtersToParams(b).toString()

// "128 photos", "1 file": the kind's noun when exactly one kind is picked.
export function matchNoun(f: Filters, count: number) {
  const [one, many] = f.kind.length === 1 ? KIND_NOUNS[f.kind[0]] : ['file', 'files']
  return count === 1 ? one : many
}

// ---------------------------------------------------------------- sizes and dates

export const KB = 1024
export const MB = 1024 ** 2
export const GB = 1024 ** 3

export const SIZE_PRESETS: { label: string; min: number | null; max: number | null }[] = [
  { label: 'Under 1 MB', min: null, max: MB },
  { label: '1–100 MB', min: MB, max: 100 * MB },
  { label: '100 MB–1 GB', min: 100 * MB, max: GB },
  { label: 'Over 1 GB', min: GB, max: null },
]

// "1gb", "500 MB", "1.5g", "200k" → bytes (binary units, like the sizes shown everywhere).
export function parseSize(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(b|k|kb|m|mb|g|gb|t|tb)?\s*$/i.exec(text)
  if (!m) return null
  const unit = (m[2] ?? 'b').toLowerCase()[0]
  const mult = { b: 1, k: KB, m: MB, g: GB, t: 1024 * GB }[unit] ?? 1
  return Math.round(Number(m[1].replace(',', '.')) * mult)
}

const short = (bytes: number) => formatBytes(bytes).replace('.0 ', ' ')

export function sizeLabel(min: number | null, max: number | null): string {
  const preset = SIZE_PRESETS.find((p) => p.min === min && p.max === max)
  if (preset) return preset.label.charAt(0).toLowerCase() + preset.label.slice(1)
  if (min !== null && max !== null) return `${short(min)} – ${short(max)}`
  if (min !== null) return `over ${short(min)}`
  if (max !== null) return `under ${short(max)}`
  return ''
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
export const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1
export const yearRange = (y: number) => [new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime() - 1] as const

// <input type="date"> works in local "YYYY-MM-DD". While a year is being typed the field says 0002,
// 0020, 0202: not a day yet.
export const dayToInput = (ms: number | null) => {
  if (ms === null) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const dayFromInput = (s: string) => {
  const m = /^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(s)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
}

export function takenLabel(from: number | null, to: number | null): string {
  if (from !== null && to !== null) {
    const [y0, y1] = yearRange(new Date(from).getFullYear())
    if (from === y0 && to === y1) return String(new Date(from).getFullYear())
    return formatDayRange(from, to)
  }
  if (from !== null) return `since ${formatDay(from)}`
  if (to !== null) return `until ${formatDay(to)}`
  return ''
}

// "2024", "2024-06", "2024-06-15", or "2023..2024" (either side may be left out).
export function parseTaken(text: string): { from: number | null; to: number | null } | null {
  const one = (s: string, end: boolean): number | null | undefined => {
    if (!s) return null
    const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(s)
    if (!m) return undefined
    const y = Number(m[1])
    const mo = m[2] ? Number(m[2]) - 1 : null
    const d = m[3] ? Number(m[3]) : null
    if (!end) return new Date(y, mo ?? 0, d ?? 1).getTime()
    if (d !== null) return new Date(y, mo!, d + 1).getTime() - 1
    if (mo !== null) return new Date(y, mo + 1, 1).getTime() - 1
    return new Date(y + 1, 0, 1).getTime() - 1
  }
  const [a, b] = text.includes('..') ? text.split('..') : [text, text]
  const from = one(a, false)
  const to = one(b, true)
  if (from === undefined || to === undefined || (from === null && to === null)) return null
  return { from, to }
}

// ---------------------------------------------------------------- typed filters

export type TypedContext = {
  cameras: { camera: string; label: string }[] // every camera in the catalog
  discs: string[]
}

const TOKEN = /(^|\s)(kind|type|size|taken|camera|disc):("[^"]*"|\S+)(?=\s|$)/gi

// Turns words like `kind:video size:>1gb taken:2024 camera:"sony" disc:pictures-2` into filters.
// With `complete` false (typing), a word only counts once a space follows it. Words that don't
// make sense (an unknown kind, no such camera) stay in the text.
export function applyTyped(f: Filters, text: string, ctx: TypedContext, complete: boolean): { filters: Filters; text: string } | null {
  let next = f
  let changed = false
  const rest = text.replace(TOKEN, (whole, lead: string, rawKey: string, rawValue: string, offset: number, all: string) => {
    const end = offset + whole.length
    if (!complete && end >= all.length) return whole
    const key = rawKey.toLowerCase()
    const value = rawValue.replace(/^"|"$/g, '').trim()
    const lower = value.toLowerCase()
    let applied: Filters | null = null
    if (key === 'kind' || key === 'type') {
      const kind = KINDS.find((k) => k === lower || k + 's' === lower || KIND_LABELS[k].toLowerCase() === lower ||
        (k === 'photo' && ['image', 'images', 'picture', 'pictures'].includes(lower)) ||
        (k === 'document' && ['doc', 'docs'].includes(lower)) || (k === 'archive' && ['zip', 'zips'].includes(lower)) ||
        (k === 'audio' && ['music', 'song', 'songs'].includes(lower)))
      if (kind) applied = { ...next, kind: next.kind.includes(kind) ? next.kind : [...next.kind, kind] }
    } else if (key === 'size') {
      const range = /^(\S+?)(?:-|\.\.)(\S+)$/.exec(value)
      if (value.startsWith('>')) {
        const n = parseSize(value.slice(1).replace(/^=/, ''))
        if (n !== null) applied = { ...next, size_min: n, size_max: null }
      } else if (value.startsWith('<')) {
        const n = parseSize(value.slice(1).replace(/^=/, ''))
        if (n !== null) applied = { ...next, size_min: null, size_max: n }
      } else if (range) {
        const a = parseSize(range[1])
        const b = parseSize(range[2])
        if (a !== null && b !== null) applied = { ...next, size_min: Math.min(a, b), size_max: Math.max(a, b) }
      } else {
        const n = parseSize(value)
        if (n !== null) applied = { ...next, size_min: n, size_max: null }
      }
    } else if (key === 'taken') {
      const r = parseTaken(value)
      if (r) applied = { ...next, taken_from: r.from, taken_to: r.to }
    } else if (key === 'camera') {
      const found = ctx.cameras.filter((c) => c.label.toLowerCase().includes(lower) || c.camera.toLowerCase().includes(lower))
      if (lower && found.length) applied = { ...next, camera: [...new Set([...next.camera, ...found.map((c) => c.camera)])] }
    } else if (key === 'disc') {
      const found = ctx.discs.filter((d) => d.toLowerCase() === lower)
      const matches = found.length ? found : ctx.discs.filter((d) => d.toLowerCase().includes(lower))
      if (lower && matches.length) applied = { ...next, disc: [...new Set([...next.disc, ...matches])] }
    }
    if (!applied) return whole
    next = applied
    changed = true
    return lead
  })
  return changed ? { filters: next, text: rest.replace(/\s{2,}/g, ' ').replace(/^\s+/, '') } : null
}
