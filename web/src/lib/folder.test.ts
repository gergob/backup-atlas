import { expect, test } from 'vitest'
import type { Entry } from '@/lib/api'
import { defaultSort, folderInfo, phoneSorts, rowLine, sortEntries } from '@/lib/folder'

const entry = (name: string, more: Partial<Entry> = {}): Entry => ({
  id: 1, disc_id: 1, parent_id: null, name, path: name, is_dir: false, size: 1024, modified: null, has_subdirs: false,
  is_archive: false, archive_id: null, archive_path: null, taken: null, meta: null, thumb: null, ...more,
})
const dir = (name: string, more: Partial<Entry> = {}) => entry(name, { is_dir: true, ...more })
const names = (rows: Entry[]) => rows.map((r) => r.name)
const noon = new Date(2024, 6, 14, 12).getTime()

test('folders come first, whichever way the files are sorted', () => {
  const rows = [entry('b.txt', { size: 5 }), dir('z'), entry('a.txt', { size: 9 })]
  expect(names(sortEntries(rows, { key: 'name', desc: false }))).toEqual(['z', 'a.txt', 'b.txt'])
  expect(names(sortEntries(rows, { key: 'name', desc: true }))).toEqual(['z', 'b.txt', 'a.txt'])
  expect(names(sortEntries(rows, { key: 'size', desc: true }))).toEqual(['z', 'a.txt', 'b.txt'])
})

test('files without a date go last both ways', () => {
  const rows = [entry('none.jpg'), entry('new.jpg', { taken: 2 }), entry('old.jpg', { taken: 1 })]
  expect(names(sortEntries(rows, { key: 'taken', desc: false }))).toEqual(['old.jpg', 'new.jpg', 'none.jpg'])
  expect(names(sortEntries(rows, { key: 'taken', desc: true }))).toEqual(['new.jpg', 'old.jpg', 'none.jpg'])
})

test('what is in a folder decides how it is shown', () => {
  const track = (n: number, album?: string) => entry(`${n}.flac`, { meta: { track: n, album } })
  expect(folderInfo([entry('a.txt')]).mode).toBe('files')
  expect(folderInfo([entry('a.jpg'), entry('b.mov'), entry('c.txt')]).mode).toBe('media')
  expect(folderInfo([track(1, 'Tides'), track(2, 'Tides')]).mode).toBe('album')
  expect(folderInfo([track(1, 'Tides'), track(2)]).mode).toBe('music')
})

test('a sort the folder cannot show falls back to its usual one', () => {
  expect(defaultSort('media').key).toBe('taken')
  expect(defaultSort('files').key).toBe('name')
  expect(phoneSorts('files').map((s) => s.key)).toEqual(['name', 'size', 'modified', 'kind'])
  expect(phoneSorts('album')).toEqual([])
})

test("the second line of a phone row says what fits the file's kind", () => {
  expect(rowLine(dir('x', { items: 412, size: 2 * 1024 ** 3 }))).toBe('412 items · 2.0 GB')
  expect(rowLine(dir('x', { items: 1, size: 0 }))).toBe('1 item · 0 B')
  expect(rowLine(dir('x', { size: 1024 }))).toBe('1.0 KB')
  expect(rowLine(entry('a.txt', { modified: noon }))).toBe(`1.0 KB · ${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(noon)}`)
  expect(rowLine(entry('a.txt'))).toBe('1.0 KB')
  expect(rowLine(entry('a.jpg', { taken: noon, modified: 0 }))).toContain('2024')
  expect(rowLine(entry('a.mp3', { meta: { artist: 'Marta Velden', duration: 288 } }))).toBe('Marta Velden · 4:48 · 1.0 KB')
})
