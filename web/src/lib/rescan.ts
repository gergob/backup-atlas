import type { KnownEntry, ScannedEntry } from '@/lib/api'
import { COVER_FILE, type PreviewJob } from '@/lib/previews'
import { extOf, type ScanResult } from '@/lib/scan'
import { AUDIO_EXTS } from '@/lib/thumbs'

// Rescanning a source: comparing a new scan with what the catalog already has, so only new and
// changed files need reading again. A file is unchanged when its path, size and date are.

export type FileChanges = { paths: string[]; bytes: number }
export type ScanChanges = { added: FileChanges; removed: FileChanges; changed: FileChanges; unchanged: number }

const sameFile = (a: ScannedEntry, b: ScannedEntry | undefined) =>
  !!b && !a.is_dir && !b.is_dir && a.size === b.size && a.modified === b.modified

const byPath = (entries: KnownEntry[]) => new Map(entries.map((e) => [e.path, e]))

// The ZIP an entry is listed inside, if any.
function archiveOf(path: string, known: Map<string, KnownEntry>): string | null {
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
    if (known.get(path.slice(0, i))?.is_archive) return path.slice(0, i)
  }
  return null
}

// What a rescan changes, in files on the source itself: a ZIP counts as one file. Takes the new
// scan's plain file list, before ZIP contents are added to it.
export function compareScan(now: ScannedEntry[], known: KnownEntry[]): ScanChanges {
  const before = byPath(known)
  const none = (): FileChanges => ({ paths: [], bytes: 0 })
  const changes: ScanChanges = { added: none(), removed: none(), changed: none(), unchanged: 0 }
  const add = (to: FileChanges, e: ScannedEntry) => {
    to.paths.push(e.path)
    to.bytes += e.size
  }
  const found = new Set<string>()
  for (const e of now) {
    if (e.is_dir) continue
    found.add(e.path)
    const old = before.get(e.path)
    if (!old || old.is_dir) add(changes.added, e)
    else if (sameFile(e, old)) changes.unchanged++
    else add(changes.changed, e)
  }
  for (const e of known) {
    if (!e.is_dir && !found.has(e.path) && archiveOf(e.path, before) === null) add(changes.removed, e)
  }
  return changes
}

// Fills in what's already known about unchanged files: their details, and the contents of ZIPs.
// readDetails then skips those files.
export function reuseDetails(scan: ScanResult, known: KnownEntry[]) {
  const before = byPath(known)
  const archives = new Set<string>()
  for (const e of scan.entries) {
    const old = before.get(e.path)
    if (!old || !sameFile(e, old)) continue
    if (old.taken !== undefined) e.taken = old.taken
    if (old.meta) e.meta = old.meta
    if (old.is_archive) {
      e.is_archive = true
      archives.add(e.path)
    }
  }
  if (!archives.size) return
  for (const old of known) {
    const zip = archiveOf(old.path, before)
    if (zip === null || !archives.has(zip)) continue
    const entry: KnownEntry = { ...old }
    delete entry.preview // the server keeps track of previews
    scan.entries.push(entry)
  }
}

// Paths of files the catalog doesn't have in this form yet, also inside ZIPs: the ones to make
// previews for. The others keep theirs.
export function newOrChanged(now: ScannedEntry[], known: KnownEntry[]): Set<string> {
  const before = byPath(known)
  return new Set(now.filter((e) => !e.is_dir && !sameFile(e, before.get(e.path))).map((e) => e.path))
}

// The previews a rescan needs: for new and changed files, and for albums whose cover was lost or
// replaced. A cover is stored on one track, so it goes when that track does, and it is outdated
// when the picture next to the tracks (cover.jpg) is new or changed.
export function rescanPreviews(jobs: PreviewJob[], now: ScannedEntry[], known: KnownEntry[]): PreviewJob[] {
  const fresh = newOrChanged(now, known)
  const present = new Set(now.map((e) => e.path))
  const folders = new Set<string>()
  for (const path of fresh) if (COVER_FILE.test(nameOf(path))) folders.add(folderOf(path))
  for (const e of known) {
    const kept = present.has(e.path) && !fresh.has(e.path)
    if (e.preview && !kept && AUDIO_EXTS.has(extOf(e.path))) folders.add(folderOf(e.path))
  }
  return jobs.filter((j) => fresh.has(j.path) || (j.cover && folders.has(folderOf(j.path))))
}

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

// ZIPs whose contents were in the catalog but weren't listed this time (skipped or unreadable),
// and how many files saving would drop with them. Removed ZIPs don't count: those show as removed.
export function lostZipContents(now: ScannedEntry[], known: KnownEntry[]) {
  const before = byPath(known)
  const unlisted = new Set(now.filter((e) => !e.is_dir && !e.is_archive).map((e) => e.path))
  const zips = new Set<string>()
  let files = 0
  for (const e of known) {
    if (e.is_dir) continue
    const zip = archiveOf(e.path, before)
    if (zip === null || !unlisted.has(zip)) continue
    zips.add(zip)
    files++
  }
  return { zips: zips.size, files }
}

// Files the system leaves in any folder, so finding them in both scans says nothing.
const SYSTEM_FILE = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i

// Whether nearly everything (over 90%) from the last scan is missing: most likely another folder
// was picked, or one above or inside it. Takes the plain file list, like compareScan.
export function looksLikeAnotherFolder(now: ScannedEntry[], known: KnownEntry[]): boolean {
  const before = byPath(known)
  const present = new Set(now.filter((e) => !e.is_dir).map((e) => e.path))
  const files = known.filter((e) => !e.is_dir && !SYSTEM_FILE.test(nameOf(e.path)) && archiveOf(e.path, before) === null)
  const missing = files.filter((e) => !present.has(e.path)).length
  return missing > files.length * 0.9
}
