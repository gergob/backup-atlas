// Photo metadata: EXIF from JPEG, TIFF (and TIFF-based RAW formats) and HEIC/HEIF.

import {
  blobSource,
  bytesOf,
  cleanText,
  dateFromParts,
  finishMeta,
  getUintN,
  latin1,
  positive,
  readView,
  round,
  subSource,
  utf8,
  type ByteSource,
} from './bytes'
import { childBoxes, metaContent, topLevelBoxes, type Box } from './isobmff'
import type { FileMeta } from './types'

export const TIFF_EXTS: ReadonlySet<string> = new Set(['tif', 'tiff', 'dng', 'cr2', 'nef', 'arw', 'orf', 'rw2', 'pef', 'srw'])

export async function readImageMeta(blob: Blob, ext: string): Promise<FileMeta | null> {
  try {
    const e = ext.toLowerCase().replace(/^\./, '')
    // Sniff the signature too: extensions lie (e.g. a .jpg that is really a HEIC).
    const head = await readView(blob, 0, 12)
    if (head.byteLength < 8) return null
    if (head.getUint16(0) === 0xffd8) return await readJpeg(blob)
    const order = head.getUint16(0)
    if (order === 0x4949 || order === 0x4d4d) return await readTiffFile(blob)
    if (latin1(head, 4, 4) === 'ftyp') return await readHeif(blob)
    if (e === 'jpg' || e === 'jpeg') return await readJpeg(blob)
    return null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- TIFF / EXIF

type Entry = { type: number; count: number; off: number }
type Ifd = Map<number, Entry>

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 }

type Tiff = { src: ByteSource; le: boolean }

async function readIfd(t: Tiff, off: number): Promise<{ ifd: Ifd; next: number } | null> {
  const head = await t.src.read(off, 2)
  if (!head) return null
  const n = head.getUint16(0, t.le)
  if (n === 0 || n > 1000) return null
  const v = await t.src.read(off + 2, n * 12 + 4)
  const body = v ?? (await t.src.read(off + 2, n * 12))
  if (!body) return null
  const ifd: Ifd = new Map()
  for (let i = 0; i < n; i++) {
    const p = i * 12
    const tag = body.getUint16(p, t.le)
    const type = body.getUint16(p + 2, t.le)
    const count = body.getUint32(p + 4, t.le)
    const size = (TYPE_SIZE[type] ?? 0) * count
    if (!size) continue
    const valueOff = size <= 4 ? off + 2 + p + 8 : body.getUint32(p + 8, t.le)
    if (!ifd.has(tag)) ifd.set(tag, { type, count, off: valueOff })
  }
  const next = v ? v.getUint32(n * 12, t.le) : 0
  return { ifd, next }
}

async function num(t: Tiff, e: Entry | undefined): Promise<number | undefined> {
  if (!e) return undefined
  const size = TYPE_SIZE[e.type] ?? 0
  const v = await t.src.read(e.off, size)
  if (!v) return undefined
  switch (e.type) {
    case 1:
    case 7:
      return v.getUint8(0)
    case 6:
      return v.getInt8(0)
    case 3:
      return v.getUint16(0, t.le)
    case 8:
      return v.getInt16(0, t.le)
    case 4:
    case 13:
      return v.getUint32(0, t.le)
    case 9:
      return v.getInt32(0, t.le)
    case 5: {
      const d = v.getUint32(4, t.le)
      return d ? v.getUint32(0, t.le) / d : undefined
    }
    case 10: {
      const d = v.getInt32(4, t.le)
      return d ? v.getInt32(0, t.le) / d : undefined
    }
    case 11:
      return v.getFloat32(0, t.le)
    case 12:
      return v.getFloat64(0, t.le)
    default:
      return undefined
  }
}

async function str(t: Tiff, e: Entry | undefined): Promise<string | undefined> {
  if (!e || (e.type !== 2 && e.type !== 7 && e.type !== 1)) return undefined
  const v = await t.src.read(e.off, Math.min(e.count, 1024))
  if (!v) return undefined
  let s = utf8(v)
  const nul = s.indexOf('\0')
  if (nul >= 0) s = s.slice(0, nul)
  return cleanText(s)
}

// Parses "YYYY:MM:DD HH:MM:SS" with an optional "+02:00" offset.
export function exifDate(s: string | undefined, offset?: string): number | undefined {
  if (!s) return undefined
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s.trim())
  if (!m) return undefined
  const off = offset && /^(?:Z|[+-]\d{2}:?\d{2})$/i.test(offset.trim()) ? offset.trim() : undefined
  return dateFromParts(+m[1], +m[2], +m[3], +m[4], +m[5], +m[6], off)
}

type ExifInfo = FileMeta & { orientation?: number }

// Parses a TIFF structure (the EXIF payload or a whole TIFF file) starting at offset 0
// of the source.
async function parseTiff(src: ByteSource, isFile: boolean): Promise<ExifInfo | null> {
  const h = await src.read(0, 8)
  if (!h) return null
  const bo = h.getUint16(0)
  if (bo !== 0x4949 && bo !== 0x4d4d) return null
  const le = bo === 0x4949
  const magic = h.getUint16(2, le)
  // 42 = TIFF; ORF uses 0x4f52 / 0x5352, RW2 uses 0x55.
  if (magic !== 42 && magic !== 0x4f52 && magic !== 0x5352 && magic !== 0x55) return null
  const t: Tiff = { src, le }
  const ifd0r = await readIfd(t, h.getUint32(4, le))
  if (!ifd0r) return null
  const ifd0 = ifd0r.ifd
  const out: ExifInfo = {}
  out.make = await str(t, ifd0.get(0x010f))
  out.model = await str(t, ifd0.get(0x0110))
  out.orientation = await num(t, ifd0.get(0x0112))

  let exif: Ifd | undefined
  const exifPtr = await num(t, ifd0.get(0x8769))
  if (exifPtr) exif = (await readIfd(t, exifPtr))?.ifd
  if (exif) {
    out.exposure = positive(await num(t, exif.get(0x829a)))
    out.fnumber = round(positive(await num(t, exif.get(0x829d))), 2)
    out.iso = positive(await num(t, exif.get(0x8827))) ?? positive(await num(t, exif.get(0x8833)))
    out.focal = round(positive(await num(t, exif.get(0x920a))), 2)
    out.focal35 = positive(await num(t, exif.get(0xa405)))
    out.lens = await str(t, exif.get(0xa434))
    out.taken =
      exifDate(await str(t, exif.get(0x9003)), await str(t, exif.get(0x9011))) ??
      exifDate(await str(t, exif.get(0x9004)), await str(t, exif.get(0x9012)))
    const w = positive(await num(t, exif.get(0xa002)))
    const hh = positive(await num(t, exif.get(0xa003)))
    if (w && hh) {
      out.width = w
      out.height = hh
    }
  }
  if (out.taken === undefined) out.taken = exifDate(await str(t, ifd0.get(0x0132)), exif ? await str(t, exif.get(0x9010)) : undefined)

  if (!out.width) {
    // Main image size: IFD0, or for RAW files the biggest full-resolution sub-image.
    const candidates: Ifd[] = [ifd0]
    if (isFile) {
      const sub = ifd0.get(0x014a)
      if (sub && (sub.type === 4 || sub.type === 13)) {
        for (let i = 0; i < Math.min(sub.count, 8); i++) {
          const ptr = await num(t, { type: 4, count: 1, off: sub.off + i * 4 })
          const r = ptr ? await readIfd(t, ptr) : null
          if (r) candidates.push(r.ifd)
        }
      }
    }
    let best = 0
    for (const ifd of candidates) {
      const kind = await num(t, ifd.get(0x00fe))
      if (kind !== undefined && kind !== 0 && candidates.length > 1) continue
      const w = positive(await num(t, ifd.get(0x0100)))
      const hh = positive(await num(t, ifd.get(0x0101)))
      if (w && hh && w * hh > best) {
        best = w * hh
        out.width = w
        out.height = hh
      }
    }
  }
  return out
}

function finishImage(info: ExifInfo | null, width?: number, height?: number, swap?: boolean): FileMeta | null {
  const out: ExifInfo = { ...(info ?? {}) }
  const orientation = out.orientation
  delete out.orientation
  if (width && height) {
    out.width = width
    out.height = height
  }
  const turn = swap ?? (orientation !== undefined && orientation >= 5 && orientation <= 8)
  if (turn && out.width && out.height) [out.width, out.height] = [out.height, out.width]
  return finishMeta(out)
}

async function readTiffFile(blob: Blob): Promise<FileMeta | null> {
  return finishImage(await parseTiff(blobSource(blob), true))
}

// ---------------------------------------------------------------- JPEG

async function readJpeg(blob: Blob): Promise<FileMeta | null> {
  const src = blobSource(blob)
  const LIMIT = Math.min(blob.size, 1024 * 1024)
  let pos = 2
  let info: ExifInfo | null = null
  let width: number | undefined
  let height: number | undefined
  while (pos + 4 <= LIMIT) {
    const m = await src.read(pos, 4)
    if (!m) break
    if (m.getUint8(0) !== 0xff) break
    const marker = m.getUint8(1)
    if (marker === 0xff) {
      pos++ // fill byte
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2
      continue
    }
    if (marker === 0xda || marker === 0xd9) break
    const len = m.getUint16(2)
    if (len < 2) break
    const seg = pos + 4
    if (marker === 0xe1 && !info && len >= 14) {
      const sig = await src.read(seg, 6)
      if (sig && latin1(sig, 0, 4) === 'Exif' && sig.getUint16(4) === 0) {
        info = await parseTiff(subSource(src, seg + 6, len - 8), false)
      }
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const sof = await src.read(seg, 5)
      if (sof && width === undefined) {
        height = sof.getUint16(1)
        width = sof.getUint16(3)
      }
    }
    if (width !== undefined && info) break
    pos += 2 + len
  }
  return finishImage(info, width, height)
}

// ---------------------------------------------------------------- HEIC / HEIF

async function readHeif(blob: Blob): Promise<FileMeta | null> {
  const top = await topLevelBoxes(blob)
  const metaBox = top.find((b) => b.type === 'meta')
  if (!metaBox || metaBox.end - metaBox.start > 16 * 1024 * 1024) return null
  const v = await readView(blob, metaBox.start, metaBox.end)
  const meta = metaContent(v, { type: 'meta', start: 0, dataStart: metaBox.dataStart - metaBox.start, end: v.byteLength })
  const kids = childBoxes(v, meta.dataStart, meta.end)
  const box = (type: string) => kids.find((b) => b.type === type)

  // pitm: primary item
  let primary: number | undefined
  const pitm = box('pitm')
  if (pitm && pitm.dataStart + 6 <= pitm.end) {
    primary = v.getUint8(pitm.dataStart) === 0 ? v.getUint16(pitm.dataStart + 4) : v.getUint32(pitm.dataStart + 4)
  }

  // iinf: find the Exif item
  let exifId: number | undefined
  const iinf = box('iinf')
  if (iinf) {
    const ver = v.getUint8(iinf.dataStart)
    const first = iinf.dataStart + 4 + (ver === 0 ? 2 : 4)
    for (const infe of childBoxes(v, first, iinf.end)) {
      if (infe.type !== 'infe') continue
      const d = infe.dataStart
      const iv = v.getUint8(d)
      if (iv < 2) continue
      const id = iv === 2 ? v.getUint16(d + 4) : v.getUint32(d + 4)
      const typeOff = d + 4 + (iv === 2 ? 2 : 4) + 2
      if (typeOff + 4 <= infe.end && latin1(v, typeOff, 4) === 'Exif') {
        exifId = id
        break
      }
    }
  }

  // iloc: where the Exif item lives
  let exifOff: number | undefined
  let exifLen: number | undefined
  const iloc = box('iloc')
  if (iloc && exifId !== undefined) {
    const found = ilocFind(v, iloc, exifId)
    if (found) {
      exifOff = found.offset
      exifLen = found.length
    }
  }

  // iprp: image size of the primary item (ispe) and its rotation (irot)
  let width: number | undefined
  let height: number | undefined
  let swap: boolean | undefined
  const iprp = box('iprp')
  if (iprp) {
    const parts = childBoxes(v, iprp.dataStart, iprp.end)
    const ipco = parts.find((b) => b.type === 'ipco')
    const ipma = parts.find((b) => b.type === 'ipma')
    const props = ipco ? childBoxes(v, ipco.dataStart, ipco.end) : []
    const assoc = ipma && primary !== undefined ? ipmaFind(v, ipma, primary) : undefined
    const readIspe = (b: Box) =>
      b.dataStart + 12 <= b.end ? { w: v.getUint32(b.dataStart + 4), h: v.getUint32(b.dataStart + 8) } : undefined
    if (assoc) {
      for (const idx of assoc) {
        const p = props[idx - 1]
        if (!p) continue
        if (p.type === 'ispe' && width === undefined) {
          const s = readIspe(p)
          if (s) {
            width = s.w
            height = s.h
          }
        } else if (p.type === 'irot' && p.dataStart < p.end) {
          const angle = v.getUint8(p.dataStart) & 3
          swap = angle === 1 || angle === 3
        }
      }
      if (swap === undefined) swap = false
    }
    if (width === undefined) {
      let best = 0
      for (const p of props) {
        if (p.type !== 'ispe') continue
        const s = readIspe(p)
        if (s && s.w * s.h > best) {
          best = s.w * s.h
          width = s.w
          height = s.h
        }
      }
    }
  }

  let info: ExifInfo | null = null
  if (exifOff !== undefined && exifLen !== undefined && exifLen > 4) {
    const src = blobSource(blob)
    const pre = await src.read(exifOff, 4)
    if (pre) {
      const skip = pre.getUint32(0)
      if (skip < exifLen - 4) info = await parseTiff(subSource(src, exifOff + 4 + skip, exifLen - 4 - skip), false)
    }
  }
  return finishImage(info, positive(width), positive(height), swap)
}

// Finds an item's first extent in an iloc box (construction method 0 = file offset only).
function ilocFind(v: DataView, iloc: Box, itemId: number): { offset: number; length: number } | undefined {
  let p = iloc.dataStart
  const ver = v.getUint8(p)
  if (ver > 2) return undefined
  p += 4
  const a = v.getUint8(p)
  const b = v.getUint8(p + 1)
  p += 2
  const offSize = a >> 4
  const lenSize = a & 15
  const baseSize = b >> 4
  const idxSize = ver === 1 || ver === 2 ? b & 15 : 0
  const count = ver < 2 ? v.getUint16(p) : v.getUint32(p)
  p += ver < 2 ? 2 : 4
  for (let i = 0; i < count; i++) {
    if (p + 4 > iloc.end) return undefined
    const id = ver < 2 ? v.getUint16(p) : v.getUint32(p)
    p += ver < 2 ? 2 : 4
    let method = 0
    if (ver === 1 || ver === 2) {
      method = v.getUint16(p) & 15
      p += 2
    }
    p += 2 // data_reference_index
    const base = getUintN(v, p, baseSize)
    p += baseSize
    const extents = v.getUint16(p)
    p += 2
    let first: { offset: number; length: number } | undefined
    for (let j = 0; j < extents; j++) {
      p += idxSize
      if (p + offSize + lenSize > iloc.end) return undefined
      const off = getUintN(v, p, offSize)
      p += offSize
      const len = getUintN(v, p, lenSize)
      p += lenSize
      if (j === 0) first = { offset: base + off, length: len }
    }
    if (id === itemId) return method === 0 ? first : undefined
  }
  return undefined
}

// The 1-based ipco property indexes associated with an item.
function ipmaFind(v: DataView, ipma: Box, itemId: number): number[] | undefined {
  let p = ipma.dataStart
  const ver = v.getUint8(p)
  const flags = v.getUint32(p) & 0xffffff
  p += 4
  if (p + 4 > ipma.end) return undefined
  const count = v.getUint32(p)
  p += 4
  for (let i = 0; i < count && p < ipma.end; i++) {
    const id = ver < 1 ? v.getUint16(p) : v.getUint32(p)
    p += ver < 1 ? 2 : 4
    const n = v.getUint8(p)
    p += 1
    const out: number[] = []
    for (let j = 0; j < n; j++) {
      if (flags & 1) {
        out.push(v.getUint16(p) & 0x7fff)
        p += 2
      } else {
        out.push(v.getUint8(p) & 0x7f)
        p += 1
      }
    }
    if (id === itemId) return out
  }
  return undefined
}

// ---------------------------------------------------------------- Embedded previews

// A JPEG stored inside an image file: the EXIF thumbnail of a JPEG, or a preview inside a
// TIFF-based RAW file. offset and length are in the file; width and height come from the
// embedded JPEG's own frame header. orientation (1-8) is the parent file's EXIF
// Orientation, which the embedded JPEG does not apply itself.
export type EmbeddedJpeg = { offset: number; length: number; width: number; height: number; orientation: number }

// Finds the embedded JPEG best suited to a small preview: the smallest one at least 320 px
// on the long side, else the largest. Reads only IFDs and JPEG headers. Never throws.
export async function findEmbeddedJpeg(blob: Blob): Promise<EmbeddedJpeg | null> {
  try {
    const file = blobSource(blob, 64 * 1024)
    const head = await file.read(0, 4)
    if (!head) return null
    let base = 0
    let src: ByteSource = file
    let isFile = true
    if (head.getUint16(0) === 0xffd8) {
      const app1 = await findExifSegment(file)
      if (!app1) return null
      base = app1.start
      src = subSource(file, app1.start, app1.size)
      isFile = false
    } else if (head.getUint16(0) !== 0x4949 && head.getUint16(0) !== 0x4d4d) {
      return null
    }
    const found = await tiffJpegs(src, isFile)
    if (!found) return null
    let best: EmbeddedJpeg | null = null
    for (const c of found.list.slice(0, 12)) {
      // Inside a JPEG's APP1 segment, the thumbnail must lie within the segment.
      if (c.off + c.len > src.size) continue
      const size = await jpegFrameSize(file, base + c.off, c.len)
      if (!size) continue
      const cand: EmbeddedJpeg = { offset: base + c.off, length: c.len, ...size, orientation: found.orientation }
      if (!best) best = cand
      else {
        const long = Math.max(cand.width, cand.height)
        const bestLong = Math.max(best.width, best.height)
        if (bestLong >= 320 ? long >= 320 && long < bestLong : long > bestLong) best = cand
      }
    }
    return best
  } catch {
    return null
  }
}

// The TIFF payload of a JPEG's APP1 "Exif\0\0" segment (offsets in the file).
async function findExifSegment(src: ByteSource): Promise<{ start: number; size: number } | null> {
  const limit = Math.min(src.size, 1024 * 1024)
  let pos = 2
  while (pos + 4 <= limit) {
    const m = await src.read(pos, 4)
    if (!m || m.getUint8(0) !== 0xff) return null
    const marker = m.getUint8(1)
    if (marker === 0xff) {
      pos++
      continue
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2
      continue
    }
    if (marker === 0xda || marker === 0xd9) return null
    const len = m.getUint16(2)
    if (len < 2) return null
    if (marker === 0xe1 && len >= 14) {
      const sig = await src.read(pos + 4, 6)
      if (sig && latin1(sig, 0, 4) === 'Exif' && sig.getUint16(4) === 0) return { start: pos + 10, size: len - 8 }
    }
    pos += 2 + len
  }
  return null
}

// Offsets of the JPEGs referenced from a TIFF structure, relative to its header, and the
// image's orientation. Looks at JPEGInterchangeFormat (0x0201/0x0202) in IFD0, IFD1 and the
// following IFDs, and for whole files also at SubIFDs (0x014a), single-strip JPEG
// compressed images (0x0103 = 6 or 7) and Panasonic's JpgFromRaw (0x002e).
async function tiffJpegs(
  src: ByteSource,
  isFile: boolean,
): Promise<{ list: { off: number; len: number }[]; orientation: number } | null> {
  const h = await src.read(0, 8)
  if (!h) return null
  const bo = h.getUint16(0)
  if (bo !== 0x4949 && bo !== 0x4d4d) return null
  const le = bo === 0x4949
  const t: Tiff = { src, le }
  const first = await readIfd(t, h.getUint32(4, le))
  if (!first) return null
  const o = await num(t, first.ifd.get(0x0112))
  const orientation = o !== undefined && o >= 1 && o <= 8 ? o : 1

  const ifds: Ifd[] = [first.ifd]
  let next = first.next
  const seen = new Set<number>([h.getUint32(4, le)])
  while (next && !seen.has(next) && ifds.length < 5) {
    seen.add(next)
    const r = await readIfd(t, next)
    if (!r) break
    ifds.push(r.ifd)
    next = r.next
  }
  if (isFile) {
    const sub = first.ifd.get(0x014a)
    if (sub && (sub.type === 4 || sub.type === 13)) {
      for (let i = 0; i < Math.min(sub.count, 8); i++) {
        const ptr = await num(t, { type: 4, count: 1, off: sub.off + i * 4 })
        const r = ptr && !seen.has(ptr) ? await readIfd(t, ptr) : null
        if (r) ifds.push(r.ifd)
      }
    }
  }

  const list: { off: number; len: number }[] = []
  const add = (off: number | undefined, len: number | undefined) => {
    if (off && len && len > 4 && !list.some((c) => c.off === off)) list.push({ off, len })
  }
  for (const ifd of ifds) {
    add(await num(t, ifd.get(0x0201)), await num(t, ifd.get(0x0202)))
    if (!isFile) continue
    const comp = await num(t, ifd.get(0x0103))
    const strips = ifd.get(0x0111)
    const counts = ifd.get(0x0117)
    if ((comp === 6 || comp === 7) && strips?.count === 1 && counts?.count === 1) {
      add(await num(t, strips), await num(t, counts))
    }
    const jfr = ifd.get(0x002e)
    if (jfr && jfr.type === 7) add(jfr.off, jfr.count)
  }
  return { list, orientation }
}

// Size of a JPEG that a browser can decode (baseline or progressive Huffman), from its
// frame header; null when src[start, start + len) isn't one.
async function jpegFrameSize(src: ByteSource, start: number, len: number): Promise<{ width: number; height: number } | null> {
  const end = Math.min(start + len, src.size)
  const soi = await src.read(start, 2)
  if (!soi || soi.getUint16(0) !== 0xffd8) return null
  let pos = start + 2
  for (let i = 0; i < 64 && pos + 4 <= end; i++) {
    const m = await src.read(pos, 4)
    if (!m || m.getUint8(0) !== 0xff) return null
    const marker = m.getUint8(1)
    if (marker === 0xff) {
      pos++
      continue
    }
    if (marker === 0xda || marker === 0xd9) return null
    const segLen = m.getUint16(2)
    if (segLen < 2) return null
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (marker !== 0xc0 && marker !== 0xc1 && marker !== 0xc2) return null // lossless, arithmetic...
      const sof = await src.read(pos + 4, 5)
      if (!sof) return null
      const height = sof.getUint16(1)
      const width = sof.getUint16(3)
      return width && height ? { width, height } : null
    }
    pos += 2 + segLen
  }
  return null
}

// A thumbnail (or small primary image) item inside a HEIC/HEIF file.
export type HeifThumb = {
  type: string // item type: 'hvc1' (HEVC) or 'jpeg'
  extents: { offset: number; length: number }[] // the item's bytes, in order, in the file
  config?: Uint8Array // payload of the hvcC property (the decoder description)
  width?: number // coded size from ispe
  height?: number
  orientation: number // irot / imir as an EXIF orientation (1-8)
}

const MAX_HEIF_ITEM = 32 * 1024 * 1024

// Finds the primary image's thumbnail (an item with an iref 'thmb' to the primary item).
// When there is none and the primary image is a single coded image (not a grid), returns
// that instead. Never throws.
export async function findHeifThumb(blob: Blob): Promise<HeifThumb | null> {
  try {
    const top = await topLevelBoxes(blob)
    const metaBox = top.find((b) => b.type === 'meta')
    if (!metaBox || metaBox.end - metaBox.start > 16 * 1024 * 1024) return null
    const v = await readView(blob, metaBox.start, metaBox.end)
    const meta = metaContent(v, { type: 'meta', start: 0, dataStart: metaBox.dataStart - metaBox.start, end: v.byteLength })
    const kids = childBoxes(v, meta.dataStart, meta.end)
    const box = (type: string) => kids.find((b) => b.type === type)

    const pitm = box('pitm')
    if (!pitm || pitm.dataStart + 6 > pitm.end) return null
    const primary = v.getUint8(pitm.dataStart) === 0 ? v.getUint16(pitm.dataStart + 4) : v.getUint32(pitm.dataStart + 4)

    // iinf: item types
    const types = new Map<number, string>()
    const iinf = box('iinf')
    if (iinf) {
      const ver = v.getUint8(iinf.dataStart)
      for (const infe of childBoxes(v, iinf.dataStart + 4 + (ver === 0 ? 2 : 4), iinf.end)) {
        if (infe.type !== 'infe') continue
        const d = infe.dataStart
        const iv = v.getUint8(d)
        if (iv < 2) continue
        const id = iv === 2 ? v.getUint16(d + 4) : v.getUint32(d + 4)
        const typeOff = d + 4 + (iv === 2 ? 2 : 4) + 2
        if (typeOff + 4 <= infe.end) types.set(id, latin1(v, typeOff, 4))
      }
    }

    // iref: thumbnails of the primary item
    const thumbs: number[] = []
    const iref = box('iref')
    if (iref) {
      const wide = v.getUint8(iref.dataStart) !== 0
      const n = wide ? 4 : 2
      const id = (p: number) => (wide ? v.getUint32(p) : v.getUint16(p))
      for (const ref of childBoxes(v, iref.dataStart + 4, iref.end)) {
        if (ref.type !== 'thmb' || ref.dataStart + n + 2 > ref.end) continue
        const from = id(ref.dataStart)
        const count = v.getUint16(ref.dataStart + n)
        for (let i = 0; i < count && ref.dataStart + n + 2 + (i + 1) * n <= ref.end; i++) {
          if (id(ref.dataStart + n + 2 + i * n) === primary) thumbs.push(from)
        }
      }
    }

    const iprp = box('iprp')
    const parts = iprp ? childBoxes(v, iprp.dataStart, iprp.end) : []
    const ipco = parts.find((b) => b.type === 'ipco')
    const ipma = parts.find((b) => b.type === 'ipma')
    const props = ipco ? childBoxes(v, ipco.dataStart, ipco.end) : []
    const propsOf = (item: number) => ((ipma && ipmaFind(v, ipma, item)) ?? []).map((i) => props[i - 1]).filter((p) => p)

    const iloc = box('iloc')
    if (!iloc) return null
    const usable = (id: number) => {
      const t = types.get(id)
      return t === 'hvc1' || t === 'jpeg'
    }
    const item = thumbs.find(usable) ?? (usable(primary) ? primary : undefined)
    if (item === undefined) return null
    const extents = ilocExtents(v, iloc, item)
    if (!extents || !extents.length) return null
    const total = extents.reduce((s, e) => s + e.length, 0)
    if (total <= 0 || total > MAX_HEIF_ITEM || extents.some((e) => e.offset + e.length > blob.size)) return null

    const out: HeifThumb = { type: types.get(item)!, extents, orientation: 1 }
    const own = propsOf(item)
    for (const p of own) {
      if (p.type === 'hvcC' && !out.config) out.config = bytesOf(v, p.dataStart, p.end - p.dataStart).slice()
      else if (p.type === 'ispe' && p.dataStart + 12 <= p.end && out.width === undefined) {
        out.width = v.getUint32(p.dataStart + 4)
        out.height = v.getUint32(p.dataStart + 8)
      }
    }
    // Rotation and mirroring: the item's own, else (for a thumbnail) the primary item's.
    const isTransform = (p: Box) => p.type === 'irot' || p.type === 'imir'
    const transforms = own.some(isTransform) ? own.filter(isTransform) : item !== primary ? propsOf(primary).filter(isTransform) : []
    out.orientation = heifOrientation(transforms.map((p) => ({ type: p.type, value: p.dataStart < p.end ? v.getUint8(p.dataStart) : 0 })))
    return out
  } catch {
    return null
  }
}

// All extents of an item in an iloc box (construction method 0 only, i.e. file offsets).
function ilocExtents(v: DataView, iloc: Box, itemId: number): { offset: number; length: number }[] | undefined {
  let p = iloc.dataStart
  const ver = v.getUint8(p)
  if (ver > 2) return undefined
  p += 4
  const a = v.getUint8(p)
  const b = v.getUint8(p + 1)
  p += 2
  const offSize = a >> 4
  const lenSize = a & 15
  const baseSize = b >> 4
  const idxSize = ver === 1 || ver === 2 ? b & 15 : 0
  const count = ver < 2 ? v.getUint16(p) : v.getUint32(p)
  p += ver < 2 ? 2 : 4
  for (let i = 0; i < count; i++) {
    if (p + 4 > iloc.end) return undefined
    const id = ver < 2 ? v.getUint16(p) : v.getUint32(p)
    p += ver < 2 ? 2 : 4
    let method = 0
    if (ver === 1 || ver === 2) {
      method = v.getUint16(p) & 15
      p += 2
    }
    p += 2 // data_reference_index
    const base = getUintN(v, p, baseSize)
    p += baseSize
    const n = v.getUint16(p)
    p += 2
    const extents: { offset: number; length: number }[] = []
    for (let j = 0; j < n; j++) {
      p += idxSize
      if (p + offSize + lenSize > iloc.end) return undefined
      const off = getUintN(v, p, offSize)
      p += offSize
      const len = getUintN(v, p, lenSize)
      p += lenSize
      extents.push({ offset: base + off, length: len })
    }
    if (id === itemId) return method === 0 ? extents : undefined
  }
  return undefined
}

// EXIF orientations as 2x2 matrices [a, b, c, d]: a source point (x, y) lands on
// (a x + c y, b x + d y), with y pointing down.
const ORIENT: number[][] = [
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [1, 0, 0, -1],
  [0, 1, 1, 0],
  [0, 1, -1, 0],
  [0, -1, -1, 0],
  [0, -1, 1, 0],
]

// Combines HEIF transform properties, applied in order, into one EXIF orientation.
// irot: angle * 90 degrees anti-clockwise. imir: axis 0 = vertical axis (left-right
// flip), 1 = horizontal axis (top-bottom flip).
export function heifOrientation(ops: { type: string; value: number }[]): number {
  let m = ORIENT[0]
  for (const op of ops) {
    let s: number[]
    if (op.type === 'irot') s = [ORIENT[0], ORIENT[7], ORIENT[2], ORIENT[5]][op.value & 3]
    else if (op.type === 'imir') s = op.value & 1 ? ORIENT[3] : ORIENT[1]
    else continue
    // s after m
    m = [s[0] * m[0] + s[2] * m[1], s[1] * m[0] + s[3] * m[1], s[0] * m[2] + s[2] * m[3], s[1] * m[2] + s[3] * m[3]]
  }
  const i = ORIENT.findIndex((o) => o.every((x, k) => x === m[k]))
  return i >= 0 ? i + 1 : 1
}

// The WebCodecs codec string for an HEVC decoder configuration record (hvcC payload),
// e.g. "hvc1.1.6.L93.B0".
export function hevcCodecString(hvcC: Uint8Array): string | null {
  if (hvcC.length < 23) return null
  const space = hvcC[1] >> 6
  const tier = (hvcC[1] >> 5) & 1
  const profile = hvcC[1] & 31
  // Compatibility flags, bit-reversed, in hex.
  let flags = ((hvcC[2] << 24) | (hvcC[3] << 16) | (hvcC[4] << 8) | hvcC[5]) >>> 0
  let rev = 0
  for (let i = 0; i < 32; i++) {
    rev = ((rev << 1) | (flags & 1)) >>> 0
    flags >>>= 1
  }
  const constraints = Array.from(hvcC.subarray(6, 12))
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop()
  const parts = [
    'hvc1',
    ['', 'A', 'B', 'C'][space] + profile,
    rev.toString(16).toUpperCase(),
    (tier ? 'H' : 'L') + hvcC[12],
    ...constraints.map((c) => c.toString(16).toUpperCase()),
  ]
  return parts.join('.')
}
