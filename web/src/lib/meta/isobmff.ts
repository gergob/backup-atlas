// ISO base media file format (MP4, MOV, M4A, 3GP, HEIC): walking boxes, reading the
// movie header and the metadata atoms.

import { getUint64, latin1, readView, subView, utf16, utf8 } from './bytes'

export type Box = {
  type: string
  start: number // offset of the box header
  dataStart: number // offset of the box payload (after the header)
  end: number // offset just after the box
}

const MAX_BOXES = 10000

// Walks the top-level boxes of a file by reading only their headers.
export async function topLevelBoxes(blob: Blob): Promise<Box[]> {
  const boxes: Box[] = []
  let pos = 0
  while (pos + 8 <= blob.size && boxes.length < MAX_BOXES) {
    const h = await readView(blob, pos, pos + 16)
    if (h.byteLength < 8) break
    let size = h.getUint32(0)
    const type = latin1(h, 4, 4)
    let header = 8
    if (size === 1) {
      if (h.byteLength < 16) break
      size = getUint64(h, 8)
      header = 16
    } else if (size === 0) {
      size = blob.size - pos
    }
    if (size < header || !/^[\x20-\x7e\xa9]{4}$/.test(type)) break
    const end = Math.min(pos + size, blob.size)
    boxes.push({ type, start: pos, dataStart: pos + header, end })
    pos += size
  }
  return boxes
}

// Lists the child boxes inside view[start, end).
export function childBoxes(v: DataView, start: number, end: number): Box[] {
  const out: Box[] = []
  let pos = start
  const limit = Math.min(end, v.byteLength)
  while (pos + 8 <= limit && out.length < MAX_BOXES) {
    let size = v.getUint32(pos)
    const type = latin1(v, pos + 4, 4)
    let header = 8
    if (size === 1) {
      if (pos + 16 > limit) break
      size = getUint64(v, pos + 8)
      header = 16
    } else if (size === 0) {
      size = limit - pos
    }
    if (size < header) break
    out.push({ type, start: pos, dataStart: pos + header, end: Math.min(pos + size, limit) })
    pos += size
  }
  return out
}

export function findChild(v: DataView, parent: Box, type: string, skip = 0): Box | undefined {
  return childBoxes(v, parent.dataStart + skip, parent.end).find((b) => b.type === type)
}

// Follows a path of box types (each one the first child with that type).
export function findPath(v: DataView, parent: Box, path: string[]): Box | undefined {
  let cur: Box | undefined = parent
  for (const t of path) {
    if (!cur) return undefined
    cur = findChild(v, cur, t)
    if (cur && cur.type === 'meta') cur = metaContent(v, cur)
  }
  return cur
}

// A `meta` box is a full box (4 bytes version and flags) in MP4 and HEIF, but a plain box
// in QuickTime. Returns the box with dataStart moved past the version when needed.
export function metaContent(v: DataView, meta: Box): Box {
  const d = meta.dataStart
  // In a QuickTime meta, the payload starts straight with a child box such as "hdlr".
  if (d + 8 <= meta.end && /^[a-z©]{4}$/i.test(latin1(v, d + 4, 4)) && v.getUint32(d) >= 8) {
    return meta
  }
  return { ...meta, dataStart: d + 4 }
}

// Finds the `moov` box and reads it into memory. Null when absent or too big.
export async function readMoov(blob: Blob, maxBytes = 64 * 1024 * 1024): Promise<{ view: DataView; moov: Box } | null> {
  const boxes = await topLevelBoxes(blob)
  const moov = boxes.find((b) => b.type === 'moov')
  if (!moov || moov.end - moov.start > maxBytes) return null
  const view = await readView(blob, moov.start, moov.end)
  if (view.byteLength !== moov.end - moov.start) return null
  return { view, moov: { type: 'moov', start: 0, dataStart: moov.dataStart - moov.start, end: view.byteLength } }
}

const EPOCH_1904 = 2082844800 // seconds between 1904-01-01 and 1970-01-01
const MIN_TAKEN = Date.UTC(1990, 0, 1)

// Seconds since 1904 (QuickTime / MP4 time) to ms since 1970; undefined for 0 or pre-1990.
export function mp4Time(secs: number): number | undefined {
  if (!secs) return undefined
  const ms = (secs - EPOCH_1904) * 1000
  return ms >= MIN_TAKEN ? ms : undefined
}

export type MovieHeader = { duration?: number; created?: number }

export function readMvhd(v: DataView, moov: Box): MovieHeader {
  const mvhd = findChild(v, moov, 'mvhd')
  if (!mvhd) return {}
  const d = mvhd.dataStart
  const ver = v.getUint8(d)
  let created: number, timescale: number, duration: number
  if (ver === 1) {
    if (d + 32 > mvhd.end) return {}
    created = getUint64(v, d + 4)
    timescale = v.getUint32(d + 20)
    duration = getUint64(v, d + 24)
    if (v.getUint32(d + 24) === 0xffffffff && v.getUint32(d + 28) === 0xffffffff) duration = 0
  } else {
    if (d + 20 > mvhd.end) return {}
    created = v.getUint32(d + 4)
    timescale = v.getUint32(d + 12)
    duration = v.getUint32(d + 16)
    if (duration === 0xffffffff) duration = 0
  }
  const out: MovieHeader = {}
  if (timescale > 0 && duration > 0) out.duration = duration / timescale
  const t = mp4Time(created)
  if (t !== undefined) out.created = t
  return out
}

// Handler type of a track ("vide", "soun", ...).
export function trackHandler(v: DataView, trak: Box): string | undefined {
  const hdlr = findPath(v, trak, ['mdia', 'hdlr'])
  if (!hdlr || hdlr.dataStart + 12 > hdlr.end) return undefined
  return latin1(v, hdlr.dataStart + 8, 4)
}

// Display width and height of a track from its tkhd box, swapped for 90/270 degree turns.
export function trackSize(v: DataView, trak: Box): { width: number; height: number } | undefined {
  const tkhd = findChild(v, trak, 'tkhd')
  if (!tkhd) return undefined
  const d = tkhd.dataStart
  const ver = v.getUint8(d)
  const matrix = d + (ver === 1 ? 52 : 40)
  const wOff = d + (ver === 1 ? 88 : 76)
  if (wOff + 8 > tkhd.end) return undefined
  let width = Math.round(v.getUint32(wOff) / 65536)
  let height = Math.round(v.getUint32(wOff + 4) / 65536)
  if (!(width > 0 && height > 0)) return undefined
  const a = v.getInt32(matrix)
  const b = v.getInt32(matrix + 4)
  const c = v.getInt32(matrix + 12)
  const dd = v.getInt32(matrix + 16)
  if (a === 0 && dd === 0 && b !== 0 && c !== 0) [width, height] = [height, width]
  return { width, height }
}

// The value of a `data` atom inside an ilst item: [type indicator, payload].
function dataAtom(v: DataView, item: Box): { kind: number; value: DataView } | undefined {
  const data = childBoxes(v, item.dataStart, item.end).find((b) => b.type === 'data')
  if (!data || data.dataStart + 8 > data.end) return undefined
  return {
    kind: v.getUint32(data.dataStart) & 0xffffff,
    value: subView(v, data.dataStart + 8, data.end - data.dataStart - 8),
  }
}

export type IlstTags = Record<string, string | number>

// Reads iTunes-style tags (moov/udta/meta/ilst) and QuickTime keyed metadata
// (moov/meta with keys + ilst). Text values come back as strings; trkn as a number.
export function readIlstTags(v: DataView, moov: Box): IlstTags {
  const tags: IlstTags = {}
  const metas: Box[] = []
  const m1 = findChild(v, moov, 'meta')
  if (m1) metas.push(metaContent(v, m1))
  const udta = findChild(v, moov, 'udta')
  const m2 = udta ? findChild(v, udta, 'meta') : undefined
  if (m2) metas.push(metaContent(v, m2))
  for (const meta of metas) {
    const children = childBoxes(v, meta.dataStart, meta.end)
    const ilst = children.find((b) => b.type === 'ilst')
    if (!ilst) continue
    const keysBox = children.find((b) => b.type === 'keys')
    const keys: string[] = []
    if (keysBox) {
      let p = keysBox.dataStart + 4
      const count = p + 4 <= keysBox.end ? v.getUint32(p) : 0
      p += 4
      for (let i = 0; i < count && p + 8 <= keysBox.end; i++) {
        const size = v.getUint32(p)
        if (size < 8) break
        keys.push(utf8(v, p + 8, Math.min(size, keysBox.end - p) - 8))
        p += size
      }
    }
    for (const item of childBoxes(v, ilst.dataStart, ilst.end)) {
      let name = item.type
      if (keysBox) {
        const idx = v.getUint32(item.start + 4)
        if (idx >= 1 && idx <= keys.length) name = keys[idx - 1]
      }
      const atom = dataAtom(v, item)
      if (!atom) continue
      if (name === 'trkn' || name === 'disk') {
        if (atom.value.byteLength >= 4) tags[name] = atom.value.getUint16(2)
      } else if (atom.kind === 1 || atom.kind === 4 || atom.kind === 0) {
        if (!(name in tags)) tags[name] = utf8(atom.value)
      } else if (atom.kind === 2 || atom.kind === 5) {
        if (!(name in tags)) tags[name] = utf16(atom.value, 0, atom.value.byteLength)
      }
    }
  }
  // QuickTime user data strings (udta/©mak etc.): 2-byte length, 2-byte language, text.
  if (udta) {
    for (const b of childBoxes(v, udta.dataStart, udta.end)) {
      if (b.type.charCodeAt(0) !== 0xa9 || b.type in tags) continue
      if (b.dataStart + 8 <= b.end && latin1(v, b.dataStart + 4, 4) === 'data') {
        const atom = dataAtom(v, b)
        if (atom) tags[b.type] = utf8(atom.value)
      } else if (b.dataStart + 4 <= b.end) {
        const len = v.getUint16(b.dataStart)
        tags[b.type] = utf8(v, b.dataStart + 4, Math.min(len, b.end - b.dataStart - 4))
      }
    }
  }
  return tags
}
