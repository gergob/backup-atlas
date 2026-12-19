import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate } from './db.js'
import type { Entry } from './entries.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const file = (path: string, more = {}) => ({ path, is_dir: false, size: 1, modified: 1000, ...more })

test('a folder listing says how many items each folder and ZIP holds', async () => {
  const { body: disc } = await sendScan({ name: 'counts' }, [
    [file('a/1.txt'), file('a/2.txt'), file('a/b/3.txt'), { path: 'empty', is_dir: true }, file('z.zip', { is_archive: true }), file('z.zip/in.txt'), file('top.txt')],
  ])
  const { body } = await call<Entry[]>('GET', `/discs/${disc.id}/entries`)
  assert.deepEqual(body.map((e) => [e.name, e.items]), [['a', 3], ['empty', 0], ['top.txt', null], ['z.zip', 1]])
})
