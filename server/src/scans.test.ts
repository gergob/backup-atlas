import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate, reopen } from './db.js'
import type { Disc } from './discs.js'
import type { Entry } from './entries.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const file = (path: string, size = 100, modified = 1000, more = {}) => ({ path, is_dir: false, size, modified, ...more })
const discs = async () => (await call<Disc[]>('GET', '/discs')).body
const start = async (target: object) => (await call<{ id: string }>('POST', '/scans', target)).body.id
const rowsOf = (id: number) =>
  db.prepare(
    `SELECT e.path, e.is_dir, e.size, p.path AS parent, a.path AS archive FROM entries e
     LEFT JOIN entries p ON p.id = e.parent_id LEFT JOIN entries a ON a.id = e.archive_id
     WHERE e.disc_id = ? ORDER BY e.path`,
  ).raw().all(id)

test('a scan sent in parts becomes one source, whatever order the entries come in', async () => {
  const { status, body } = await sendScan({ name: ' NAS ', notes: 'n', kind: 'folder' }, [
    [file('p/z.zip/d/in.jpg', 7), file('p/a/1.txt', 1)],
    [{ path: 'p', is_dir: true }, file('p/a/b/2.txt', 2)],
    [file('p/z.zip', 50, 1, { is_archive: true }), file('top.txt', 4)],
  ])
  assert.equal(status, 201)
  assert.deepEqual([body.name, body.notes, body.kind], ['NAS', 'n', 'folder'])
  assert.deepEqual([body.file_count, body.dir_count, body.total_bytes, body.archive_file_count], [4, 3, 57, 1])
  assert.deepEqual(rowsOf(body.id), [
    ['p', 1, 53, null, null],
    ['p/a', 1, 3, 'p', null],
    ['p/a/1.txt', 0, 1, 'p/a', null],
    ['p/a/b', 1, 2, 'p/a', null],
    ['p/a/b/2.txt', 0, 2, 'p/a/b', null],
    ['p/z.zip', 0, 50, 'p', null],
    ['p/z.zip/d', 1, 7, 'p/z.zip', 'p/z.zip'],
    ['p/z.zip/d/in.jpg', 0, 7, 'p/z.zip/d', 'p/z.zip'],
    ['top.txt', 0, 4, null, null],
  ])
})

test('nothing shows in the catalog until the scan is finished', async () => {
  const had = (await discs()).length
  const id = await start({ name: 'half', kind: 'folder' })
  await call('POST', `/scans/${id}/entries`, { entries: [file('halfway.txt')] })
  assert.equal((await discs()).length, had)
  assert.equal((await call<{ total: number }>('GET', '/search?q=halfway')).body.total, 0)
  assert.equal((await call('DELETE', `/scans/${id}`)).status, 204)
  assert.equal((await call('POST', `/scans/${id}/finish`)).status, 404)
  assert.equal((await discs()).length, had)
})

test('a part sent twice counts once', async () => {
  const part = [file('a/1.txt', 1), file('a/2.txt', 2)]
  const { body } = await sendScan({ name: 'twice' }, [part, part])
  assert.deepEqual([body.file_count, body.total_bytes, body.kind], [2, 3, 'disc'])
})

test('finishing twice gives the same source, not a second one', async () => {
  const id = await start({ name: 'once' })
  await call('POST', `/scans/${id}/entries`, { entries: [file('a.txt')] })
  const first = await call<Disc>('POST', `/scans/${id}/finish`)
  const again = await call<Disc>('POST', `/scans/${id}/finish`)
  assert.deepEqual(again.body, first.body)
  assert.equal((await discs()).filter((d) => d.name === 'once').length, 1)
  // It's closed for more entries, which would go nowhere.
  assert.equal((await call('POST', `/scans/${id}/entries`, { entries: [file('b.txt')] })).status, 404)
})

test('a bad part is refused whole, and the scan can go on', async () => {
  const id = await start({ name: 'bad part' })
  assert.equal((await call('POST', `/scans/${id}/entries`, { entries: [file('x.txt'), file('../y')] })).status, 400)
  assert.equal((await call('POST', `/scans/${id}/entries`, { entries: 'x' })).status, 400)
  await call('POST', `/scans/${id}/entries`, { entries: [file('good.txt')] })
  const { body } = await call<Disc>('POST', `/scans/${id}/finish`)
  assert.deepEqual(rowsOf(body.id).map((r) => (r as string[])[0]), ['good.txt'])
})

test('bad targets are refused before anything is sent', async () => {
  assert.equal((await call('POST', '/scans', { name: ' ' })).status, 400)
  assert.equal((await call('POST', '/scans', { name: 'x', kind: 'tape' })).status, 400)
  assert.equal((await call('POST', '/scans', { disc_id: 999999 })).status, 404)
})

test('two scans at once stay apart', async () => {
  const [a, b] = [await start({ name: 'A' }), await start({ name: 'B' })]
  await call('POST', `/scans/${a}/entries`, { entries: [file('a.txt')] })
  await call('POST', `/scans/${b}/entries`, { entries: [file('b.txt')] })
  const discA = (await call<Disc>('POST', `/scans/${a}/finish`)).body
  const discB = (await call<Disc>('POST', `/scans/${b}/finish`)).body
  assert.deepEqual([rowsOf(discA.id).length, rowsOf(discB.id).length], [1, 1])
  assert.equal((rowsOf(discB.id)[0] as string[])[0], 'b.txt')
})

test('a scan under way is gone after the catalog was replaced', async () => {
  const id = await start({ name: 'lost' })
  reopen(() => {})
  assert.equal((await call('POST', `/scans/${id}/entries`, { entries: [file('a.txt')] })).status, 404)
})

test('the last scan is read in pages', async () => {
  const { body: disc } = await sendScan({ name: 'paged' }, [Array.from({ length: 7 }, (_, i) => file(`f${i}.txt`))])
  await sendScan({ name: 'another' }, [[file('other.txt')]])
  type Page = { entries: Entry[]; next: number | null }
  const seen: string[] = []
  let pages = 0
  for (let after: number | null = 0; after !== null; pages++) {
    const { body }: { body: Page } = await call<Page>('GET', `/discs/${disc.id}/scan?after=${after}&limit=3`)
    seen.push(...body.entries.map((e) => e.path))
    after = body.next
  }
  assert.deepEqual(seen.sort(), Array.from({ length: 7 }, (_, i) => `f${i}.txt`))
  assert.equal(pages, 3)
})

test('deleting a source ends its rescan, even when a new source gets the same id', async () => {
  const { body: nas } = await sendScan({ name: 'deleted meanwhile' }, [[file('nas.txt')]])
  const id = await start({ disc_id: nas.id })
  await call('POST', `/scans/${id}/entries`, { entries: [file('nas-new.txt')] })
  await call('DELETE', `/discs/${nas.id}`)
  const { body: other } = await sendScan({ name: 'other' }, [[file('other.txt')]])
  assert.equal(other.id, nas.id)
  assert.equal((await call('POST', `/scans/${id}/finish`)).status, 404)
  assert.deepEqual(rowsOf(other.id).map((r) => (r as string[])[0]), ['other.txt'])
})

// The journal of the temporary tables as a file, deleted while in use, can't be cut short in a folder that Docker on a
// Mac shares: saving a scan failed there with "disk I/O error". scripts/image/check.mjs tries the real thing.
test('temporary tables keep their journal in memory', () => {
  assert.equal(db.pragma('temp.journal_mode', { simple: true }), 'memory')
})
