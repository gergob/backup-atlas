import { dir } from './testing.js'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { before, test } from 'node:test'

process.env.APP_USERNAME = 'owner'
process.env.APP_PASSWORD = 'correct horse battery'
process.env.SESSION_SECRET = 'test-secret'
process.env.HTTPS_ONLY = 'true'
process.env.BIND = '127.0.0.1'
const { configProblems } = await import('./auth.js')
const { db, migrate } = await import('./db.js')
const { parseSwitch, trustedProxies } = await import('./security.js')
const { site } = await import('./site.js')
const { from } = await import('./testing-api.js')

const script = "document.title = 'x'"
const web = path.join(dir, 'web')
fs.mkdirSync(web)
fs.writeFileSync(path.join(web, 'index.html'), `<html><script>${script}</script><script type="module" src="/a.js"></script></html>`)
const app = site(web)
before(() => migrate(db, false))

const PROXY = '172.18.0.1'
const login = (client: string, password = 'correct horse battery', peer = PROXY) =>
  app.request(
    '/api/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': client },
      body: JSON.stringify({ username: 'owner', password }),
    },
    from(peer),
  )

test('behind the proxy, failures count for the address the proxy saw', async () => {
  // The visitor can send the header too: only the last address is the proxy's own.
  await Promise.all(Array.from({ length: 10 }, (_, i) => login(`10.9.9.${i}, 203.0.113.5`, 'nope')))
  assert.equal((await login('10.9.9.99, 203.0.113.5')).status, 429)
  assert.equal((await login('203.0.113.6')).status, 200)
})

test('someone on the internet who reaches the port directly cannot make up an address', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => login(`198.51.100.${i}`, 'nope', '203.0.113.50')))
  assert.equal((await login('198.51.100.77', undefined, '203.0.113.50')).status, 429)
})

test('an IPv6 network counts as one address', async () => {
  await Promise.all(Array.from({ length: 10 }, (_, i) => login(`2001:db8:1:2::${i + 1}`, 'nope')))
  assert.equal((await login('2001:db8:1:ff3:aaaa::1')).status, 429)
  assert.equal((await login('2001:db8:2::1')).status, 200)
})

test('the cookie is tied to this host and to HTTPS', async () => {
  const cookie = (await login('203.0.113.6')).headers.get('set-cookie')!
  assert.match(cookie, /^__Host-session=/)
  for (const part of ['Secure', 'HttpOnly', 'Path=/', 'SameSite=Lax']) assert.ok(cookie.includes(part), part)
})

test('a list of protocols counts as what the browser used', async () => {
  const status = async (proto: string) => (await app.request('/api/session', { headers: { 'X-Forwarded-Proto': proto } })).status
  assert.equal(await status('https, http'), 200)
  assert.equal(await status('http, https'), 403)
})

test('plain HTTP is refused, except for the health check', async () => {
  assert.equal((await app.request('/')).status, 403)
  assert.equal((await app.request('/api/session')).status, 403)
  assert.equal((await app.request('/api/health')).status, 200)
})

test('every response has the security headers, and the page may run only its own scripts', async () => {
  for (const url of ['/', '/api/session', '/api/nothing']) {
    const { headers } = await app.request(url, { headers: { 'X-Forwarded-Proto': 'https' } })
    const csp = headers.get('content-security-policy')!
    assert.match(csp, /default-src 'self'/)
    assert.match(csp, /frame-ancestors 'none'/)
    assert.match(csp, /media-src 'self' blob:/) // previews of videos are made from the file itself
    const hash = crypto.createHash('sha256').update(script).digest('base64')
    assert.ok(csp.includes(`script-src 'self' 'sha256-${hash}'`), csp)
    assert.equal(headers.get('x-content-type-options'), 'nosniff')
    assert.equal(headers.get('x-frame-options'), 'DENY')
    assert.equal(headers.get('referrer-policy'), 'no-referrer')
    assert.match(headers.get('strict-transport-security')!, /max-age=\d{8}/)
  }
})

test('HTTPS_ONLY is on, off, or a mistake', () => {
  for (const on of ['true', 'TRUE', '1', 'yes', 'on']) assert.equal(parseSwitch(on), true, on)
  for (const off of [undefined, '', 'false', '0', 'no', 'off']) assert.equal(parseSwitch(off), false, off)
  for (const typo of ['ture', 'enabled']) assert.equal(parseSwitch(typo), null, typo)
})

test('only the proxy that was named is believed', () => {
  const named = trustedProxies('192.168.0.7, 10.1.0.0/16', '')!
  assert.deepEqual(['192.168.0.7', '10.1.2.3', '192.168.0.50'].map((a) => named.check(a)), [true, true, false])
  assert.ok(trustedProxies('', '127.0.0.1')!.check('172.18.0.1')) // Docker's own address, for a proxy on this computer
  assert.equal(trustedProxies('', '0.0.0.0'), null)
  assert.equal(trustedProxies('', ''), null)
  assert.equal(trustedProxies('my-proxy', ''), null)
})

test('a weak setup is refused on the internet and only warned about at home', () => {
  const good = { username: 'owner', password: 'correct horse battery', secret: 's', production: true, httpsOnly: true, proxyKnown: true }
  assert.deepEqual(configProblems(good), { fatal: [], warnings: [] })
  for (const weak of [{ password: 'short' }, { secret: '' }]) {
    assert.equal(configProblems({ ...good, ...weak }).fatal.length, 1)
    const home = configProblems({ ...good, ...weak, httpsOnly: false })
    assert.deepEqual([home.fatal.length, home.warnings.length], [0, 1])
  }
  assert.match(configProblems({ ...good, proxyKnown: false }).fatal[0], /BIND=127\.0\.0\.1 .*PROXY_ADDRESS/)
  assert.deepEqual(configProblems({ ...good, httpsOnly: false, proxyKnown: false }).fatal, [])
  assert.match(configProblems({ ...good, httpsOnly: null }).fatal[0], /HTTPS_ONLY must be true or false/)
  assert.equal(configProblems({ ...good, username: '' }).fatal.length, 1)
  assert.equal(configProblems({ ...good, username: '', password: '', httpsOnly: false }).fatal.length, 1)
  assert.equal(configProblems({ ...good, username: '', password: '', production: false }).fatal.length, 1)
  assert.equal(configProblems({ ...good, username: '', password: '', production: false, httpsOnly: false }).fatal.length, 0)
})
