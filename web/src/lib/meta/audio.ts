// Audio metadata: tags (title, artist, album, track) and duration for MP3, FLAC, M4A,
// Ogg Vorbis / Opus and WAV. Raw AAC and anything unparsed fall back to the browser for the
// duration.

import {
  blobSource,
  bytesOf,
  cleanText,
  domMediaMeta,
  finishMeta,
  latin1,
  readView,
  utf16,
  utf8,
  utf8Bytes,
  type ByteSource,
} from './bytes'
import { childBoxes, findChild, metaContent, readIlstTags, readMoov, readMvhd, topLevelBoxes, type Box } from './isobmff'
import type { FileMeta } from './types'

export async function readAudioMeta(blob: Blob, ext: string): Promise<FileMeta | null> {
  let meta: FileMeta = {}
  try {
    const e = ext.toLowerCase().replace(/^\./, '')
    const head = await readView(blob, 0, 12)
    const sig = latin1(head, 0, 4)
    if (sig === 'fLaC' || (e === 'flac' && sig.startsWith('ID3'))) meta = (await readFlac(blob)) ?? {}
    else if (sig === 'OggS') meta = (await readOgg(blob)) ?? {}
    else if (sig === 'RIFF' && latin1(head, 8, 4) === 'WAVE') meta = (await readWav(blob)) ?? {}
    else if (latin1(head, 4, 4) === 'ftyp') meta = (await readM4a(blob)) ?? {}
    else if (sig.startsWith('ID3') || e === 'mp3') meta = (await readMp3(blob)) ?? {}
  } catch {
    meta = {}
  }
  try {
    if (meta.duration === undefined) {
      const dom = await domMediaMeta(blob, 'audio')
      if (dom?.duration) meta.duration = dom.duration
    }
  } catch {
    // ignore
  }
  return finishMeta(meta)
}

// "3/12" -> 3
function trackNumber(s: string | undefined): number | undefined {
  if (!s) return undefined
  const m = /^\s*(\d+)/.exec(s)
  return m ? parseInt(m[1], 10) : undefined
}

// ---------------------------------------------------------------- MP3 / ID3v2

function synchsafe(v: DataView, off: number): number {
  return ((v.getUint8(off) & 0x7f) << 21) | ((v.getUint8(off + 1) & 0x7f) << 14) | ((v.getUint8(off + 2) & 0x7f) << 7) | (v.getUint8(off + 3) & 0x7f)
}

function removeUnsync(b: Uint8Array): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < b.length; i++) {
    out.push(b[i])
    if (b[i] === 0xff && b[i + 1] === 0x00) i++
  }
  return new Uint8Array(out)
}

// An ID3v2 text frame payload: encoding byte, then text (first value only).
function id3Text(b: Uint8Array): string | undefined {
  if (b.length < 2) return undefined
  const enc = b[0]
  const v = new DataView(b.buffer, b.byteOffset + 1, b.length - 1)
  let s: string
  if (enc === 0) s = latin1(v, 0, v.byteLength)
  else if (enc === 1) s = utf16(v, 0, v.byteLength, true)
  else if (enc === 2) s = utf16(v, 0, v.byteLength, false)
  else if (enc === 3) s = utf8(v)
  else return undefined
  const nul = s.indexOf('\0')
  return cleanText(nul >= 0 ? s.slice(0, nul) : s)
}

const ID3_FRAMES: Record<string, 'title' | 'artist' | 'album' | 'track'> = {
  TIT2: 'title',
  TPE1: 'artist',
  TALB: 'album',
  TRCK: 'track',
  TT2: 'title',
  TP1: 'artist',
  TAL: 'album',
  TRK: 'track',
}

type Id3 = { tags: FileMeta; end: number }

async function readId3(src: ByteSource): Promise<Id3 | null> {
  const h = await src.read(0, 10)
  if (!h || latin1(h, 0, 3) !== 'ID3') return null
  const ver = h.getUint8(3)
  const flags = h.getUint8(5)
  const size = synchsafe(h, 6)
  const end = 10 + size + (ver >= 4 && flags & 0x10 ? 10 : 0)
  const tags: FileMeta = {}
  if (ver < 2 || ver > 4) return { tags, end }
  const unsyncAll = (flags & 0x80) !== 0 && ver < 4
  let pos = 10
  if (flags & 0x40 && ver >= 3) {
    const x = await src.read(10, 4)
    if (!x) return { tags, end }
    pos += ver === 4 ? synchsafe(x, 0) : x.getUint32(0) + 4
  }
  const hsize = ver === 2 ? 6 : 10
  const tagEnd = Math.min(10 + size, src.size)
  while (pos + hsize <= tagEnd) {
    const fh = await src.read(pos, hsize)
    if (!fh || fh.getUint8(0) === 0) break
    const id = latin1(fh, 0, ver === 2 ? 3 : 4)
    if (!/^[A-Z0-9]+$/.test(id)) break
    let fsize: number
    let fflags = 0
    if (ver === 2) fsize = (fh.getUint8(3) << 16) | (fh.getUint8(4) << 8) | fh.getUint8(5)
    else {
      fsize = ver === 4 ? synchsafe(fh, 4) : fh.getUint32(4)
      fflags = fh.getUint16(8)
    }
    const dataStart = pos + hsize
    if (fsize <= 0 || dataStart + fsize > tagEnd) break
    const field = ID3_FRAMES[id]
    // v2.3 compression/encryption: 0x0080 / 0x0040; v2.4: 0x0008 / 0x0004
    const packed = ver === 3 ? fflags & 0x00c0 : ver === 4 ? fflags & 0x000c : 0
    if (field && !packed && fsize <= 64 * 1024 && tags[field] === undefined) {
      const d = await src.read(dataStart, fsize)
      if (d) {
        let b = bytesOf(d)
        if (ver === 4 && fflags & 0x0001) b = b.subarray(4) // data length indicator
        if (unsyncAll || (ver === 4 && fflags & 0x0002)) b = removeUnsync(b)
        const text = id3Text(b)
        if (field === 'track') tags.track = trackNumber(text)
        else if (text) tags[field] = text
      }
    }
    pos = dataStart + fsize
  }
  return { tags, end }
}

const MPEG_RATES = [44100, 48000, 32000]
const BITRATES_V1: number[][] = [
  [], // layer index 0 unused
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // layer III
  [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], // layer II
  [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], // layer I
]
const BITRATES_V2: number[][] = [
  [],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
]

type FrameHeader = { version: number; layer: number; rate: number; bitrate: number; samples: number; mono: boolean }

function frameHeader(v: DataView, p: number): FrameHeader | null {
  if (p + 4 > v.byteLength) return null
  const b1 = v.getUint8(p + 1)
  const b2 = v.getUint8(p + 2)
  const b3 = v.getUint8(p + 3)
  if (v.getUint8(p) !== 0xff || (b1 & 0xe0) !== 0xe0) return null
  const version = (b1 >> 3) & 3 // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (b1 >> 1) & 3 // 1 = III, 2 = II, 3 = I
  const brIdx = b2 >> 4
  const srIdx = (b2 >> 2) & 3
  if (version === 1 || layer === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) return null
  const rate = MPEG_RATES[srIdx] / (version === 3 ? 1 : version === 2 ? 2 : 4)
  const bitrate = (version === 3 ? BITRATES_V1 : BITRATES_V2)[layer][brIdx] * 1000
  const samples = layer === 3 ? 384 : layer === 2 ? 1152 : version === 3 ? 1152 : 576
  return { version, layer, rate, bitrate, samples, mono: b3 >> 6 === 3 }
}

async function readMp3(blob: Blob): Promise<FileMeta | null> {
  const src = blobSource(blob)
  const id3 = await readId3(src)
  const out: FileMeta = { ...(id3?.tags ?? {}) }
  let start = id3?.end ?? 0
  // Some files carry more than one ID3 tag, or padding: look for the first frame.
  const v = await readView(blob, start, start + 64 * 1024)
  let p = 0
  let fh: FrameHeader | null = null
  for (; p + 4 <= v.byteLength; p++) {
    if (v.getUint8(p) !== 0xff) continue
    fh = frameHeader(v, p)
    if (fh) break
  }
  if (!fh) return out
  start += p
  // Xing / Info (VBR or LAME CBR) or VBRI header in the first frame gives the frame count.
  const side = fh.layer === 1 ? (fh.version === 3 ? (fh.mono ? 17 : 32) : fh.mono ? 9 : 17) : 0
  const x = p + 4 + side
  let frames: number | undefined
  if (x + 12 <= v.byteLength) {
    const tag = latin1(v, x, 4)
    if ((tag === 'Xing' || tag === 'Info') && v.getUint32(x + 4) & 1) frames = v.getUint32(x + 8)
  }
  const vb = p + 4 + 32
  if (frames === undefined && vb + 18 <= v.byteLength && latin1(v, vb, 4) === 'VBRI') frames = v.getUint32(vb + 14)
  if (frames) {
    out.duration = (frames * fh.samples) / fh.rate
  } else if (fh.bitrate > 0) {
    // No VBR header: assume constant bitrate (what browsers do as well).
    let audioEnd = blob.size
    const tail = await readView(blob, blob.size - 128, blob.size)
    if (tail.byteLength === 128 && latin1(tail, 0, 3) === 'TAG') audioEnd -= 128
    if (audioEnd > start) out.duration = ((audioEnd - start) * 8) / fh.bitrate
  }
  return out
}

// ---------------------------------------------------------------- Vorbis comments

// Reads a Vorbis comment block (FLAC, Ogg Vorbis, Opus). Tolerates truncation.
function vorbisComments(b: Uint8Array, out: FileMeta): void {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let p = 0
  if (p + 4 > v.byteLength) return
  p += 4 + v.getUint32(p, true)
  if (p + 4 > v.byteLength) return
  const count = v.getUint32(p, true)
  p += 4
  for (let i = 0; i < count && p + 4 <= v.byteLength; i++) {
    const len = v.getUint32(p, true)
    p += 4
    if (p + len > v.byteLength) break
    const s = utf8Bytes(b.subarray(p, p + Math.min(len, 4096)))
    p += len
    const eq = s.indexOf('=')
    if (eq <= 0) continue
    const key = s.slice(0, eq).toUpperCase()
    const val = cleanText(s.slice(eq + 1))
    if (!val) continue
    if (key === 'TITLE') out.title ??= val
    else if (key === 'ARTIST') out.artist ??= val
    else if (key === 'ALBUM') out.album ??= val
    else if (key === 'TRACKNUMBER') out.track ??= trackNumber(val)
  }
}

// ---------------------------------------------------------------- FLAC

async function readFlac(blob: Blob): Promise<FileMeta | null> {
  const src = blobSource(blob, 64 * 1024)
  let pos = 0
  const id3 = await readId3(src)
  if (id3) pos = id3.end
  const sig = await src.read(pos, 4)
  if (!sig || latin1(sig, 0, 4) !== 'fLaC') return null
  pos += 4
  const out: FileMeta = {}
  for (let n = 0; n < 256; n++) {
    const h = await src.read(pos, 4)
    if (!h) break
    const last = (h.getUint8(0) & 0x80) !== 0
    const type = h.getUint8(0) & 0x7f
    const len = (h.getUint8(1) << 16) | (h.getUint8(2) << 8) | h.getUint8(3)
    const data = pos + 4
    if (type === 0 && len >= 18) {
      const s = await src.read(data, 18)
      if (s) {
        const rate = (s.getUint8(10) << 12) | (s.getUint8(11) << 4) | (s.getUint8(12) >> 4)
        const total = (s.getUint8(13) & 0x0f) * 0x100000000 + s.getUint32(14)
        if (rate > 0 && total > 0) out.duration = total / rate
      }
    } else if (type === 4 && len > 8) {
      const c = await readView(blob, data, data + Math.min(len, 1024 * 1024))
      vorbisComments(bytesOf(c), out)
    } else if (type === 127) {
      break
    }
    pos = data + len
    if (last) break
  }
  return out
}

// ---------------------------------------------------------------- Ogg

type OggPage = { granule: number; serial: number; headerLen: number; segments: number[]; bodyLen: number }

function oggPage(v: DataView, p: number): OggPage | null {
  if (p + 27 > v.byteLength || latin1(v, p, 4) !== 'OggS') return null
  const n = v.getUint8(p + 26)
  if (p + 27 + n > v.byteLength) return null
  const segments: number[] = []
  let bodyLen = 0
  for (let i = 0; i < n; i++) {
    const s = v.getUint8(p + 27 + i)
    segments.push(s)
    bodyLen += s
  }
  const lo = v.getUint32(p + 6, true)
  const hi = v.getUint32(p + 10, true)
  const granule = hi === 0xffffffff && lo === 0xffffffff ? -1 : hi * 0x100000000 + lo
  return { granule, serial: v.getUint32(p + 14, true), headerLen: 27 + n, segments, bodyLen }
}

// The first two packets of the first logical stream (identification and comments).
async function oggPackets(blob: Blob): Promise<{ packets: Uint8Array[]; serial: number | undefined }> {
  const src = blobSource(blob, 64 * 1024)
  const MAX_PACKET = 1024 * 1024
  const packets: Uint8Array[] = []
  let curChunks: Uint8Array[] = []
  let curLen = 0
  let serial: number | undefined
  let pos = 0
  for (let pages = 0; pages < 64 && packets.length < 2; pages++) {
    const head = await src.read(pos, 27)
    if (!head || latin1(head, 0, 4) !== 'OggS') break
    const n = head.getUint8(26)
    const hv = await src.read(pos, 27 + n)
    if (!hv) break
    const page = oggPage(hv, 0)
    if (!page) break
    const body = pos + page.headerLen
    if (serial === undefined) serial = page.serial
    if (page.serial === serial) {
      let off = body
      let segStart = off
      for (const s of page.segments) {
        off += s
        if (s < 255) {
          const len = off - segStart
          if (curLen + len <= MAX_PACKET) {
            const d = await src.read(segStart, len)
            if (d) curChunks.push(bytesOf(d).slice())
            curLen += len
          }
          packets.push(concat(curChunks))
          curChunks = []
          curLen = 0
          segStart = off
          if (packets.length >= 2) break
        }
      }
      if (packets.length < 2 && off > segStart) {
        const len = off - segStart
        if (curLen + len <= MAX_PACKET) {
          const d = await src.read(segStart, len)
          if (d) curChunks.push(bytesOf(d).slice())
        }
        curLen += len
      }
    }
    pos = body + page.bodyLen
  }
  return { packets, serial }
}

async function readOgg(blob: Blob): Promise<FileMeta | null> {
  const { packets, serial } = await oggPackets(blob)
  if (packets.length === 0) return null
  const out: FileMeta = {}
  const id = new DataView(packets[0].buffer, packets[0].byteOffset, packets[0].byteLength)
  let rate = 0
  let preSkip = 0
  let isOpus = false
  if (id.byteLength >= 16 && id.getUint8(0) === 1 && latin1(id, 1, 6) === 'vorbis') {
    rate = id.getUint32(12, true)
  } else if (id.byteLength >= 19 && latin1(id, 0, 8) === 'OpusHead') {
    isOpus = true
    rate = 48000
    preSkip = id.getUint16(10, true)
  } else {
    return null
  }
  const c = packets[1]
  if (c) {
    if (!isOpus && c.length > 7 && c[0] === 3 && latin1(new DataView(c.buffer, c.byteOffset, 7), 1, 6) === 'vorbis') {
      vorbisComments(c.subarray(7), out)
    } else if (isOpus && c.length > 8 && latin1(new DataView(c.buffer, c.byteOffset, 8), 0, 8) === 'OpusTags') {
      vorbisComments(c.subarray(8), out)
    }
  }
  // Duration: granule position of the last page of this stream.
  const tailStart = Math.max(0, blob.size - 64 * 1024)
  const tail = await readView(blob, tailStart, blob.size)
  for (let p = tail.byteLength - 27; p >= 0; p--) {
    if (tail.getUint8(p) !== 0x4f || latin1(tail, p, 4) !== 'OggS') continue
    const page = oggPage(tail, p)
    if (!page || page.serial !== serial || page.granule < 0) continue
    const samples = page.granule - preSkip
    if (rate > 0 && samples > 0) out.duration = samples / rate
    break
  }
  return out
}

function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]
  let n = 0
  for (const c of chunks) n += c.length
  const out = new Uint8Array(n)
  let p = 0
  for (const c of chunks) {
    out.set(c, p)
    p += c.length
  }
  return out
}

// ---------------------------------------------------------------- WAV

async function readWav(blob: Blob): Promise<FileMeta | null> {
  const src = blobSource(blob, 64 * 1024)
  let pos = 12
  let byteRate = 0
  for (let n = 0; n < 64 && pos + 8 <= blob.size; n++) {
    const h = await src.read(pos, 8)
    if (!h) break
    const id = latin1(h, 0, 4)
    const size = h.getUint32(4, true)
    if (id === 'fmt ' && size >= 12) {
      const f = await src.read(pos + 8, 12)
      if (f) byteRate = f.getUint32(8, true)
    } else if (id === 'data') {
      const avail = blob.size - pos - 8
      const len = size === 0xffffffff || size > avail ? avail : size
      return byteRate > 0 && len > 0 ? { duration: len / byteRate } : {}
    }
    pos += 8 + size + (size & 1)
  }
  return {}
}

// ---------------------------------------------------------------- M4A

async function readM4a(blob: Blob): Promise<FileMeta | null> {
  const r = await readMoov(blob)
  if (!r) return null
  const out: FileMeta = {}
  out.duration = readMvhd(r.view, r.moov).duration
  const tags = readIlstTags(r.view, r.moov)
  const text = (k: string) => (typeof tags[k] === 'string' ? cleanText(tags[k] as string) : undefined)
  out.title = text('©nam')
  out.artist = text('©ART') ?? text('aART')
  out.album = text('©alb')
  if (typeof tags.trkn === 'number') out.track = tags.trkn
  return out
}

// ---------------------------------------------------------------- Cover art

// The album picture embedded in an audio file: ID3v2 APIC (MP3, and FLAC with an ID3 tag),
// FLAC PICTURE block, MP4 covr atom, Ogg METADATA_BLOCK_PICTURE. Reads only the tag area.
// Null when there is none or it isn't a JPEG, PNG, GIF or WebP.
export async function findCoverArt(blob: Blob): Promise<Blob | null> {
  try {
    const head = await readView(blob, 0, 12)
    const sig = latin1(head, 0, 4)
    let found: Blob | null = null
    if (sig.startsWith('ID3')) found = await id3Picture(blob)
    if (!found && (sig === 'fLaC' || sig.startsWith('ID3'))) found = await flacPicture(blob)
    if (!found && sig === 'OggS') found = await oggPicture(blob)
    if (!found && latin1(head, 4, 4) === 'ftyp') found = await mp4Cover(blob)
    return found && (await isPicture(found)) ? found : null
  } catch {
    return null
  }
}

const MAX_PICTURE = 16 * 1024 * 1024

async function isPicture(b: Blob) {
  if (b.size < 16 || b.size > MAX_PICTURE) return false
  const v = await readView(b, 0, 12)
  const s = latin1(v, 0, 4)
  return v.getUint16(0) === 0xffd8 || s === '\x89PNG' || s.startsWith('GIF8') || (s === 'RIFF' && latin1(v, 8, 4) === 'WEBP')
}

// Front cover (type 3) first, then any picture.
async function id3Picture(blob: Blob): Promise<Blob | null> {
  const src = blobSource(blob)
  const h = await src.read(0, 10)
  if (!h || latin1(h, 0, 3) !== 'ID3') return null
  const ver = h.getUint8(3)
  const flags = h.getUint8(5)
  if (ver < 2 || ver > 4) return null
  const tagEnd = Math.min(10 + synchsafe(h, 6), src.size)
  const unsyncAll = (flags & 0x80) !== 0 && ver < 4
  let pos = 10
  if (flags & 0x40 && ver >= 3) {
    const x = await src.read(10, 4)
    if (!x) return null
    pos += ver === 4 ? synchsafe(x, 0) : x.getUint32(0) + 4
  }
  const hsize = ver === 2 ? 6 : 10
  let fallback: Blob | null = null
  while (pos + hsize <= tagEnd) {
    const fh = await src.read(pos, hsize)
    if (!fh || fh.getUint8(0) === 0) break
    const id = latin1(fh, 0, ver === 2 ? 3 : 4)
    if (!/^[A-Z0-9]+$/.test(id)) break
    const fsize = ver === 2 ? (fh.getUint8(3) << 16) | (fh.getUint8(4) << 8) | fh.getUint8(5) : ver === 4 ? synchsafe(fh, 4) : fh.getUint32(4)
    const fflags = ver === 2 ? 0 : fh.getUint16(8)
    const dataStart = pos + hsize
    if (fsize <= 0 || dataStart + fsize > tagEnd) break
    const packed = ver === 3 ? fflags & 0x00c0 : ver === 4 ? fflags & 0x000c : 0
    if ((id === 'APIC' || id === 'PIC') && !packed && fsize <= MAX_PICTURE) {
      // The header part (encoding, MIME or format, type, description) is small; read it, then
      // slice the picture straight from the file unless the frame is unsynchronised.
      const unsync = unsyncAll || (ver === 4 && (fflags & 0x0002) !== 0)
      const skip = ver === 4 && fflags & 0x0001 ? 4 : 0
      const headLen = Math.min(fsize - skip, 4096)
      const d = await src.read(dataStart + skip, headLen)
      if (d) {
        const b = bytesOf(d)
        const enc = b[0]
        let p = 1
        if (id === 'PIC') p += 3
        else {
          while (p < b.length && b[p] !== 0) p++
          p++
        }
        const type = b[p++]
        // Description, ended by one zero byte (two for UTF-16).
        if (enc === 1 || enc === 2) {
          while (p + 1 < b.length && (b[p] !== 0 || b[p + 1] !== 0)) p += 2
          p += 2
        } else {
          while (p < b.length && b[p] !== 0) p++
          p++
        }
        if (p < b.length) {
          let pic: Blob
          if (unsync) {
            const all = await readView(blob, dataStart + skip, dataStart + fsize)
            pic = new Blob([removeUnsync(bytesOf(all).subarray(p)) as BlobPart])
          } else {
            pic = blob.slice(dataStart + skip + p, dataStart + fsize)
          }
          if (type === 3) return pic
          fallback ??= pic
        }
      }
    }
    pos = dataStart + fsize
  }
  return fallback
}

// A FLAC PICTURE block body (also what Ogg's METADATA_BLOCK_PICTURE holds, base64-encoded).
function pictureBlock(v: DataView): { type: number; offset: number; length: number } | null {
  if (v.byteLength < 32) return null
  const type = v.getUint32(0)
  let p = 4
  p += 4 + v.getUint32(p) // MIME type
  if (p + 4 > v.byteLength) return null
  p += 4 + v.getUint32(p) // description
  p += 16 // width, height, depth, colors
  if (p + 4 > v.byteLength) return null
  const length = v.getUint32(p)
  return { type, offset: p + 4, length }
}

async function flacPicture(blob: Blob): Promise<Blob | null> {
  const src = blobSource(blob, 64 * 1024)
  let pos = 0
  const id3 = await readId3(src)
  if (id3) pos = id3.end
  const sig = await src.read(pos, 4)
  if (!sig || latin1(sig, 0, 4) !== 'fLaC') return null
  pos += 4
  let fallback: Blob | null = null
  for (let n = 0; n < 256; n++) {
    const h = await src.read(pos, 4)
    if (!h) break
    const last = (h.getUint8(0) & 0x80) !== 0
    const type = h.getUint8(0) & 0x7f
    const len = (h.getUint8(1) << 16) | (h.getUint8(2) << 8) | h.getUint8(3)
    const data = pos + 4
    if (type === 6) {
      const head = await readView(blob, data, data + Math.min(len, 4096))
      const pic = pictureBlock(head)
      if (pic && pic.offset + pic.length <= len) {
        const slice = blob.slice(data + pic.offset, data + pic.offset + pic.length)
        if (pic.type === 3) return slice
        fallback ??= slice
      }
    } else if (type === 127) {
      break
    }
    pos = data + len
    if (last) break
  }
  return fallback
}

async function oggPicture(blob: Blob): Promise<Blob | null> {
  const { packets } = await oggPackets(blob)
  const c = packets[1]
  if (!c) return null
  let body: Uint8Array
  if (c.length > 7 && c[0] === 3 && latin1(new DataView(c.buffer, c.byteOffset, 7), 1, 6) === 'vorbis') body = c.subarray(7)
  else if (c.length > 8 && latin1(new DataView(c.buffer, c.byteOffset, 8), 0, 8) === 'OpusTags') body = c.subarray(8)
  else return null
  const v = new DataView(body.buffer, body.byteOffset, body.byteLength)
  let p = 0
  if (p + 4 > v.byteLength) return null
  p += 4 + v.getUint32(p, true)
  if (p + 4 > v.byteLength) return null
  const count = v.getUint32(p, true)
  p += 4
  const key = 'METADATA_BLOCK_PICTURE='
  let fallback: Blob | null = null
  for (let i = 0; i < count && p + 4 <= v.byteLength; i++) {
    const len = v.getUint32(p, true)
    p += 4
    if (p + len > v.byteLength) break
    const head = latin1(v, p, Math.min(len, key.length)).toUpperCase()
    if (head === key) {
      try {
        const raw = Uint8Array.from(atob(latin1(v, p + key.length, len - key.length)), (ch) => ch.charCodeAt(0))
        const pv = new DataView(raw.buffer)
        const pic = pictureBlock(pv)
        if (pic && pic.offset + pic.length <= raw.length) {
          const out = new Blob([raw.subarray(pic.offset, pic.offset + pic.length) as BlobPart])
          if (pic.type === 3) return out
          fallback ??= out
        }
      } catch {
        // Not valid base64.
      }
    }
    p += len
  }
  return fallback
}

async function mp4Cover(blob: Blob): Promise<Blob | null> {
  const r = await readMoov(blob)
  if (!r) return null
  const { view: v, moov } = r
  const metas: Box[] = []
  const m1 = findChild(v, moov, 'meta')
  if (m1) metas.push(metaContent(v, m1))
  const udta = findChild(v, moov, 'udta')
  const m2 = udta ? findChild(v, udta, 'meta') : undefined
  if (m2) metas.push(metaContent(v, m2))
  for (const meta of metas) {
    const ilst = childBoxes(v, meta.dataStart, meta.end).find((b) => b.type === 'ilst')
    const covr = ilst && childBoxes(v, ilst.dataStart, ilst.end).find((b) => b.type === 'covr')
    const data = covr && childBoxes(v, covr.dataStart, covr.end).find((b) => b.type === 'data')
    // data: 4 bytes type, 4 bytes locale, then the picture. The moov was read from the start
    // of the file's moov box, so offsets map back to the file.
    if (data && data.end - data.dataStart > 8) {
      const base = (await topLevelMoovStart(blob)) ?? 0
      return blob.slice(base + data.dataStart + 8, base + data.end)
    }
  }
  return null
}

async function topLevelMoovStart(blob: Blob) {
  return (await topLevelBoxes(blob)).find((b) => b.type === 'moov')?.start
}
