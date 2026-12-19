import { dir } from './testing.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, test } from 'node:test'
import Database from 'better-sqlite3'
import { api } from './app.js'
import { db, migrate } from './db.js'
import { site } from './site.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

test('the CSV export is named after the product', async () => {
  const res = await api.request('/export.csv')
  await res.text()
  assert.match(res.headers.get('content-disposition')!, /filename="backup-atlas-\d{4}-\d\d-\d\d\.csv"/)
})

// A catalog file as someone could hand it over, with something of their own in it.
function catalogFile(sql: string, upTo?: number) {
  const file = path.join(dir, 'theirs.db')
  fs.rmSync(file, { force: true })
  const theirs = new Database(file)
  migrate(theirs, false, upTo)
  theirs.exec(sql)
  theirs.close()
  return fs.readFileSync(file)
}
const upload = async (body: Buffer, name = 'theirs.db') => {
  const res = await site().request('/api/import', { method: 'POST', headers: { 'X-Where-Is-It': 'import', 'X-File-Name': name }, body: new Uint8Array(body) })
  return { status: res.status, body: (await res.json()) as { id: string; error?: string } }
}

test('a catalog with triggers or views of its own is refused', async () => {
  for (const sql of [
    'CREATE TRIGGER evil AFTER INSERT ON discs BEGIN DELETE FROM entries; END',
    'CREATE VIEW evil AS SELECT * FROM discs',
    // Ours by name, but not by what it does.
    'DROP TRIGGER entries_ai; CREATE TRIGGER entries_ai AFTER INSERT ON entries BEGIN DELETE FROM discs; END',
  ]) {
    const res = await upload(catalogFile(sql))
    assert.equal(res.status, 400, sql)
    assert.match(res.body.error!, /added to it/)
  }
})

test('a catalog from any earlier version is accepted and can be merged', async () => {
  const add = (n: number) => `INSERT INTO discs (id, name) VALUES (1, 'old-${n}'); INSERT INTO entries (disc_id, name, path) VALUES (1, 'a.jpg', 'a.jpg')`
  for (const version of [1, 3, 5, 7]) {
    const res = await upload(catalogFile(add(version), version))
    assert.equal(res.status, 200, res.body.error)
    assert.equal((await call<{ discs: number }>('POST', `/import/${res.body.id}`, { mode: 'merge' })).body.discs, 1)
  }
})

test('a malformed file name is a bad request', async () => {
  assert.equal((await upload(catalogFile(''), '%E0%A4%A')).status, 400)
})

test('the schema of a database is never trusted', () => {
  assert.equal(db.pragma('trusted_schema', { simple: true }), 0)
})

test('imports and deletes are logged', async (t) => {
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  const disc = (await sendScan({ name: 'gone\nsoon' }, [[]])).body
  await call('DELETE', `/discs/${disc.id}`)
  const { id } = (await upload(catalogFile(''))).body
  await call('POST', `/import/${id}`, { mode: 'replace' })
  assert.match(lines[0], /security: source deleted ip=unknown name="gone\\nsoon"$/)
  assert.match(lines[1], /security: catalog uploaded ip=unknown name="theirs\.db"$/)
  assert.match(lines[2], /security: catalog replaced ip=unknown/)
})

test('the app says which version it is: the one of the release', async () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
  assert.match(version, /^[1-9]\d*\.\d+\.\d+(-[\w.]+)?$/)
  assert.equal(((await (await api.request('/backup/info')).json()) as { version: string }).version, version)
})
