// Lists a ZIP archive's contents from its central directory (reading only the end of the
// file), and gives access to entries stored without compression or deflated.

import { getUint64, readView, utf8 } from './bytes'
import type { ZipEntry } from './types'

const EOCD_SIG = 0x06054b50
const LOCATOR_SIG = 0x07064b50
const EOCD64_SIG = 0x06064b50
const CDH_SIG = 0x02014b50
const LFH_SIG = 0x04034b50
const MAX_CD = 256 * 1024 * 1024

export async function listZip(blob: Blob): Promise<ZipEntry[]> {
  // End of central directory: 22 bytes plus a comment of up to 65535 bytes.
  const tailStart = Math.max(0, blob.size - 65557)
  const tail = await readView(blob, tailStart, blob.size)
  let eocd = -1
  for (let p = tail.byteLength - 22; p >= 0; p--) {
    if (tail.getUint32(p, true) === EOCD_SIG && p + 22 + tail.getUint16(p + 20, true) <= tail.byteLength) {
      eocd = p
      break
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP file (no end of central directory)')
  let count = tail.getUint16(eocd + 10, true)
  let cdSize = tail.getUint32(eocd + 12, true)
  let cdOffset = tail.getUint32(eocd + 16, true)

  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const locAt = tailStart + eocd - 20
    const loc = await readView(blob, locAt, locAt + 20)
    if (loc.byteLength === 20 && loc.getUint32(0, true) === LOCATOR_SIG) {
      const at = getUint64(loc, 8, true)
      const rec = await readView(blob, at, at + 56)
      if (rec.byteLength < 56 || rec.getUint32(0, true) !== EOCD64_SIG) throw new Error('Damaged ZIP64 directory')
      count = getUint64(rec, 32, true)
      cdSize = getUint64(rec, 40, true)
      cdOffset = getUint64(rec, 48, true)
    }
  }
  if (cdSize > MAX_CD) throw new Error('ZIP directory too large')
  if (count === 0 || cdSize === 0) return []
  if (cdOffset + cdSize > blob.size) throw new Error('Damaged ZIP (directory out of range)')
  const cd = await readView(blob, cdOffset, cdOffset + cdSize)

  const byPath = new Map<string, ZipEntry>()
  let p = 0
  while (p + 46 <= cd.byteLength && cd.getUint32(p, true) === CDH_SIG) {
    const host = cd.getUint8(p + 5) // high byte of "version made by"
    const flags = cd.getUint16(p + 8, true)
    const method = cd.getUint16(p + 10, true)
    const dosTime = cd.getUint16(p + 12, true)
    const dosDate = cd.getUint16(p + 14, true)
    let compressedSize = cd.getUint32(p + 20, true)
    let size = cd.getUint32(p + 24, true)
    const nameLen = cd.getUint16(p + 28, true)
    const extraLen = cd.getUint16(p + 30, true)
    const commentLen = cd.getUint16(p + 32, true)
    const extAttr = cd.getUint32(p + 38, true)
    let localHeaderOffset = cd.getUint32(p + 42, true)
    const nameStart = p + 46
    const extraStart = nameStart + nameLen
    const next = extraStart + extraLen + commentLen
    if (next > cd.byteLength) break
    const rawName = utf8(cd, nameStart, nameLen)

    let mtime: number | null = null
    let e = extraStart
    const extraEnd = extraStart + extraLen
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true)
      const len = cd.getUint16(e + 2, true)
      const d = e + 4
      if (d + len > extraEnd) break
      if (id === 0x0001) {
        let q = d
        if (size === 0xffffffff && q + 8 <= d + len) {
          size = getUint64(cd, q, true)
          q += 8
        }
        if (compressedSize === 0xffffffff && q + 8 <= d + len) {
          compressedSize = getUint64(cd, q, true)
          q += 8
        }
        if (localHeaderOffset === 0xffffffff && q + 8 <= d + len) {
          localHeaderOffset = getUint64(cd, q, true)
          q += 8
        }
      } else if (id === 0x5455 && len >= 5 && cd.getUint8(d) & 1) {
        mtime = cd.getUint32(d + 1, true) * 1000
      }
      e = d + len
    }
    if (mtime === null) mtime = dosDateTime(dosDate, dosTime)
    p = next

    // Directory flags: MS-DOS attribute 0x10 (DOS, NTFS, VFAT hosts) or the Unix mode.
    const dosDir = (host === 0 || host === 10 || host === 11 || host === 14) && (extAttr & 0x10) !== 0
    const unixDir = host === 3 && ((extAttr >>> 16) & 0xf000) === 0x4000
    const isDir = /[/\\]$/.test(rawName) || dosDir || unixDir
    const path = normalize(rawName)
    if (!path) continue
    byPath.set(path, {
      path,
      is_dir: isDir,
      size: isDir ? 0 : size,
      modified: mtime,
      method,
      encrypted: (flags & 1) !== 0,
      compressedSize,
      localHeaderOffset,
    })
  }
  return [...byPath.values()]
}

// Returns null for paths that should not be listed.
function normalize(name: string): string | null {
  const parts = name.replace(/\\/g, '/').split('/')
  const out: string[] = []
  for (const part of parts) {
    if (part === '' || part === '.') continue
    if (part === '..') return null
    out.push(part)
  }
  if (!out.length) return null
  if (out[0] === '__MACOSX') return null
  if (out[out.length - 1] === '.DS_Store') return null
  return out.join('/')
}

function dosDateTime(date: number, time: number): number | null {
  if (!date) return null
  const y = 1980 + (date >> 9)
  const mo = (date >> 5) & 15
  const d = date & 31
  const h = time >> 11
  const mi = (time >> 5) & 63
  const s = (time & 31) * 2
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59) return null
  const t = new Date(y, mo - 1, d, h, mi, s).getTime()
  return Number.isFinite(t) ? t : null
}

// The bytes of an entry stored without compression or encryption; null otherwise.
export async function zipEntryBlob(zip: Blob, entry: ZipEntry): Promise<Blob | null> {
  try {
    if (entry.is_dir || entry.method !== 0 || entry.encrypted || entry.size !== entry.compressedSize) return null
    const h = await readView(zip, entry.localHeaderOffset, entry.localHeaderOffset + 30)
    if (h.byteLength < 30 || h.getUint32(0, true) !== LFH_SIG) return null
    const start = entry.localHeaderOffset + 30 + h.getUint16(26, true) + h.getUint16(28, true)
    if (start + entry.size > zip.size) return null
    return zip.slice(start, start + entry.size)
  } catch {
    return null
  }
}

const MAX_ENTRY = 200 * 1024 * 1024

// The bytes of an entry stored (method 0) or deflated (method 8), inflated in the browser
// with DecompressionStream. Null for folders, encrypted entries, other methods, entries
// over maxSize uncompressed, or when the data doesn't match the directory.
export async function zipEntryData(zip: Blob, entry: ZipEntry, maxSize = MAX_ENTRY): Promise<Blob | null> {
  try {
    if (entry.is_dir || entry.encrypted || entry.size > maxSize) return null
    if (entry.method === 0) return await zipEntryBlob(zip, entry)
    if (entry.method !== 8 || typeof DecompressionStream === 'undefined') return null
    const h = await readView(zip, entry.localHeaderOffset, entry.localHeaderOffset + 30)
    if (h.byteLength < 30 || h.getUint32(0, true) !== LFH_SIG) return null
    const start = entry.localHeaderOffset + 30 + h.getUint16(26, true) + h.getUint16(28, true)
    if (start + entry.compressedSize > zip.size) return null
    const stream = zip.slice(start, start + entry.compressedSize).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    // Read with a cap, so a damaged or hostile entry can't fill the memory.
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > entry.size) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
    return total === entry.size ? new Blob(chunks as BlobPart[]) : null
  } catch {
    return null
  }
}
