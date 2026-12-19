import type { ScannedEntry } from '@/lib/api'
import { AUDIO_META_EXTS, IMAGE_META_EXTS, VIDEO_META_EXTS, listZip, readMeta, zipEntryBlob } from '@/lib/meta'
import type { ZipEntry } from '@/lib/meta/types'

// The File System Access API is Chrome/Edge only and not in TypeScript's DOM lib yet.
type DirectoryHandle = {
  kind: 'directory'
  name: string
  values(): AsyncIterable<DirectoryHandle | FileHandle>
}
type FileHandle = { kind: 'file'; name: string; getFile(): Promise<File> }

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<DirectoryHandle>
  }
}

export type ScanResult = {
  rootName: string
  entries: ScannedEntry[]
  // The files themselves, by entry path, for reading details. Never uploaded.
  files: Map<string, File>
  // Files listed inside ZIPs, by entry path, filled in by readDetails (for previews).
  zipped?: Map<string, { zip: File; item: ZipEntry }>
}

export const canPickDirectory = typeof window !== 'undefined' && !!window.showDirectoryPicker

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError'
}

// Opens the browser's folder picker. Rejects with an AbortError if the user cancels.
export async function pickDirectory(): Promise<DirectoryHandle> {
  return window.showDirectoryPicker!({ mode: 'read' })
}

// Walks a picked folder recursively, reporting the number of entries found as it goes.
export async function scanDirectory(
  root: DirectoryHandle,
  onProgress: (count: number) => void,
  signal: AbortSignal,
): Promise<ScanResult> {
  const entries: ScannedEntry[] = []
  const fileByPath = new Map<string, File>()
  let lastReport = 0
  const report = () => {
    if (entries.length - lastReport >= 250) {
      lastReport = entries.length
      onProgress(entries.length)
    }
  }

  async function walk(dir: DirectoryHandle, prefix: string) {
    const files: FileHandle[] = []
    const dirs: DirectoryHandle[] = []
    for await (const handle of dir.values()) {
      signal.throwIfAborted()
      if (handle.kind === 'file') files.push(handle)
      else dirs.push(handle)
    }

    // getFile() is the slow part, so read a batch of files at a time.
    for (let i = 0; i < files.length; i += 32) {
      signal.throwIfAborted()
      const batch = await Promise.all(files.slice(i, i + 32).map((h) => h.getFile()))
      for (const file of batch) {
        fileByPath.set(prefix + file.name, file)
        entries.push({
          path: prefix + file.name,
          is_dir: false,
          size: file.size,
          modified: file.lastModified || null,
        })
      }
      report()
    }

    for (const sub of dirs) {
      const path = prefix + sub.name
      entries.push({ path, is_dir: true, size: 0, modified: null })
      report()
      await walk(sub, path + '/')
    }
  }

  await walk(root, '')
  onProgress(entries.length)
  return { rootName: root.name, entries, files: fileByPath }
}

// Converts the files from an <input webkitdirectory>. Their webkitRelativePath starts with the
// picked folder's name, which is dropped. This input never reports empty folders.
export function scanFileList(files: FileList): ScanResult {
  const entries: ScannedEntry[] = []
  const fileByPath = new Map<string, File>()
  let rootName = ''
  for (const file of files) {
    const parts = file.webkitRelativePath.split('/')
    rootName ||= parts[0]
    const path = parts.slice(1).join('/')
    if (!path) continue
    fileByPath.set(path, file)
    entries.push({ path, is_dir: false, size: file.size, modified: file.lastModified || null })
  }
  return { rootName, entries, files: fileByPath }
}

const hasDetails = (ext: string) => IMAGE_META_EXTS.has(ext) || VIDEO_META_EXTS.has(ext) || AUDIO_META_EXTS.has(ext)

export const extOf = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

// Runs tasks with at most `limit` running at once. Stops starting new ones once aborted.
export async function pool<T>(items: T[], limit: number, signal: AbortSignal, run: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length && !signal.aborted) await run(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

export type DetailsSummary = {
  archives: number // ZIPs whose contents were listed
  archiveFiles: number // files found inside them
  unreadableArchives: number
  withDetails: number // files with photo, video or audio details
}

// Entries already listed inside ZIPs (by path), and the ZIPs holding a photo, video or track whose
// details are missing. Both are empty for a first scan.
function knownContents(entries: ScannedEntry[]) {
  const archives = new Set(entries.filter((e) => e.is_archive).map((e) => e.path))
  const inside = new Map<string, ScannedEntry>()
  const incomplete = new Set<string>()
  if (!archives.size) return { inside, incomplete }
  for (const e of entries) {
    for (let i = e.path.lastIndexOf('/'); i > 0; i = e.path.lastIndexOf('/', i - 1)) {
      const zip = e.path.slice(0, i)
      if (!archives.has(zip)) continue
      inside.set(e.path, e)
      if (!e.is_dir && !e.meta && e.taken === undefined && hasDetails(extOf(e.path))) incomplete.add(zip)
      break
    }
  }
  return { inside, incomplete }
}

// The second pass of a scan: lists what's inside each ZIP (from its central directory, without
// unpacking it) and reads photo, video and audio details from the start of each file. Adds the
// ZIPs' contents to scan.entries and fills in taken and meta. Stopping (signal) keeps what was
// read so far. Only these details ever leave the browser.
export async function readDetails(
  scan: ScanResult,
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
  { metadata = true }: { metadata?: boolean } = {},
): Promise<DetailsSummary> {
  scan.zipped ??= new Map()
  const summary: DetailsSummary = { archives: 0, archiveFiles: 0, unreadableArchives: 0, withDetails: 0 }
  const zips: ScannedEntry[] = []
  type MetaJob = { entry: ScannedEntry; blob: () => Promise<Blob | null> }
  const metaJobs: MetaJob[] = []
  const { inside, incomplete } = knownContents(scan.entries)
  for (const entry of scan.entries) {
    if (entry.is_dir) continue
    const file = scan.files.get(entry.path)
    if (!file) continue
    // Already known from the last scan of this source (reuseDetails). A ZIP is listed again only
    // to read details that are missing inside it.
    if (entry.meta || entry.taken !== undefined) continue
    if (entry.is_archive && !(metadata && incomplete.has(entry.path))) continue
    const ext = extOf(entry.path)
    if (ext === 'zip') zips.push(entry)
    else if (metadata && hasDetails(ext)) metaJobs.push({ entry, blob: async () => file })
  }

  let done = 0
  let total = zips.length + metaJobs.length
  let lastReport = 0
  const tick = () => {
    done++
    const now = performance.now()
    if (now - lastReport > 100 || done === total) {
      lastReport = now
      onProgress(done, total)
    }
  }
  onProgress(0, total)

  // ZIPs first: their stored (uncompressed) photos and videos join the details pass.
  const added: ScannedEntry[] = []
  await pool(zips, 2, signal, async (zip) => {
    const file = scan.files.get(zip.path)!
    let listed: ZipEntry[]
    try {
      listed = await listZip(file)
    } catch {
      summary.unreadableArchives++
      tick()
      return
    }
    const reused = zip.is_archive
    zip.is_archive = true
    summary.archives++
    for (const item of listed) {
      const known = reused ? inside.get(`${zip.path}/${item.path}`) : undefined
      if (known?.meta || known?.taken !== undefined) continue
      const entry: ScannedEntry = known ?? {
        path: `${zip.path}/${item.path}`,
        is_dir: item.is_dir,
        size: item.is_dir ? 0 : item.size,
        modified: item.modified,
      }
      if (!known) added.push(entry)
      if (item.is_dir) continue
      summary.archiveFiles++
      scan.zipped!.set(entry.path, { zip: file, item })
      if (metadata && item.method === 0 && !item.encrypted && hasDetails(extOf(item.path))) {
        metaJobs.push({ entry, blob: () => zipEntryBlob(file, item) })
        total++
      }
    }
    tick()
  })
  // A loop, not push(...added): a big ZIP has more entries than a call can take as arguments.
  for (const entry of added) scan.entries.push(entry)

  await pool(metaJobs, 4, signal, async ({ entry, blob }) => {
    try {
      const source = await blob()
      const meta = source ? await readMeta(source, extOf(entry.path)) : null
      if (meta) {
        const { taken, ...rest } = meta
        if (taken) entry.taken = taken
        if (Object.keys(rest).length) entry.meta = rest
        summary.withDetails++
      }
    } catch {
      // Unreadable files just have no details.
    }
    tick()
  })
  onProgress(done, total)
  return summary
}

// Counts files, folders (including ones implied by file paths) and total size, leaving out
// what's inside ZIPs (readDetails reports that).
export function summarize(entries: ScannedEntry[]) {
  const archives = new Set(entries.filter((e) => e.is_archive).map((e) => e.path))
  const inArchive = (path: string) => {
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
      if (archives.has(path.slice(0, i))) return true
    }
    return false
  }
  const dirs = new Set<string>()
  let files = 0
  let bytes = 0
  for (const e of entries) {
    if (archives.size && inArchive(e.path)) continue
    if (e.is_dir) dirs.add(e.path)
    else {
      files++
      bytes += e.size
    }
    for (let i = e.path.indexOf('/'); i > 0; i = e.path.indexOf('/', i + 1)) {
      dirs.add(e.path.slice(0, i))
    }
  }
  return { files, dirs: dirs.size, bytes }
}
