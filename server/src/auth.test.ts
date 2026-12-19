import { dir } from './testing.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, test } from 'node:test'

process.env.APP_USERNAME = 'owner'
process.env.APP_PASSWORD = 'correct horse battery'
process.env.SESSION_SECRET = 'test-secret'
const { api } = await import('./app.js')
const { db, migrate } = await import('./db.js')
const { from } = await import('./testing-api.js')

before(() => migrate(db, false))

const json = { 'Content-Type': 'application/json' }
const login = (ip: string, password = 'correct horse battery', headers = {}) =>
  api.request('/login', { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify({ username: 'owner', password }) }, from(ip))
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]
const discs = async (cookie: string) => (await api.request('/discs', { headers: { cookie } })).status

test('too many wrong passwords lock out only the address they came from', async () => {
  const wrong = await Promise.all(Array.from({ length: 15 }, () => login('203.0.113.5', 'nope')))
  assert.equal(wrong.filter((r) => r.status === 401).length, 10)
  assert.equal(wrong.filter((r) => r.status === 429).length, 5)
  assert.equal((await login('203.0.113.5')).status, 429)
  assert.equal((await login('203.0.113.6')).status, 200)
})

test('without HTTPS_ONLY a forwarded address is not believed', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => login('192.168.0.9', 'nope', { 'X-Forwarded-For': `198.51.100.${i}` })))
  assert.equal((await login('192.168.0.9', undefined, { 'X-Forwarded-For': '198.51.100.99' })).status, 429)
})

test('a large login request is refused without reading it all', async () => {
  const body = JSON.stringify({ username: 'owner', password: 'x'.repeat(10_000) })
  const res = await api.request('/login', { method: 'POST', headers: json, body }, from('203.0.113.7'))
  assert.equal(res.status, 413)
})

test('other requests have a limit too, except those that carry a scan, previews or a catalog', async () => {
  const cookie = cookieOf(await login('203.0.113.8'))
  const body = JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024) })
  const post = (url: string) => api.request(url, { method: 'POST', headers: { ...json, cookie }, body })
  assert.equal((await post('/saved-searches')).status, 413)
  assert.notEqual((await post('/scans/none/entries')).status, 413)
  assert.notEqual((await post('/discs/1/thumbs')).status, 413)
})

test('signing out ends that session, also for a copy of its cookie, and no other', async () => {
  const [mine, other] = [cookieOf(await login('203.0.113.8')), cookieOf(await login('203.0.113.8'))]
  assert.equal(await discs(mine), 200)
  await api.request('/logout', { method: 'POST', headers: { ...json, cookie: mine }, body: '{}' })
  assert.equal(await discs(mine), 401)
  assert.equal(await discs(other), 200)
  // Kept on disk, so a restart doesn't bring it back.
  const id = decodeURIComponent(mine.split('=')[1]).split('.')[0]
  assert.ok(id in JSON.parse(fs.readFileSync(path.join(dir, 'signed-out.json'), 'utf8')))
})

test('logins are logged with their address, never with what was typed', async (t) => {
  const lines: string[] = []
  t.mock.method(console, 'log', (line: string) => lines.push(line))
  await login('203.0.113.20', 'my-typo')
  await login('203.0.113.20')
  assert.match(lines[0], /^\d{4}-\S+Z security: login failed ip=203\.0\.113\.20$/)
  assert.match(lines[1], /security: login ip=203\.0\.113\.20$/)
  assert.doesNotMatch(lines.join(), /my-typo/)
})

test('signing out works when it cannot be written down', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(fs, 'writeFileSync', () => {
    throw new Error('disk full')
  })
  const cookie = cookieOf(await login('203.0.113.30'))
  const res = await api.request('/logout', { method: 'POST', headers: { ...json, cookie }, body: '{}' })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('set-cookie')!, /Max-Age=0/)
  assert.equal(await discs(cookie), 401)
})
