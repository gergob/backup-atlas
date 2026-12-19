import { api } from '@/lib/api'
import { extOf, pool, type ScanResult } from '@/lib/scan'
import { findCoverArt } from '@/lib/meta'
import { AUDIO_EXTS, THUMB_IMAGE_EXTS, THUMB_VIDEO_EXTS, makeThumb, zipEntryData, type Thumb } from '@/lib/thumbs'

// Photo previews for a scan: which files get one, making them in the browser (a few at a time),
// and sending them to the server once the disc is saved. Only the small WebP previews leave
// the browser.

export type PreviewOptions = { videos: boolean; zips: boolean; covers: boolean }

export type PreviewJob = {
  path: string
  video: boolean
  inZip: boolean
  cover?: boolean // an album cover, saved on the album's first track
  blob: () => Promise<Blob | null>
}

export const AVERAGE_PREVIEW_BYTES = 15 * 1024

export function previewJobs(scan: ScanResult, opts: PreviewOptions): PreviewJob[] {
  const jobs: PreviewJob[] = []
  for (const [path, file] of scan.files) {
    const ext = extOf(path)
    if (THUMB_IMAGE_EXTS.has(ext)) jobs.push({ path, video: false, inZip: false, blob: async () => file })
    else if (opts.videos && THUMB_VIDEO_EXTS.has(ext)) jobs.push({ path, video: true, inZip: false, blob: async () => file })
  }
  if (opts.covers) jobs.push(...coverJobs(scan))
  // Photos only from ZIPs: a video would have to be unpacked whole.
  if (opts.zips) {
    for (const [path, { zip, item }] of scan.zipped ?? []) {
      if (THUMB_IMAGE_EXTS.has(extOf(path)) && !item.encrypted && item.size <= 60 * 1024 * 1024) {
        jobs.push({ path, video: false, inZip: true, blob: () => zipEntryData(zip, item) })
      }
    }
  }
  return jobs
}

export const COVER_FILE = /^(cover|folder|front)\.(jpe?g|png)$/i

// One cover per album and folder (per folder when the tags weren't read), saved on the first
// track: the picture embedded in that track, or else cover.jpg, folder.jpg or front.jpg next to it.
function coverJobs(scan: ScanResult): PreviewJob[] {
  const meta = new Map(scan.entries.map((e) => [e.path, e.meta]))
  const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
  const pictures = new Map<string, File>()
  const albums = new Map<string, { path: string; file: File; track: number }[]>()
  for (const [path, file] of scan.files) {
    const folder = folderOf(path)
    if (COVER_FILE.test(file.name)) {
      if (!pictures.has(folder)) pictures.set(folder, file)
      continue
    }
    if (!AUDIO_EXTS.has(extOf(path))) continue
    const m = meta.get(path)
    const key = `${folder}\u0000${m?.album?.trim().toLowerCase() ?? ''}`
    const list = albums.get(key) ?? []
    list.push({ path, file, track: m?.track ?? Infinity })
    albums.set(key, list)
  }
  return [...albums.values()].map((tracks) => {
    tracks.sort((a, b) => a.track - b.track || a.path.localeCompare(b.path, undefined, { numeric: true }))
    const first = tracks[0]
    return {
      path: first.path,
      video: false,
      inZip: false,
      cover: true,
      blob: async () => (await findCoverArt(first.file)) ?? pictures.get(folderOf(first.path)) ?? null,
    }
  })
}

// Counts for the option box: photos, videos and albums that would get a preview.
export function previewCounts(scan: ScanResult, opts: PreviewOptions) {
  const jobs = previewJobs(scan, { videos: true, zips: true, covers: true })
  const photos = jobs.filter((j) => !j.video && !j.cover && (opts.zips || !j.inZip)).length
  const videos = jobs.filter((j) => j.video).length
  const zipPhotos = jobs.filter((j) => j.inZip).length
  const albums = jobs.filter((j) => j.cover).length
  return { photos, videos, zipPhotos, albums, total: photos + (opts.videos ? videos : 0) + (opts.covers ? albums : 0) }
}

export type PreviewProgress = { done: number; total: number; made: number; secondsLeft: number | null; recent: string[] }

// Makes previews for the jobs not already in `made`, adding to it. Stops early when aborted,
// keeping what's done. `recent` holds object URLs of the last few previews, for the dialog.
export async function makePreviews(
  jobs: PreviewJob[],
  made: Map<string, Thumb>,
  onProgress: (p: PreviewProgress) => void,
  signal: AbortSignal,
) {
  const todo = jobs.filter((j) => !made.has(j.path))
  const total = todo.length
  const recent: string[] = []
  const started = performance.now()
  let done = 0
  let last = 0
  const report = (force = false) => {
    const now = performance.now()
    if (!force && now - last < 150) return
    last = now
    const rate = done / ((now - started) / 1000)
    const secondsLeft = done >= 5 && rate > 0 ? (total - done) / rate : null
    onProgress({ done, total, made: made.size, secondsLeft, recent: [...recent] })
  }
  report(true)
  await pool(todo, 3, signal, async (job) => {
    try {
      const blob = await job.blob()
      // A cover is a JPEG or PNG whatever the track's extension; the decoder sniffs the bytes.
      const ext = job.cover ? 'jpg' : extOf(job.path)
      const thumb = blob && !signal.aborted ? await makeThumb(blob, ext, signal) : null
      if (thumb && !signal.aborted) {
        made.set(job.path, thumb)
        recent.push(URL.createObjectURL(thumb.blob))
        while (recent.length > 6) URL.revokeObjectURL(recent.shift()!)
      }
    } catch {
      // No preview for this one.
    }
    done++
    report()
  })
  report(true)
  // The dialog keeps the last ones on screen; they're freed when it closes (revokeRecent).
  return recent
}

export const revokeRecent = (urls: string[]) => urls.forEach((u) => URL.revokeObjectURL(u))

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// Sends previews in batches; the server matches them to the disc's entries by path.
export async function uploadPreviews(
  discId: number,
  thumbs: [string, Thumb][],
  onProgress: (done: number, total: number) => void,
): Promise<number> {
  let saved = 0
  onProgress(0, thumbs.length)
  for (let i = 0; i < thumbs.length; i += 40) {
    const batch = thumbs.slice(i, i + 40)
    const items = await Promise.all(
      batch.map(async ([path, t]) => ({ path, data: await base64(t.blob), width: t.width, height: t.height })),
    )
    saved += (await api.uploadThumbs(discId, items)).saved
    onProgress(Math.min(i + 40, thumbs.length), thumbs.length)
  }
  return saved
}
