import { expect, test } from 'vitest'
import type { KnownEntry, ScannedEntry } from '@/lib/api'
import { compareScan, looksLikeAnotherFolder, lostZipContents, newOrChanged, reuseDetails, rescanPreviews } from '@/lib/rescan'
import type { PreviewJob } from '@/lib/previews'
import { readDetails, type ScanResult } from '@/lib/scan'

const file = (path: string, size = 100, modified: number | null = 1000, more: Partial<KnownEntry> = {}): KnownEntry => ({
  path, is_dir: false, size, modified, ...more,
})
const folder = (path: string): ScannedEntry => ({ path, is_dir: true, size: 0, modified: null })
const scanOf = (entries: ScannedEntry[]): ScanResult => ({ rootName: 'nas', entries, files: new Map() })

test('files are added, removed or changed by path, size and date', () => {
  const known = [folder('a'), file('a/same'), file('a/grown', 10), file('a/touched'), file('a/gone', 7)]
  const now = [folder('a'), folder('b'), file('a/same'), file('a/grown', 12), file('a/touched', 100, 2000), file('b/new', 3)]
  expect(compareScan(now, known)).toEqual({
    added: { paths: ['b/new'], bytes: 3 },
    removed: { paths: ['a/gone'], bytes: 7 },
    changed: { paths: ['a/grown', 'a/touched'], bytes: 112 },
    unchanged: 1,
  })
})

test('a ZIP counts as one file, whatever is inside it', () => {
  const known = [file('p/z.zip', 50, 1000, { is_archive: true }), file('p/z.zip/in.txt'), file('p/z.zip/deep/in.txt')]
  expect(compareScan([file('p/z.zip', 50)], known)).toMatchObject({
    removed: { paths: [] },
    unchanged: 1,
  })
  expect(compareScan([], known).removed).toEqual({ paths: ['p/z.zip'], bytes: 50 })
})

test('unchanged files get their known details back, changed files do not', () => {
  const details = { taken: 5, meta: { make: 'Canon' } }
  const scan = scanOf([file('same.jpg'), file('edited.jpg', 101), file('new.jpg')])
  reuseDetails(scan, [file('same.jpg', 100, 1000, { ...details, preview: true }), file('edited.jpg', 100, 1000, details)])
  expect(scan.entries).toEqual([file('same.jpg', 100, 1000, details), file('edited.jpg', 101), file('new.jpg')])
})

test('an unchanged ZIP gets its known contents back, a changed or removed one does not', () => {
  const zip = (path: string) => [
    file(path, 50, 1000, { is_archive: true }),
    { ...folder(`${path}/d`) },
    file(`${path}/d/in.jpg`, 9, 800, { taken: 5, preview: true }),
  ]
  const scan = scanOf([file('same.zip', 50), file('edited.zip', 51)])
  reuseDetails(scan, [...zip('same.zip'), ...zip('edited.zip'), ...zip('gone.zip')])
  expect(scan.entries).toEqual([
    file('same.zip', 50, 1000, { is_archive: true }),
    file('edited.zip', 51),
    folder('same.zip/d'),
    file('same.zip/d/in.jpg', 9, 800, { taken: 5 }),
  ])
})

test('files with known details are not read again', async () => {
  const unreadable = new Proxy({} as File, {
    get(_, key) {
      throw new Error(`read ${String(key)} of a file that did not change`)
    },
  })
  const scan = scanOf([
    file('same.jpg', 100, 1000, { taken: 5 }),
    file('song.mp3', 100, 1000, { meta: { title: 'x' } }),
    file('same.zip', 50, 1000, { is_archive: true }),
    file('new.jpg'),
  ])
  for (const name of ['same.jpg', 'song.mp3', 'same.zip']) scan.files.set(name, unreadable)
  scan.files.set('new.jpg', new File(['not a photo'], 'new.jpg'))
  let total = 0
  const summary = await readDetails(scan, (_, t) => (total = t), new AbortController().signal)
  expect(total).toBe(1)
  expect(summary.unreadableArchives).toBe(0)
  expect(scan.entries[2].is_archive).toBe(true)
})

test('previews are made only for new and changed files', () => {
  const known = [file('same.jpg'), file('edited.jpg'), file('z.zip', 5, 1, { is_archive: true }), file('z.zip/same.jpg')]
  const now = [file('same.jpg'), file('edited.jpg', 101), file('new.jpg'), file('z.zip', 6, 2), file('z.zip/same.jpg'), file('z.zip/new.jpg')]
  expect([...newOrChanged(now, known)]).toEqual(['edited.jpg', 'new.jpg', 'z.zip', 'z.zip/new.jpg'])
})

const cover = (path: string): PreviewJob => ({ path, video: false, inZip: false, cover: true, blob: async () => null })

test('an album gets its cover again when the track that held it is gone or changed', () => {
  const known = [file('A/01.flac', 1, 1, { preview: true }), file('A/02.flac'), file('B/01.flac', 1, 1, { preview: true }), file('B/02.flac')]
  const now = [file('A/02.flac'), file('B/01.flac', 2, 2), file('B/02.flac')]
  expect(rescanPreviews([cover('A/02.flac'), cover('B/02.flac')], now, known)).toHaveLength(2)
})

test('an album gets a new cover when its cover picture is new or changed, and otherwise keeps the old one', () => {
  const tracks = ['A', 'B', 'C'].map((d) => file(`${d}/01.flac`, 1, 1, { preview: true }))
  const known = [...tracks, file('A/cover.jpg'), file('C/cover.jpg')]
  const now = [...tracks, file('A/cover.jpg', 101), file('B/folder.jpg'), file('C/cover.jpg')]
  const jobs = ['A', 'B', 'C'].map((d) => cover(`${d}/01.flac`))
  expect(rescanPreviews(jobs, now, known).map((j) => j.path)).toEqual(['A/01.flac', 'B/01.flac'])
})

test('changed ZIPs that were not listed again are reported with the files they held', () => {
  const zip = (path: string, size: number, listed: boolean) => file(path, size, 1, listed ? { is_archive: true } : {})
  const known = [zip('read.zip', 1, true), file('read.zip/a'), zip('skipped.zip', 1, true), folder('skipped.zip/d'), file('skipped.zip/d/a'), file('skipped.zip/b'), zip('gone.zip', 1, true), file('gone.zip/a')]
  const now = [zip('read.zip', 2, true), file('read.zip/a'), zip('skipped.zip', 2, false)]
  expect(lostZipContents(now, known)).toEqual({ zips: 1, files: 2 })
})

test('another folder is recognised even when a few names are in both', () => {
  const known = [file('.DS_Store'), file('p/Thumbs.db'), file('README.md'), ...Array.from({ length: 30 }, (_, i) => file(`p/${i}.jpg`))]
  const parent = known.map((e) => ({ ...e, path: `nas/${e.path}` }))
  expect(looksLikeAnotherFolder([...parent, file('.DS_Store', 1), file('README.md', 2)], known)).toBe(true)
  expect(looksLikeAnotherFolder(known.slice(0, 20), known)).toBe(false)
  expect(looksLikeAnotherFolder([], known)).toBe(true)
  expect(looksLikeAnotherFolder([file('a')], [])).toBe(false)
  expect(looksLikeAnotherFolder([file('.DS_Store')], [file('.DS_Store')])).toBe(false)
})

// A ZIP holding one stored (uncompressed) file, enough for listZip and zipEntryBlob.
function storedZip(name: string, data: Uint8Array): File {
  const nameBytes = new TextEncoder().encode(name)
  const header = (central: boolean) => {
    const v = new DataView(new ArrayBuffer(central ? 46 : 30))
    v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true)
    const at = central ? 2 : 0
    v.setUint16(4 + at, 20, true)
    v.setUint32(18 + at, data.length, true)
    v.setUint32(22 + at, data.length, true)
    v.setUint16(26 + at, nameBytes.length, true)
    return new Uint8Array(v.buffer)
  }
  const local = [header(false), nameBytes, data]
  const central = [header(true), nameBytes]
  const size = (parts: Uint8Array[]) => parts.reduce((n, p) => n + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, 1, true)
  end.setUint16(10, 1, true)
  end.setUint32(12, size(central), true)
  end.setUint32(16, size(local), true)
  return new File([...local, ...central, new Uint8Array(end.buffer)] as BlobPart[], 'a.zip')
}

test('details missing inside an unchanged ZIP are read by a later rescan, without listing its files twice', async () => {
  // Just enough JPEG to hold a size: start, a frame header for 40 × 30, end.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9])
  const known = [file('a.zip', 50, 1, { is_archive: true }), file('a.zip/in.jpg', jpeg.length)]
  const scan = scanOf([file('a.zip', 50, 1)])
  scan.files.set('a.zip', storedZip('in.jpg', jpeg))
  reuseDetails(scan, known)
  await readDetails(scan, () => {}, new AbortController().signal)
  expect(scan.entries.map((e) => e.path)).toEqual(['a.zip', 'a.zip/in.jpg'])
  expect(scan.entries[1].meta).toEqual({ width: 40, height: 30 })
})
