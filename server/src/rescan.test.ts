import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { api } from './app.js'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { Entry } from './entries.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const file = (path: string, size = 100, modified = 1000, more = {}) => ({ path, is_dir: false, size, modified, ...more })
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')

async function addSource(entries: unknown[]) {
  const res = await sendScan({ name: 'NAS', notes: 'in the closet', kind: 'folder' }, [entries])
  assert.equal(res.status, 201)
  return res.body
}

const rescan = (id: number, entries: unknown) => sendScan({ disc_id: id }, [entries])
const addPreviews = (id: number, paths: string[]) =>
  call(`POST`, `/discs/${id}/thumbs`, { items: paths.map((path) => ({ path, data: JPEG, width: 4, height: 3 })) })
const list = async (id: number, parent?: number) =>
  (await call<Entry[]>('GET', `/discs/${id}/entries${parent ? `?parent=${parent}` : ''}`)).body
const pathsOf = (id: number) =>
  db.prepare('SELECT path FROM entries WHERE disc_id = ? ORDER BY path').pluck().all(id)
const previewsOf = (id: number) =>
  db.prepare('SELECT e.path FROM thumbnails t JOIN entries e ON e.id = t.entry_id WHERE e.disc_id = ? ORDER BY e.path').pluck().all(id)

test('a rescan replaces the files and works the totals out again', async () => {
  const disc = await addSource([file('a/old.txt', 10), file('a/same.txt', 20)])
  const { status, body } = await rescan(disc.id, [file('a/same.txt', 20), file('a/b/new.txt', 5), file('top.txt', 1)])
  assert.equal(status, 200)
  assert.deepEqual(pathsOf(disc.id), ['a', 'a/b', 'a/b/new.txt', 'a/same.txt', 'top.txt'])
  assert.deepEqual([body.file_count, body.dir_count, body.total_bytes], [3, 2, 26])
  const root = await list(disc.id)
  assert.equal(root.find((e) => e.name === 'a')!.size, 25)
})

test('a rescan keeps the id, name, notes and kind, and updates the scan date', async () => {
  const disc = await addSource([file('a.txt')])
  db.prepare("UPDATE discs SET scanned_at = '2020-01-01 00:00:00' WHERE id = ?").run(disc.id)
  const { body } = await rescan(disc.id, [file('b.txt')])
  assert.deepEqual([body.id, body.name, body.notes, body.kind], [disc.id, 'NAS', 'in the closet', 'folder'])
  assert.notEqual(body.scanned_at, '2020-01-01 00:00:00')
})

test('previews stay for files that did not change, and go for changed and removed ones', async () => {
  const before = [file('p/same.jpg'), file('p/resized.jpg'), file('p/touched.jpg'), file('p/gone.jpg')]
  const disc = await addSource(before)
  await addPreviews(disc.id, before.map((e) => e.path))
  await rescan(disc.id, [file('p/same.jpg'), file('p/resized.jpg', 101), file('p/touched.jpg', 100, 2000), file('p/new.jpg')])
  assert.deepEqual(previewsOf(disc.id), ['p/same.jpg'])
  const folder = (await list(disc.id)).find((e) => e.name === 'p')!
  const same = (await list(disc.id, folder.id)).find((e) => e.name === 'same.jpg')!
  assert.equal((await api.request(`/entries/${same.id}/thumb`)).status, 200)
})

test('previews stay for files without a modified date', async () => {
  const disc = await addSource([{ path: 'a.jpg', size: 5 }])
  await addPreviews(disc.id, ['a.jpg'])
  await rescan(disc.id, [{ path: 'a.jpg', size: 5 }])
  assert.deepEqual(previewsOf(disc.id), ['a.jpg'])
})

test('a rescan leaves other sources alone', async () => {
  const other = await addSource([file('a.jpg')])
  await addPreviews(other.id, ['a.jpg'])
  const disc = await addSource([file('a.jpg')])
  await rescan(disc.id, [file('b.jpg')])
  assert.deepEqual(pathsOf(other.id), ['a.jpg'])
  assert.deepEqual(previewsOf(other.id), ['a.jpg'])
})

test('search finds the new files and not the removed ones', async () => {
  const disc = await addSource([file('zebraold.txt')])
  await rescan(disc.id, [file('zebranew.txt')])
  const { body } = await call<{ items: Entry[] }>('GET', '/search?q=zebra')
  assert.deepEqual(body.items.map((e) => e.name), ['zebranew.txt'])
})

test('files and folders that are still there keep their ids, so kept previews are not rewritten', async () => {
  const idsOf = (id: number) =>
    Object.fromEntries(db.prepare('SELECT path, id FROM entries WHERE disc_id = ?').raw().all(id) as [string, number][])
  const disc = await addSource([file('p/same.jpg'), file('p/edited.jpg'), file('p/gone.jpg'), file('gone/x.txt')])
  await addPreviews(disc.id, ['p/same.jpg'])
  const before = idsOf(disc.id)
  await rescan(disc.id, [file('p/same.jpg'), file('p/edited.jpg', 7), file('new/x.txt')])
  const after = idsOf(disc.id)
  for (const path of ['p', 'p/same.jpg', 'p/edited.jpg']) assert.equal(after[path], before[path], path)
  assert.deepEqual(Object.keys(after).sort(), ['new', 'new/x.txt', 'p', 'p/edited.jpg', 'p/same.jpg'])
})

test('a file that became a folder, and the other way round', async () => {
  const disc = await addSource([file('a'), file('b/in.txt'), file('z.zip', 9, 1, { is_archive: true }), file('z.zip/in.txt')])
  const { body } = await rescan(disc.id, [file('a/in.txt', 3), file('b', 4), file('z.zip', 10, 2)])
  assert.deepEqual(pathsOf(disc.id), ['a', 'a/in.txt', 'b', 'z.zip'])
  assert.deepEqual([body.file_count, body.dir_count, body.total_bytes, body.archive_file_count], [3, 1, 17, 0])
  const root = await list(disc.id)
  assert.deepEqual(root.map((e) => [e.name, e.is_dir, e.is_archive, e.size]), [['a', true, false, 3], ['b', false, false, 4], ['z.zip', false, false, 10]])
  assert.deepEqual((await list(disc.id, root[0].id)).map((e) => e.name), ['in.txt'])
})

test('changed details are saved for a file that is still there', async () => {
  const disc = await addSource([file('a.jpg', 100, 1000, { taken: 1, meta: { make: 'Canon' } })])
  await rescan(disc.id, [file('a.jpg', 120, 2000, { taken: 2, meta: { make: 'Nikon' } })])
  const [entry] = await list(disc.id)
  assert.deepEqual([entry.size, entry.modified, entry.taken, entry.meta], [120, 2000, 2, { make: 'Nikon' }])
})

test('a refused rescan leaves the source as it was', async () => {
  const disc = await addSource([file('a.jpg')])
  await addPreviews(disc.id, ['a.jpg'])
  assert.equal((await rescan(disc.id, [file('b.jpg'), file('../x')])).status, 400)
  assert.equal((await rescan(disc.id, undefined)).status, 400)
  assert.deepEqual(pathsOf(disc.id), ['a.jpg'])
  assert.deepEqual(previewsOf(disc.id), ['a.jpg'])
})

test('a rescan that fails halfway is rolled back', async (t) => {
  const disc = await addSource([file('a.jpg')])
  await addPreviews(disc.id, ['a.jpg'])
  db.exec(`CREATE TRIGGER fail_rescan BEFORE DELETE ON entries BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`)
  t.mock.method(console, 'error', () => {})
  try {
    assert.equal((await rescan(disc.id, [file('b.jpg')])).status, 500)
  } finally {
    db.exec('DROP TRIGGER fail_rescan')
  }
  assert.deepEqual(pathsOf(disc.id), ['a.jpg'])
  assert.deepEqual(previewsOf(disc.id), ['a.jpg'])
})

test('rescanning a source that does not exist is a 404', async () => {
  assert.equal((await rescan(999999, [])).status, 404)
})

test('the last scan comes back in the form it was sent, with details and which files have previews', async () => {
  const photo = file('p/a.jpg', 100, 1000, { taken: 500, meta: { make: 'Canon', width: 10 } })
  const disc = await addSource([photo, file('z.zip', 50, 1000, { is_archive: true }), file('z.zip/in.txt', 7, 900)])
  await addPreviews(disc.id, ['p/a.jpg'])
  const { status, body: page } = await call<{ entries: { path: string }[]; next: number | null }>('GET', `/discs/${disc.id}/scan`)
  const body = page.entries
  assert.equal(status, 200)
  assert.equal(page.next, null)
  assert.deepEqual(body.sort((a, b) => a.path.localeCompare(b.path)), [
    { path: 'p', is_dir: true, size: 0, modified: null },
    { ...photo, preview: true },
    file('z.zip', 50, 1000, { is_archive: true }),
    file('z.zip/in.txt', 7, 900),
  ])
  assert.equal((await call('GET', '/discs/999999/scan')).status, 404)

  // Sending it straight back changes nothing.
  const { body: again } = await rescan(disc.id, body)
  assert.deepEqual({ ...again, scanned_at: '' }, { ...(await call<Disc[]>('GET', '/discs')).body.find((d) => d.id === disc.id)!, scanned_at: '' })
  assert.deepEqual([again.file_count, again.archive_file_count, again.total_bytes], [2, 1, 150])
  assert.deepEqual(previewsOf(disc.id), ['p/a.jpg'])
})
