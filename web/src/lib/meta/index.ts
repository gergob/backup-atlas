// Metadata read in the browser from a file's own bytes during a scan. Only the extracted
// fields leave the browser.

import { readAudioMeta } from './audio'
import { readImageMeta } from './exif'
import type { FileMeta } from './types'
import { readVideoMeta } from './video'

export type { FileMeta, ZipEntry } from './types'
export { readImageMeta } from './exif'
export { readVideoMeta } from './video'
export { findCoverArt, readAudioMeta } from './audio'
export { listZip, zipEntryBlob, zipEntryData } from './zip'
export { findEmbeddedJpeg, findHeifThumb, hevcCodecString, type EmbeddedJpeg, type HeifThumb } from './exif'

export const IMAGE_META_EXTS: ReadonlySet<string> = new Set([
  'jpg',
  'jpeg',
  'heic',
  'heif',
  'tif',
  'tiff',
  'dng',
  'cr2',
  'nef',
  'arw',
  'orf',
  'rw2',
  'pef',
  'srw',
])

export const VIDEO_META_EXTS: ReadonlySet<string> = new Set([
  'mp4',
  'm4v',
  'mov',
  '3gp',
  'mkv',
  'webm',
  'avi',
  'wmv',
  'mts',
  'm2ts',
  'mpg',
  'mpeg',
])

export const AUDIO_META_EXTS: ReadonlySet<string> = new Set(['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'oga', 'opus', 'wav'])

// Reads what it can for a file, chosen by its extension (lower case, no dot). Never throws.
export async function readMeta(blob: Blob, ext: string): Promise<FileMeta | null> {
  try {
    const e = ext.toLowerCase().replace(/^\./, '')
    if (IMAGE_META_EXTS.has(e)) return await readImageMeta(blob, e)
    if (VIDEO_META_EXTS.has(e)) return await readVideoMeta(blob, e)
    if (AUDIO_META_EXTS.has(e)) return await readAudioMeta(blob, e)
    return null
  } catch {
    return null
  }
}
