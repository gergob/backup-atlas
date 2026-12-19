import { expect, it } from 'vitest'
import type { DiscPage, DiscRow } from '@/lib/api'
import { clashOf, discCard, discTitle, firstFiles, fitList, fullPath, looseFolder, matching, pathsToCopy, rowNote } from '@/lib/suggestedDisc'

const files = (...names: string[]) => names.map((name) => ({ name, size: 5, modified: null }))
const row = (path: string, more: Partial<DiscRow> = {}): DiscRow => ({ path, set: path, files: 3, bytes: 5, ...more })

it('writes paths the way the source has them', () => {
  expect(fullPath('/', 'Users/anna')).toBe('/Users/anna')
  expect(fullPath('Z:\\', 'Users/anna')).toBe('Z:\\Users\\anna')
  expect(fullPath('/mnt/office/', '')).toBe('/mnt/office/')
})

it('copies whole folders, and file by file where a folder goes only partly', () => {
  const rows = [row('Users/anna'), row('Events/02', { list: files('a.mov', 'b.mov'), of: 4 }), row('', { list: files('c.txt'), of: 1 })]
  expect(pathsToCopy({ prefix: 'Z:\\', rows })).toBe('Z:\\Users\\anna\nZ:\\Events\\02\\a.mov\nZ:\\Events\\02\\b.mov\nZ:\\c.txt')
})

it('says what part of a folder goes on the disc, and where the rest goes', () => {
  expect(rowNote(row('Users/anna'))).toBe(null)
  const part = (n: number, of: number, rest: DiscRow['rest'] = []) => rowNote(row('E', { files: n, list: files('a'), of, rest }))
  expect(part(4, 4)).toBe('only the 4 files directly in it')
  expect(part(1, 1)).toBe('only the file directly in it')
  expect(part(412, 1280)).toBe('412 of the 1,280 files in it')
  expect(part(412, 1280, [{ disc: 8, files: 868 }])).toBe('412 of the 1,280 files in it, the other 868 go on Disc 8')
  expect(part(3, 4, [{ disc: 8, files: 1 }])).toBe('3 of the 4 files in it, the other one goes on Disc 8')
  expect(part(3, 10, [{ disc: 6, files: 2 }, { disc: 8, files: 5 }])).toBe('3 of the 10 files in it, the other 7 go on Discs 6 and 8')
  expect(part(3, 20, [4, 5, 6, 8].map((disc) => ({ disc, files: 4 })))).toBe('3 of the 20 files in it, 16 more go on 4 other discs')
})

it('lists a few files at once, and the first ones of many', () => {
  const many = (n: number) => files(...Array.from({ length: n }, (_, i) => `f${i}`))
  expect(firstFiles(many(8))).toHaveLength(8)
  expect(firstFiles(many(9))).toHaveLength(5)
})

it('finds files by part of their name', () => {
  const list = files('DSC_0001.NEF', 'dsc_0002.jpg', 'Notes.txt')
  expect(matching(list, ' DSC ').map((f) => f.name)).toEqual(['DSC_0001.NEF', 'dsc_0002.jpg'])
  expect(matching(list, '')).toBe(list)
  expect(matching(files('Ke\u0301pek.zip'), 'k\u00e9p')).toHaveLength(1) // accents as a Mac stores them
})

it('adds up a disc, or several that one set fills', () => {
  const set = (name: string, bytes: number, n: number, whole = true) => ({ path: name, name, bytes, files: n, whole, continues: !whole })
  const disc = (parts: ReturnType<typeof set>[], more = {}) => ({ files: 0, bytes: 0, set_count: parts.length, left_for: null, ...more, parts })
  const mixed = disc([set('movies', 70, 14, false), set('Harbor Lights', 20, 8)], { set_count: 5, files: 30, bytes: 95 })
  expect(discCard({ label: 'Disc 7', number: 7, discs: [mixed] }, 100)).toEqual({
    title: 'Disc 7', several: false, used: 95, free: 5,
    sets: [{ path: 'movies', name: 'movies, part', files: 14, bytes: 70 }, { path: 'Harbor Lights', name: 'Harbor Lights', files: 8, bytes: 20 }],
    smaller: { count: 3, files: 8, bytes: 5 },
  })
  const full = (bytes: number, n: number) => disc([set('movies', bytes, n, false)], { files: n, bytes })
  expect(discCard({ label: 'Disc 1–2', number: 1, discs: [full(90, 10), full(80, 5)] }, 100)).toEqual({
    title: 'Disc 1–2', several: true, used: 85, free: 15, sets: [{ path: 'movies', name: 'movies, on 2 discs', files: 15, bytes: 170 }], smaller: null,
  })
})

it('has a title with the biggest sets', () => {
  const parts = ['Anna', 'Bence', 'Eva', 'Acme'].map((name) => ({ name })) as DiscPage['parts']
  expect(discTitle(171, parts.slice(0, 3))).toBe('Disc 171: Anna, Bence and Eva')
  expect(discTitle(171, parts)).toBe('Disc 171: Anna, Bence, Eva and 1 more')
})

it('finds what would have the same name side by side on the disc', () => {
  expect(clashOf([row('Users/anna'), row('Users/bence')])).toBe(null)
  expect(clashOf([row('Users/anna/02'), row('Users/bence/01'), row('Users/bence/02')])).toEqual({ name: '02', folder: 'Users/anna' })
  expect(clashOf([row('A/x', { list: files('a.mov', 'B.mov') }), row('A/y', { list: files('b.mov') })])).toEqual({ name: 'B.mov', folder: 'A/x' })
  expect(clashOf([row('01'), row('Users/01')])).toEqual({ name: '01', folder: 'Users' })
})

it('finds files that need their folder on the disc, as a lone file says nothing about where it belongs', () => {
  expect(looseFolder([row('Users/anna'), row('Events/02', { list: files('a.mov'), of: 3 })])).toBe('Events/02')
  expect(looseFolder([row('Users/anna'), row('', { list: files('c.txt'), of: 1 })])).toBe(null) // it's at the top of the source too
})

it('fits a list on the lines of a printed insert, the last one saying how many more', () => {
  const list = [1, 2, 3, 4, 5]
  expect(fitList(list, 5)).toEqual({ shown: list, more: 0 })
  expect(fitList(list, 9)).toEqual({ shown: list, more: 0 })
  expect(fitList(list, 4)).toEqual({ shown: [1, 2, 3], more: 2 })
  expect(fitList(list, 1)).toEqual({ shown: [], more: 5 })
})
