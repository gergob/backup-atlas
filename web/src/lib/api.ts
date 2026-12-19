import type { Filters } from '@/lib/filters'
import { filtersToParams } from '@/lib/filters'
import type { FileMeta } from '@/lib/meta/types'

export type { FileMeta }

// Types shared with the server's responses.
export type Disc = {
  id: number
  name: string
  notes: string
  file_count: number
  dir_count: number
  total_bytes: number
  archive_file_count: number // files listed inside ZIP archives; not part of file_count
  scanned_at: string
  kind: DiscKind
}

// A Blu-ray disc, or a folder such as a NAS share or a hard drive ("folder source").
export type DiscKind = 'disc' | 'folder'

// A file or folder in the catalog.
export type Entry = {
  id: number
  disc_id: number
  parent_id: number | null
  name: string
  path: string
  is_dir: boolean
  size: number
  modified: number | null
  has_subdirs: boolean
  is_archive: boolean // a ZIP whose contents can be browsed like a folder
  archive_id: number | null // for entries inside a ZIP: the ZIP's entry
  archive_path: string | null
  taken: number | null // photos and videos: when taken, ms since epoch
  meta: FileMeta | null
  thumb: number | null // a preview was saved at scan time: its size in bytes, also a cache key
  items?: number | null // in a folder's listing only: how many entries a folder or ZIP holds directly
}

export type SearchResult = Entry & { disc_name: string }

// One scanned file or folder. Only metadata is ever sent, never file contents.
export type ScannedEntry = {
  path: string // relative to the disc root, "/" separated
  is_dir: boolean
  size: number
  modified: number | null // ms since epoch
  is_archive?: boolean // a ZIP whose listed contents follow, with paths through it
  taken?: number
  meta?: Omit<FileMeta, 'taken'>
}

// What the catalog already has for a source, in the form of a scan (GET /discs/:id/scan).
export type KnownEntry = ScannedEntry & { preview?: boolean }

// What a scan is saved as: new contents for a source, or a new source.
export type ScanTarget = { disc_id: number } | { name: string; notes: string; kind: DiscKind }

export type SearchPage = { items: SearchResult[]; has_more: boolean; total: number }

export type Facets = {
  kinds: { kind: string; count: number }[]
  cameras: { camera: string; make: string | null; model: string | null; count: number }[]
  discs: { disc: string; count: number }[]
}

export type SavedSearch = {
  id: number
  name: string
  query: string
  filters: Partial<Omit<Filters, 'q'>>
  count: number // current number of matches
}

export type CopiesSummary = {
  discs: { disc_id: number; files: number; single_files: number; single_bytes: number; bytes: number }[]
  copy_files: number // files with a copy on another disc
  copies: number
  copy_bytes: number
  single_files: number
  single_bytes: number
  covered_bytes: number // bytes on the discs that have a copy elsewhere
  total_bytes: number
}

export type CopyGroup = { name: string; size: number; copies: number; in_zip: boolean; entries: SearchResult[] }

export type SingleFolder = { disc_id: number; id: number; path: string; files: number; bytes: number; kinds: string }

export type BackupInfo = {
  file_name: string
  size: number
  previews_size: number
  discs: number
  files: number
  last_backup: string | null // UTC "YYYY-MM-DD HH:MM:SS"
  disc_added_since: boolean
  version: string // of the app
}

export type ImportCheck = {
  id: string
  name: string
  made_at: string | null
  size: number
  upgraded: boolean
  discs: {
    name: string
    file_count: number
    archive_file_count: number
    total_bytes: number
    scanned_at: string
    status: 'same' | 'yours_newer' | 'file_newer' | 'missing'
  }[]
  saved_searches: number
  new_saved_searches: string[]
  new_plans: string[] // backup plans
  only_yours: string[]
}

// Albums under a folder, built from the tags (GET /discs/:id/albums).
export type Album = {
  artist: string | null // null for the "Not in an album" group
  album: string | null
  tracks: number
  duration: number
  size: number
  formats: string[] // extensions, most used first
  folder: { id: number; path: string; archive_path: string | null } | null
  cover: { id: number; thumb: number } | null
}

export type AlbumShelf = { files: number; audio_files: number; artists: number; bytes: number; albums: Album[] }

export type ThumbUpload = { path: string; data: string; width: number; height: number }

// Backup plans (docs/design/backup-planning.md).
export type MediaInput = { label: string; usable_bytes: number; price_cents: number | null }
export type Media = { id: number; label: string; usable_bytes: number; price_cents: number | null; position: number }

// Turns folders into backup sets: every folder directly in `path`, or `path` itself as one set.
export type Rule = {
  id: number
  path: string // '' for the source's root
  mode: 'each' | 'one'
  name: string
  split: 'whole' | 'may_split'
  when_closed: boolean
}
export type RuleInput = Omit<Rule, 'id'>

export type PlanSettings = {
  name: string
  media_id: number
  margin_pct: number
  split_slack_bytes: number
  label_prefix: string
  source_root: string // where the source is on the computer that burns, such as "Z:\"; '' when not said
  skip: string[]
  rescan_days: number
}
export type Plan = PlanSettings & { id: number; source_id: number; created_at: string; rules: Rule[] }
export type PlanDisc = { disc_id: number; added_at: string; offsite_at: string | null; location: string } // offsite_at: a day
export type PlanSummary = Plan & { set_count: number; waiting_count: number; discs: PlanDisc[] }

type Counts = { files: number; bytes: number }
// Of the source's files: how many there are, on discs kept offsite, and only on discs still here.
export type Coverage = Counts & { offsite: Counts; here: Counts }
export type PlanCoverage = Coverage & { sets: (Coverage & { path: string; name: string })[]; discs: PlanDisc[] }
// What to burn next, packed for the plan's media. Bytes are in whole 2 KB sectors.
export type SuggestedDisc = Counts & {
  set_count: number
  parts: (Counts & { path: string; name: string; whole: boolean; continues: boolean })[] // of its biggest sets
  left_for: string | null // space is left free so this set isn't split
}
export type Suggestions = {
  to_burn: Counts
  later: Counts // in sets planned when they are closed
  waiting: Counts // in folders that aren't confirmed
  capacity: number // without the margin
  first_number: number
  media: { media_id: number; discs: number; fill: number; too_big: number }[]
  discs: SuggestedDisc[]
  too_big_count: number
  too_big: { path: string; size: number; fits: string | null }[]
}
// A plan at a glance, for the Backup status page and the sidebar.
export type StatusSet = Coverage & {
  path: string
  name: string
  discs: number // that have files of it
  state: 'new' | 'in_progress' | 'planned' // new: not confirmed; in_progress: planned once it's closed
  on_next: boolean // the next suggested disc takes all that's left of it
}
export type PlanStatus = Coverage & {
  sets: StatusSet[]
  oldest: number | null // the earliest change among the files on no disc
  to_go: number // suggested discs
  next: (Counts & { number: number; capacity: number; set_count: number; parts: { path: string; name: string }[] }) | null // its biggest sets
  too_big: number // files that don't fit on the plan's media
}
// What goes on one suggested disc. A row with a `list` is only those files of the folder, not all that's in it
// (`of`); `rest` are the other suggested discs that get files of it.
export type ListedFile = { name: string; size: number; modified: number | null }
export type DiscRow = Counts & { path: string; set: string; list?: ListedFile[]; of?: number; rest?: { disc: number; files: number }[] }
export type DiscPage = Counts & {
  number: number
  first: number // of the suggested discs
  last: number
  label: string
  capacity: number // without the margin
  left_for: string | null
  prefix: string // goes before a path: "/" or the plan's source_root
  parts: SuggestedDisc['parts']
  rows: DiscRow[]
}
export type AddPreview = {
  before: Coverage
  after: Coverage // with the checked discs
  disc: {
    disc_id: number
    sets: (Counts & { path: string; name: string; before: Counts; after: Counts })[]
    differs_count: number
    differs: { path: string; size: number; source_path: string; source_size: number }[]
    nothing: Counts // files that match nothing in the source
  }
}

// `loose`: only the files directly in the folder, next to other sets.
export type WaitingSet = { path: string; loose: boolean; name: string; files: number; bytes: number; rule_id: number | null }
export type BackupSet = WaitingSet & { split: Rule['split']; state: 'active' | 'closed'; planned: boolean }
export type SetsReport = {
  sets: BackupSet[]
  waiting: WaitingSet[] // in no set until confirmed
  skipped: { path: string; files: number; bytes: number }[] // loose files that were skipped
  files: number
  bytes: number
}

export type Session = { auth_enabled: boolean; signed_in: boolean; username: string | null }

// Fired when the server says the session is gone, so the app can show the login screen.
export const SIGNED_OUT_EVENT = 'whereisit:signed-out'

// An answer from the server that isn't a success.
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Whether a request failed on the way rather than being refused: the server couldn't be reached, or
// a proxy gave up waiting for it (520 to 524 are Cloudflare's). It may still have arrived.
export const isPassing = (e: unknown) =>
  e instanceof ApiError ? [408, 429, 502, 503, 504, 520, 522, 523, 524].includes(e.status) : e instanceof TypeError

// Tries again, with a growing wait, when a request failed on the way. Only for requests that can
// safely arrive twice. With `patience` (ms) it keeps asking that long while a proxy answers for the
// server: it's there, but busy.
export async function withRetry<T>(send: () => Promise<T>, patience = 0): Promise<T> {
  const started = Date.now()
  for (let wait = 1000; ; wait *= 3) {
    try {
      return await send()
    } catch (e) {
      const patient = e instanceof ApiError && Date.now() - started < patience
      if (!isPassing(e) || (wait > 9000 && !patient)) throw e
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 9000)))
    }
  }
}

// A body that is text already is sent as it is.
async function request<T>(method: string, path: string, body?: unknown, init?: RequestInit): Promise<T> {
  // The server only accepts JSON for writes (its CSRF protection), so always send some.
  const write = method !== 'GET'
  const res = await fetch(`/api${path}`, {
    method,
    headers: write ? { 'Content-Type': 'application/json' } : undefined,
    body: write ? (typeof body === 'string' ? body : JSON.stringify(body ?? {})) : undefined,
    ...init,
  })
  return parse<T>(res, path)
}

async function parse<T>(res: Response, path: string): Promise<T> {
  if (res.status === 401 && !path.startsWith('/login')) {
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    throw new ApiError(res.status, data?.error ?? `${res.status} ${res.statusText}`)
  }
  if (res.status === 204) return undefined as T
  return (res.headers.get('content-type')?.startsWith('application/json') ? await res.json() : await res.text()) as T
}

const query = (params: URLSearchParams) => (params.size ? `?${params}` : '')

export const api = {
  session: () => request<Session>('GET', '/session'),
  login: (username: string, password: string) =>
    request<{ ok: true }>('POST', '/login', { username, password }),
  logout: () => request<{ ok: true }>('POST', '/logout'),
  listDiscs: () => request<Disc[]>('GET', '/discs'),
  // Saving a scan, in parts: see sendScan in lib/sendScan.ts.
  startScan: (target: ScanTarget) => request<{ id: string }>('POST', '/scans', target),
  sendScanPart: (id: string, body: string) => request<{ ok: true }>('POST', `/scans/${id}/entries`, body),
  finishScan: (id: string) => request<Disc>('POST', `/scans/${id}/finish`),
  cancelScan: (id: string) => request<void>('DELETE', `/scans/${id}`),
  updateDisc: (id: number, changes: { name?: string; notes?: string; kind?: DiscKind }) =>
    request<Disc>('PATCH', `/discs/${id}`, changes),
  deleteDisc: (id: number) => request<void>('DELETE', `/discs/${id}`),
  // The source as it was last scanned, fetched in pages.
  lastScan: async (id: number, signal?: AbortSignal) => {
    const all: KnownEntry[] = []
    for (let after: number | null = 0; after !== null; ) {
      const path: string = `/discs/${id}/scan?after=${after}`
      const page = await withRetry(() =>
        request<{ entries: KnownEntry[]; next: number | null }>('GET', path, undefined, { signal }),
      )
      for (const entry of page.entries) all.push(entry)
      after = page.next
    }
    return all
  },
  listEntries: (discId: number, parentId: number | null) =>
    request<Entry[]>('GET', `/discs/${discId}/entries${parentId ? `?parent=${parentId}` : ''}`),
  // The entry and the folders above it, top folder first.
  entryPath: (id: number) =>
    request<{ path: Entry[] }>('GET', `/entries/${id}`).then((r) => r.path),
  search: (filters: Filters, offset = 0, signal?: AbortSignal) => {
    const params = filtersToParams(filters)
    if (offset) params.set('offset', String(offset))
    return request<SearchPage>('GET', `/search${query(params)}`, undefined, { signal })
  },
  facets: (filters: Filters, signal?: AbortSignal) =>
    request<Facets>('GET', `/search/facets${query(filtersToParams(filters))}`, undefined, { signal }),

  savedSearches: () => request<SavedSearch[]>('GET', '/saved-searches'),
  saveSearch: (name: string, filters: Filters) => {
    const { q, ...rest } = filters
    return request<SavedSearch>('POST', '/saved-searches', { name, query: q, filters: rest })
  },
  renameSavedSearch: (id: number, name: string) => request<SavedSearch>('PATCH', `/saved-searches/${id}`, { name }),
  deleteSavedSearch: (id: number) => request<void>('DELETE', `/saved-searches/${id}`),

  copiesSummary: () => request<CopiesSummary>('GET', '/duplicates/summary'),
  copyGroups: (opts: { kind?: string; disc?: number; minCopies?: number; sort?: string; offset?: number }) => {
    const p = new URLSearchParams()
    if (opts.kind) p.set('kind', opts.kind)
    if (opts.disc) p.set('disc', String(opts.disc))
    if (opts.minCopies && opts.minCopies > 2) p.set('min_copies', String(opts.minCopies))
    if (opts.sort) p.set('sort', opts.sort)
    if (opts.offset) p.set('offset', String(opts.offset))
    return request<{ groups: CopyGroup[]; total: number; has_more: boolean }>('GET', `/duplicates${query(p)}`)
  },
  singleFolders: (disc?: number, offset = 0) => {
    const p = new URLSearchParams()
    if (disc) p.set('disc', String(disc))
    if (offset) p.set('offset', String(offset))
    return request<{ folders: SingleFolder[]; total: number; has_more: boolean }>('GET', `/duplicates/single${query(p)}`)
  },
  singlePaths: (disc?: number) => request<string>('GET', `/duplicates/single/paths${disc ? `?disc=${disc}` : ''}`),
  entryCopies: (id: number) => request<SearchResult[]>('GET', `/entries/${id}/copies`),

  backupInfo: () => request<BackupInfo>('GET', '/backup/info'),
  backupUrl: (previews: boolean) => `/api/backup${previews ? '' : '?previews=0'}`,
  exportCsvUrl: '/api/export.csv',
  // The catalog file goes up as raw bytes; the custom header stands in for the JSON-only rule.
  uploadImport: async (file: File) => {
    const res = await fetch('/api/import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Where-Is-It': 'import',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    })
    return parse<ImportCheck>(res, '/import')
  },
  runImport: (id: string, mode: 'merge' | 'replace') =>
    request<{ mode: string; discs?: number; saved_searches?: number; plans?: number; kept?: string }>('POST', `/import/${id}`, { mode }),
  cancelImport: (id: string) => request<void>('DELETE', `/import/${id}`),

  plans: () => request<PlanSummary[]>('GET', '/plans'),
  createPlan: (plan: Partial<PlanSettings> & { name: string; source_id: number; rules: RuleInput[] }) =>
    request<Plan>('POST', '/plans', plan),
  // The sets some rules would make, without saving anything. Rule ids in the answer count from 1.
  previewPlan: (plan: { source_id: number; rules: RuleInput[]; skip?: string[] }, signal?: AbortSignal) =>
    request<SetsReport>('POST', '/plans/preview', plan, { signal }),
  updatePlan: (id: number, changes: Partial<PlanSettings>) => request<Plan>('PATCH', `/plans/${id}`, changes),
  deletePlan: (id: number) => request<void>('DELETE', `/plans/${id}`),
  addRule: (plan: number, rule: RuleInput) => request<Plan>('POST', `/plans/${plan}/rules`, rule),
  updateRule: (plan: number, id: number, rule: RuleInput) => request<Plan>('PATCH', `/plans/${plan}/rules/${id}`, rule),
  deleteRule: (plan: number, id: number) => request<Plan>('DELETE', `/plans/${plan}/rules/${id}`),
  orderRules: (plan: number, ids: number[]) => request<Plan>('PUT', `/plans/${plan}/rules/order`, { ids }),
  planSets: (id: number, signal?: AbortSignal) => request<SetsReport>('GET', `/plans/${id}/sets`, undefined, { signal }),
  decideSet: (plan: number, change: { path: string; state?: 'active' | 'closed' | 'skipped'; name?: string }) =>
    request<SetsReport>('PUT', `/plans/${plan}/sets`, change),
  planCoverage: (id: number, signal?: AbortSignal) => request<PlanCoverage>('GET', `/plans/${id}/coverage`, undefined, { signal }),
  previewDiscs: (plan: number, checked: number[], show: number, signal?: AbortSignal) =>
    request<AddPreview>('POST', `/plans/${plan}/discs/preview`, { disc_ids: checked, show }, { signal }),
  addDiscs: (plan: number, ids: number[]) => request<PlanDisc[]>('POST', `/plans/${plan}/discs`, { disc_ids: ids }),
  // `day` is null for discs that are back here.
  setOffsite: (plan: number, ids: number[], day: string | null, location = '') =>
    request<PlanDisc[]>('PATCH', `/plans/${plan}/discs`, { disc_ids: ids, offsite_at: day, location }),
  removeDisc: (plan: number, id: number) => request<void>('DELETE', `/plans/${plan}/discs/${id}`),
  planStatus: (id: number, signal?: AbortSignal) => request<PlanStatus>('GET', `/plans/${id}/status`, undefined, { signal }),
  suggestedDisc: (plan: number, number: number, signal?: AbortSignal) =>
    request<DiscPage>('GET', `/plans/${plan}/suggestions/${number}`, undefined, { signal }),
  suggestedDiscCsvUrl: (plan: number, number: number) => `/api/plans/${plan}/suggestions/${number}/list.csv`,
  suggestions: (id: number, signal?: AbortSignal) => request<Suggestions>('GET', `/plans/${id}/suggestions`, undefined, { signal }),
  mediaProfiles: () => request<Media[]>('GET', '/media-profiles'),
  addMedia: (media: MediaInput) => request<Media>('POST', '/media-profiles', media),
  updateMedia: (id: number, media: MediaInput) => request<Media>('PATCH', `/media-profiles/${id}`, media),
  deleteMedia: (id: number) => request<void>('DELETE', `/media-profiles/${id}`),

  albums: (discId: number, parentId: number | null, signal?: AbortSignal) =>
    request<AlbumShelf>('GET', `/discs/${discId}/albums${parentId ? `?parent=${parentId}` : ''}`, undefined, { signal }),
  uploadThumbs: (discId: number, items: ThumbUpload[]) =>
    request<{ saved: number }>('POST', `/discs/${discId}/thumbs`, { items }),
  thumbUrl: (entry: Pick<Entry, 'id' | 'thumb'>) => `/api/entries/${entry.id}/thumb?v=${entry.thumb}`,
}
