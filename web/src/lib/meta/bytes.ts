// Small helpers shared by the metadata parsers: reading slices of a Blob, decoding text and
// tidying up the result. Files often live on slow optical discs, so parsers read only the
// bytes they need.

import type { FileMeta } from './types'

const EMPTY: DataView = new DataView(new ArrayBuffer(0))

// Reads blob[start, end) (clamped to the blob) into a DataView.
export async function readView(blob: Blob, start: number, end: number): Promise<DataView> {
  const s = Math.max(0, Math.floor(start))
  const e = Math.min(blob.size, Math.floor(end))
  if (!(e > s)) return EMPTY
  return new DataView(await blob.slice(s, e).arrayBuffer())
}

// Random access to bytes, with offsets relative to the source's start. read() returns a
// view of exactly len bytes, or null when the range is out of bounds.
export type ByteSource = {
  size: number
  read(off: number, len: number): Promise<DataView | null>
}

// A source over a Blob that keeps the last chunk it read, so many small reads close
// together cost one slice.
export function blobSource(blob: Blob, chunk = 256 * 1024): ByteSource {
  let cacheStart = 0
  let cache: DataView = EMPTY
  return {
    size: blob.size,
    async read(off, len) {
      if (!(off >= 0) || !(len >= 0) || off + len > blob.size) return null
      if (off < cacheStart || off + len > cacheStart + cache.byteLength) {
        cacheStart = off
        cache = await readView(blob, off, off + Math.max(len, chunk))
        if (cache.byteLength < len) return null
      }
      return new DataView(cache.buffer, cache.byteOffset + off - cacheStart, len)
    },
  }
}

// A source over bytes already in memory.
export function viewSource(view: DataView): ByteSource {
  return {
    size: view.byteLength,
    async read(off, len) {
      if (!(off >= 0) || !(len >= 0) || off + len > view.byteLength) return null
      return new DataView(view.buffer, view.byteOffset + off, len)
    },
  }
}

// A window [base, base + size) of another source.
export function subSource(src: ByteSource, base: number, size = src.size - base): ByteSource {
  const limit = Math.max(0, Math.min(size, src.size - base))
  return {
    size: limit,
    read(off, len) {
      if (!(off >= 0) || !(len >= 0) || off + len > limit) return Promise.resolve(null)
      return src.read(base + off, len)
    },
  }
}

// A sub-view, clamped to the parent view.
export function subView(v: DataView, off: number, len: number): DataView {
  const s = Math.max(0, Math.min(off, v.byteLength))
  const e = Math.max(s, Math.min(off + len, v.byteLength))
  return new DataView(v.buffer, v.byteOffset + s, e - s)
}

export function bytesOf(v: DataView, off = 0, len = v.byteLength - off): Uint8Array {
  const s = Math.max(0, Math.min(off, v.byteLength))
  const e = Math.max(s, Math.min(off + len, v.byteLength))
  return new Uint8Array(v.buffer, v.byteOffset + s, e - s)
}

// Each byte as one character (ASCII / Latin-1). Used for signatures and box types.
export function latin1(v: DataView, off: number, len: number): string {
  const b = bytesOf(v, off, len)
  let s = ''
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
  return s
}

const utf8Decoder = new TextDecoder('utf-8')

export function utf8(v: DataView, off = 0, len = v.byteLength - off): string {
  return utf8Decoder.decode(bytesOf(v, off, len))
}

export function utf8Bytes(b: Uint8Array): string {
  return utf8Decoder.decode(b)
}

// UTF-16 with an optional BOM; without one, uses the given byte order.
export function utf16(v: DataView, off: number, len: number, littleEndian = false): string {
  let b = bytesOf(v, off, len)
  let le = littleEndian
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) {
    le = true
    b = b.subarray(2)
  } else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    le = false
    b = b.subarray(2)
  }
  let s = ''
  for (let i = 0; i + 1 < b.length; i += 2) {
    s += String.fromCharCode(le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1])
  }
  return s
}

// A 64-bit unsigned integer as a Number (exact below 2^53).
export function getUint64(v: DataView, off: number, littleEndian = false): number {
  const a = v.getUint32(off, littleEndian)
  const b = v.getUint32(off + 4, littleEndian)
  return littleEndian ? b * 0x100000000 + a : a * 0x100000000 + b
}

// Reads an unsigned big-endian integer of 0, 1, 2, 4 or 8 bytes.
export function getUintN(v: DataView, off: number, size: number): number {
  switch (size) {
    case 0:
      return 0
    case 1:
      return v.getUint8(off)
    case 2:
      return v.getUint16(off)
    case 4:
      return v.getUint32(off)
    case 8:
      return getUint64(v, off)
    default:
      throw new Error('bad integer size')
  }
}

// Trims a string and strips NULs; returns undefined when nothing is left.
export function cleanText(s: string | null | undefined): string | undefined {
  if (typeof s !== 'string') return undefined
  const t = s.split('\0').join('').trim()
  return t ? t : undefined
}

// Drops undefined, NaN, non-positive-where-meaningless and empty values; null when empty.
export function finishMeta(m: FileMeta): FileMeta | null {
  const out: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === 'number') {
      if (Number.isFinite(v) && v > 0) out[k] = v
    } else if (typeof v === 'string') {
      const t = cleanText(v)
      if (t) out[k] = t
    }
  }
  return Object.keys(out).length ? (out as FileMeta) : null
}

export function positive(n: number | undefined | null): number | undefined {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

// Rounds to a few decimals, keeping tiny values (like exposure times) as they are.
export function round(n: number | undefined, digits = 3): number | undefined {
  if (n === undefined || !Number.isFinite(n)) return undefined
  const f = 10 ** digits
  return Math.round(n * f) / f
}

// Parses "YYYY-MM-DDTHH:MM:SS[.sss][Z|+HH:MM|+HHMM]" (ISO 8601-ish). Without an offset the
// time is taken as local time.
export function parseIsoDate(s: string | undefined): number | undefined {
  if (!s) return undefined
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(
    s.trim(),
  )
  if (!m) return undefined
  return dateFromParts(+m[1], +m[2], +m[3], +m[4], +m[5], m[6] ? +m[6] : 0, m[7])
}

// Builds a timestamp from calendar parts. offset: "Z", "+02:00", "+0200", "+02" or
// undefined for local time. Returns undefined for invalid dates.
export function dateFromParts(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  offset?: string,
): number | undefined {
  if (!(y >= 1800 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return undefined
  if (!(h >= 0 && h <= 24 && mi >= 0 && mi <= 59 && s >= 0 && s <= 60)) return undefined
  let t: number
  const off = offset ? /^(?:(Z)|([+-])(\d{2}):?(\d{2})?)$/i.exec(offset.trim()) : null
  if (off) {
    t = Date.UTC(y, mo - 1, d, h, mi, s)
    if (!off[1]) {
      const mins = +off[3] * 60 + (off[4] ? +off[4] : 0)
      t -= (off[2] === '-' ? -1 : 1) * mins * 60000
    }
  } else {
    const date = new Date(y, mo - 1, d, h, mi, s)
    date.setFullYear(y) // years below 100 would otherwise map to 19xx
    t = date.getTime()
  }
  return Number.isFinite(t) ? t : undefined
}

export type DomMediaInfo = { duration?: number; width?: number; height?: number }

// Asks the browser for a media file's duration (and video size) through a media element.
// Returns null outside a browser, on error, or after the timeout.
export function domMediaMeta(blob: Blob, kind: 'video' | 'audio', timeoutMs = 8000): Promise<DomMediaInfo | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    let el: HTMLMediaElement
    let url = ''
    try {
      el = document.createElement(kind)
      url = URL.createObjectURL(blob)
    } catch {
      resolve(null)
      return
    }
    let done = false
    const finish = (info: DomMediaInfo | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      el.onloadedmetadata = null
      el.onerror = null
      try {
        el.removeAttribute('src')
        el.load()
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url)
      resolve(info)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    el.preload = 'metadata'
    el.muted = true
    el.onloadedmetadata = () => {
      const info: DomMediaInfo = {}
      if (Number.isFinite(el.duration) && el.duration > 0) info.duration = el.duration
      if (el instanceof HTMLVideoElement && el.videoWidth > 0 && el.videoHeight > 0) {
        info.width = el.videoWidth
        info.height = el.videoHeight
      }
      finish(info)
    }
    el.onerror = () => finish(null)
    el.src = url
  })
}
