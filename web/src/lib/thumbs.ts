// Small previews of photos and videos, made in the browser during a scan: WebP, at most
// 320 px on the long side. Files often live on slow optical discs, so this reads as little
// as it can: the JPEG preview embedded in EXIF and RAW files, or the thumbnail item of a
// HEIC, before falling back to decoding the whole file.

import { latin1, readView } from '@/lib/meta/bytes'
import { findEmbeddedJpeg, findHeifThumb, hevcCodecString, type EmbeddedJpeg, type HeifThumb } from '@/lib/meta/exif'

// For ZIPs: the bytes of a stored or deflated entry, or null.
export { zipEntryData } from '@/lib/meta/zip'

// WebP, or JPEG in browsers that can't encode WebP (Safari).
export type Thumb = { blob: Blob; width: number; height: number }

const SIZE = 320 // long side of a preview
const MAX_DECODE = 60 * 1024 * 1024 // don't decode bigger files whole
const FULL_JPEG = 15 * 1024 * 1024 // decode JPEGs up to this size rather than use a tiny EXIF thumbnail
const VIDEO_TIMEOUT = 8000

const RAW_EXTS: ReadonlySet<string> = new Set(['dng', 'cr2', 'nef', 'arw', 'orf', 'rw2', 'pef', 'srw'])

export const THUMB_IMAGE_EXTS: ReadonlySet<string> = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'avif',
  'gif',
  'bmp',
  'heic',
  'heif',
  'tif',
  'tiff',
  ...RAW_EXTS,
])

// Audio files that can carry an album cover.
export const AUDIO_EXTS: ReadonlySet<string> = new Set(['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'oga', 'opus', 'wav', 'aif', 'aiff'])

export const THUMB_VIDEO_EXTS: ReadonlySet<string> = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', '3gp'])

// Makes a preview of a photo or video. ext is lower case without the dot. Never throws;
// null when no preview can be made or when signal is aborted.
export async function makeThumb(blob: Blob, ext: string, signal?: AbortSignal): Promise<Thumb | null> {
  try {
    if (signal?.aborted) return null
    const e = ext.toLowerCase().replace(/^\./, '')
    let thumb: Thumb | null = null
    if (THUMB_VIDEO_EXTS.has(e)) thumb = await videoThumb(blob, signal)
    else if (THUMB_IMAGE_EXTS.has(e)) thumb = await imageThumb(blob, e, signal)
    return signal?.aborted ? null : thumb
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- Photos

async function imageThumb(blob: Blob, ext: string, signal?: AbortSignal): Promise<Thumb | null> {
  // Sniff the signature: extensions lie (e.g. a .jpg that is really a HEIC).
  const head = await readView(blob, 0, 12)
  if (head.byteLength < 8) return null
  const sig = head.getUint16(0)
  const isJpeg = sig === 0xffd8
  const isTiff = sig === 0x4949 || sig === 0x4d4d
  const brand = head.byteLength >= 12 ? latin1(head, 8, 4) : ''
  const isHeif = latin1(head, 4, 4) === 'ftyp' && brand !== 'avif' && brand !== 'avis'
  const raw = RAW_EXTS.has(ext)

  if (isJpeg || isTiff) {
    const emb = await findEmbeddedJpeg(blob)
    if (signal?.aborted) return null
    // A JPEG's EXIF thumbnail is usually 160 x 120: decode the photo itself unless it's huge.
    const preferFull = isJpeg && blob.size <= FULL_JPEG && (!emb || Math.max(emb.width, emb.height) < 200)
    if (emb && !preferFull) {
      const t = await fromEmbedded(blob, emb)
      if (t) return t
    }
    // Browsers can't decode RAW files (and only Safari decodes TIFF).
    if (!raw && blob.size <= MAX_DECODE) {
      const t = await fromFile(blob)
      if (t) return t
    }
    return emb && preferFull ? fromEmbedded(blob, emb) : null
  }
  if (isHeif) return heifThumb(blob, signal)
  if (raw || blob.size > MAX_DECODE) return null
  return fromFile(blob)
}

// The embedded JPEG carries no orientation of its own: apply the parent file's.
async function fromEmbedded(blob: Blob, emb: EmbeddedJpeg): Promise<Thumb | null> {
  return fromBitmap(await decode(blob.slice(emb.offset, emb.offset + emb.length), 'none'), emb.orientation)
}

// Decodes a whole image file; the browser applies its EXIF orientation.
async function fromFile(blob: Blob): Promise<Thumb | null> {
  const opts: ImageBitmapOptions = { imageOrientation: 'from-image' }
  if (blob.size > 2 * 1024 * 1024) {
    // Let the browser decode big files at a reduced size. Only the width is given, so the
    // aspect ratio holds whether the browser resizes before or after turning the image.
    opts.resizeWidth = SIZE * 2
    opts.resizeQuality = 'medium'
  }
  return fromBitmap(await decode(blob, 'from-image', opts), 1)
}

async function fromBitmap(bmp: ImageBitmap | null, orientation: number): Promise<Thumb | null> {
  if (!bmp) return null
  try {
    const canvas = draw(bmp, bmp.width, bmp.height, orientation)
    return canvas ? await encode(canvas) : null
  } finally {
    bmp.close()
  }
}

async function decode(blob: Blob, orientation: ImageOrientation, opts: ImageBitmapOptions = {}): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap === 'undefined') return null
  try {
    return await createImageBitmap(blob, { ...opts, imageOrientation: orientation })
  } catch {
    // Older browsers reject imageOrientation 'none': try without options.
    if (orientation !== 'none') return null
    try {
      return await createImageBitmap(blob)
    } catch {
      return null
    }
  }
}

// ---------------------------------------------------------------- HEIC / HEIF

// Whether createImageBitmap decodes HEIC here (Safari does, Chrome doesn't). Unknown at
// first; set once a file decodes either way, so Chrome stops reading whole files in vain.
let heicNative: boolean | undefined

async function heifThumb(blob: Blob, signal?: AbortSignal): Promise<Thumb | null> {
  if (heicNative !== false && blob.size <= MAX_DECODE) {
    const t = await fromFile(blob)
    if (t) {
      heicNative = true
      return t
    }
  }
  if (signal?.aborted) return null
  const item = await findHeifThumb(blob)
  if (!item) return null
  const data = new Uint8Array(await new Blob(item.extents.map((e) => blob.slice(e.offset, e.offset + e.length))).arrayBuffer())
  if (signal?.aborted) return null
  const t = item.type === 'jpeg' ? await fromBitmap(await decode(new Blob([data]), 'none'), item.orientation) : await fromHevc(data, item)
  if (t && heicNative === undefined) heicNative = false
  return t
}

// Decodes one HEVC image item with WebCodecs. The item's data is already length-prefixed
// NAL units, as the 'hvc1' format with the hvcC record as description expects.
async function fromHevc(data: Uint8Array, item: HeifThumb): Promise<Thumb | null> {
  if (typeof VideoDecoder === 'undefined' || !item.config) return null
  const codec = hevcCodecString(item.config)
  if (!codec) return null
  const config: VideoDecoderConfig = { codec, description: item.config }
  if (item.width && item.height) {
    config.codedWidth = item.width
    config.codedHeight = item.height
  }
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null)
  if (!support?.supported) return null

  const out: { frame?: VideoFrame } = {}
  const decoder = new VideoDecoder({
    output: (f) => {
      out.frame?.close()
      out.frame = f
    },
    error: () => {},
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    decoder.configure(config)
    decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: 0, data }))
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timed out')), 5000)
    })
    await Promise.race([decoder.flush(), timeout])
    const f = out.frame
    if (!f) return null
    const canvas = draw(f, f.displayWidth, f.displayHeight, item.orientation)
    return canvas ? await encode(canvas) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    out.frame?.close()
    if (decoder.state !== 'closed') decoder.close()
  }
}

// ---------------------------------------------------------------- Videos

// Grabs the frame at 1 s (or half way through shorter videos) through a <video> element.
async function videoThumb(blob: Blob, signal?: AbortSignal): Promise<Thumb | null> {
  if (typeof document === 'undefined' || !URL.createObjectURL) return null
  const video = document.createElement('video')
  const url = URL.createObjectURL(blob)
  try {
    const canvas = await new Promise<Canvas | null>((resolve) => {
      let done = false
      const finish = (c: Canvas | null) => {
        if (done) return
        done = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(c)
      }
      const onAbort = () => finish(null)
      const timer = setTimeout(() => finish(null), VIDEO_TIMEOUT)
      signal?.addEventListener('abort', onAbort)
      video.muted = true
      video.playsInline = true
      video.preload = 'metadata'
      video.onerror = () => finish(null)
      video.onloadedmetadata = () => {
        const d = video.duration
        video.currentTime = Number.isFinite(d) && d > 0 && d < 2 ? d / 2 : 1
      }
      video.onseeked = () => {
        try {
          finish(draw(video, video.videoWidth, video.videoHeight, 1))
        } catch {
          finish(null)
        }
      }
      video.src = url
    })
    return canvas ? await encode(canvas) : null
  } finally {
    video.onloadedmetadata = null
    video.onseeked = null
    video.onerror = null
    try {
      video.removeAttribute('src')
      video.load()
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url)
  }
}

// ---------------------------------------------------------------- Drawing

type Canvas = OffscreenCanvas | HTMLCanvasElement
type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D

// Canvas transforms for EXIF orientations 2-8, for a canvas of W x H (already turned).
function orientTransform(o: number, W: number, H: number): [number, number, number, number, number, number] | null {
  switch (o) {
    case 2:
      return [-1, 0, 0, 1, W, 0] // mirrored
    case 3:
      return [-1, 0, 0, -1, W, H] // upside down
    case 4:
      return [1, 0, 0, -1, 0, H] // flipped top to bottom
    case 5:
      return [0, 1, 1, 0, 0, 0] // transposed
    case 6:
      return [0, 1, -1, 0, W, 0] // turned 90 degrees clockwise
    case 7:
      return [0, -1, -1, 0, W, H] // transversed
    case 8:
      return [0, -1, 1, 0, 0, H] // turned 90 degrees anti-clockwise
    default:
      return null
  }
}

function makeContext(w: number, h: number): Context | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const ctx = new OffscreenCanvas(w, h).getContext('2d')
    if (ctx) return ctx
  }
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')
}

// Draws a w x h source, turned by an EXIF orientation (1-8), at most SIZE on the long side.
function draw(src: CanvasImageSource, w: number, h: number, orientation: number): Canvas | null {
  if (!(w > 0 && h > 0)) return null
  const turn = orientation >= 5 && orientation <= 8
  const ow = turn ? h : w
  const oh = turn ? w : h
  const scale = Math.min(1, SIZE / Math.max(ow, oh))
  const W = Math.max(1, Math.round(ow * scale))
  const H = Math.max(1, Math.round(oh * scale))
  const ctx = makeContext(W, H)
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  const t = orientTransform(orientation, W, H)
  if (t) ctx.setTransform(...t)
  ctx.drawImage(src, 0, 0, turn ? H : W, turn ? W : H)
  return ctx.canvas
}

let webpOk = true

// WebP at 0.7. Browsers that can't encode WebP (Safari) hand back a PNG instead: then use
// JPEG at 0.75. The server stores the bytes as they come, so both work.
async function encode(canvas: Canvas): Promise<Thumb | null> {
  const formats: [string, number][] = webpOk ? [['image/webp', 0.7], ['image/jpeg', 0.75]] : [['image/jpeg', 0.75]]
  for (const [type, quality] of formats) {
    const blob =
      'convertToBlob' in canvas
        ? await canvas.convertToBlob({ type, quality })
        : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
    if (blob && blob.type === type) return { blob, width: canvas.width, height: canvas.height }
    if (type === 'image/webp') webpOk = false
  }
  return null
}
