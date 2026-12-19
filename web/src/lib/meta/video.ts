// Video metadata: MP4 / MOV / M4V / 3GP parsed directly; other containers through the
// browser's media element (duration and size only).

import { cleanText, domMediaMeta, finishMeta, parseIsoDate } from './bytes'
import { childBoxes, readIlstTags, readMoov, readMvhd, trackHandler, trackSize } from './isobmff'
import type { FileMeta } from './types'

export const ISOBMFF_VIDEO_EXTS: ReadonlySet<string> = new Set(['mp4', 'm4v', 'mov', '3gp', '3g2', 'qt'])

export async function readVideoMeta(blob: Blob, ext: string): Promise<FileMeta | null> {
  let meta: FileMeta = {}
  try {
    const e = ext.toLowerCase().replace(/^\./, '')
    if (ISOBMFF_VIDEO_EXTS.has(e)) meta = (await readIsobmffVideo(blob)) ?? {}
  } catch {
    meta = {}
  }
  try {
    if (meta.duration === undefined) {
      const dom = await domMediaMeta(blob, 'video')
      if (dom) {
        if (dom.duration) meta.duration = dom.duration
        if (dom.width && dom.height && !meta.width) {
          meta.width = dom.width
          meta.height = dom.height
        }
      }
    }
  } catch {
    // ignore
  }
  return finishMeta(meta)
}

async function readIsobmffVideo(blob: Blob): Promise<FileMeta | null> {
  const r = await readMoov(blob)
  if (!r) return null
  const { view: v, moov } = r
  const out: FileMeta = {}
  const mvhd = readMvhd(v, moov)
  out.duration = mvhd.duration
  out.taken = mvhd.created

  let size: { width: number; height: number } | undefined
  let fallback: { width: number; height: number } | undefined
  for (const trak of childBoxes(v, moov.dataStart, moov.end)) {
    if (trak.type !== 'trak') continue
    const s = trackSize(v, trak)
    if (!s) continue
    if (trackHandler(v, trak) === 'vide') {
      size = s
      break
    }
    fallback ??= s
  }
  size ??= fallback
  if (size) {
    out.width = size.width
    out.height = size.height
  }

  const tags = readIlstTags(v, moov)
  const text = (k: string) => (typeof tags[k] === 'string' ? cleanText(tags[k] as string) : undefined)
  out.make = text('com.apple.quicktime.make') ?? text('©mak')
  out.model = text('com.apple.quicktime.model') ?? text('©mod')
  const created = parseIsoDate(text('com.apple.quicktime.creationdate'))
  if (created !== undefined) out.taken = created
  return out
}
