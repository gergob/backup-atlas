import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate } from './db.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const file = (path: string) => ({ path, is_dir: false, size: 1, modified: 1000 })

test('the filter menus count files per kind, on discs and folders alike', async () => {
  await sendScan({ name: 'one' }, [[file('a/1.jpg'), file('a/2.jpg'), file('a/3.mov'), file('a/4.xyz')]])
  await sendScan({ name: 'two', kind: 'folder' }, [[file('b/5.jpg'), file('b/6.pdf')]])
  const { body } = await call<{ kinds: { kind: string; count: number }[] }>('GET', '/search/facets')
  assert.deepEqual(Object.fromEntries(body.kinds.map((k) => [k.kind, k.count])), { photo: 3, video: 1, document: 1, folder: 2 })
})
