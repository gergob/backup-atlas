// Tries an image the way someone who follows the install guide uses it: the guide's own compose file, an empty folder
// and the made-up catalog of the website's pictures. Never touches data/ or another container.
//   node scripts/image/check.mjs <image> [linux/amd64 | linux/arm64] [older image to update from]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SOURCES } from '../site-pictures/sample.mjs'

const [image, platform = '', older] = process.argv.slice(2)
if (!image) throw new Error('Which image?')
const PORT = 3178
const USER = { username: 'you', password: 'made-up-$password-for-the-check' }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-image-'))
const run = (command, ...args) => execFileSync(command, args, { encoding: 'utf8', cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 })
const compose = (...args) => run('docker', 'compose', '-p', 'atlas-image-check', ...args)
const ok = (text) => console.log(`  ✓ ${text}`)

// ---- What is in it: the built app, and nothing of the repository or of a catalog.
const inside = (...command) => run('docker', 'run', '--rm', '--network', 'none', '--user', 'root', ...(platform ? ['--platform', platform] : []), '--entrypoint', command[0], image, ...command.slice(1))
const version = JSON.parse(inside('cat', '/app/server/package.json')).version
{
  const files = inside('find', '/app', '-path', '/app/server/node_modules', '-prune', '-o', '-type', 'f', '-print').trim().split('\n')
  const expected = /^\/app\/(LICENSE|server\/(dist\/index\.js|package\.json)|web\/(index\.html|licenses\.md|site\.webmanifest|[\w-]+\.(svg|png|ico)|assets\/[\w.-]+\.(js|css|woff2)))$/
  assert.deepEqual(files.filter((f) => !expected.test(f)), [], 'files that have no business in the image')
  assert.equal(inside('find', '/', '-xdev', '-not', '-path', '/proc/*', '(', '-name', '.env*', '-o', '-name', '*.db', '-o', '-name', '.git', '-o', '-name', '*.dc.html', ')', '-not', '-path', '/app/server/node_modules/*', '-print'), '')
  assert.match(inside('cat', '/app/LICENSE'), /^MIT License/)
  const notices = inside('cat', '/app/web/licenses.md').split(/\n(?=## )/).slice(1)
  for (const name of ['react-dom', 'react-remove-scroll-bar', 'lucide-react', 'shadcn/ui', 'tailwindcss', 'tw-animate-css']) {
    assert.ok(notices.some((n) => n.startsWith(`## ${name} `) || n.startsWith(`## ${name}\n`)), `no licence of ${name}`)
  }
  assert.deepEqual(notices.filter((n) => n.length < 300 || !/copyright/i.test(n)).map((n) => n.split('\n')[0]), [], 'licences without their text')
  assert.equal(inside('find', '/data', '-mindepth', '1'), '')
  // --platform needs Docker 28.1 or newer (GitHub's runners are older); without it there is only the one that was loaded.
  const inspect = (...more) => JSON.parse(run('docker', 'image', 'inspect', image, ...more))[0].Config
  let config
  try {
    config = inspect(...(platform ? ['--platform', platform] : []))
  } catch (error) {
    if (!platform || !/unknown flag: --platform/.test(error.stderr)) throw error
    config = inspect()
  }
  assert.deepEqual(config.Env.map((e) => e.split('=')[0]).sort(), ['DATA_DIR', 'NODE_ENV', 'NODE_VERSION', 'PATH', 'PORT', 'SQLITE_TMPDIR', 'WEB_DIR', 'YARN_VERSION'])
  assert.equal(config.User, 'node')
  assert.ok(config.Healthcheck, 'no health check')
  assert.equal(config.Labels['org.opencontainers.image.title'], 'Backup Atlas')
  const machine = inside('uname', '-m').trim()
  if (platform) assert.equal(machine, platform.endsWith('amd64') ? 'x86_64' : 'aarch64')
  ok(`${files.length} files, only the built app; version ${version} on ${machine}`)
}

// ---- The install guide's compose file, with this image.
const guide = fs.readFileSync(path.join(import.meta.dirname, '../../site/install.html'), 'utf8')
const file = guide.match(/<pre[^>]*aria-label="docker-compose.yml"[^>]*>([\s\S]*?)<\/pre>/)[1].replace(/<[^>]+>/g, '')
// The image the guide names, such as ghcr.io/someone/backup-atlas:latest: this one takes its place.
const named = file.match(/^ {4}image: (\S+\/backup-atlas:latest)$/m)?.[1]
assert.ok(named, "the guide's compose file names no backup-atlas image")
function use(which, { https = false } = {}) {
  const swap = {
    [named]: `${which}\n    pull_policy: never${platform ? `\n    platform: ${platform}` : ''}`,
    '"3000:3000"': `"127.0.0.1:${PORT}:3000"`,
    '[CHOOSE A PASSWORD]': USER.password.replaceAll('$', () => '$$'), // "$$" in the file, as the guide says
    '[A LONG RANDOM STRING]': 'made-up-secret-for-the-check',
    ...(process.getuid?.() > 0 && os.platform() === 'linux' ? { '"1000:1000"': `"${process.getuid()}:${process.getgid()}"` } : {}),
    ...(https ? { '    environment:\n': '    environment:\n      HTTPS_ONLY: "true"\n      BIND: "127.0.0.1"\n' } : {}),
  }
  let text = file
  for (const [from, to] of Object.entries(swap)) {
    assert.ok(text.includes(from), `the guide's compose file has no ${from}`)
    text = text.replace(from, () => to)
  }
  fs.writeFileSync(path.join(dir, 'docker-compose.yml'), `${text}\n`)
  compose('up', '-d')
}

const base = `http://127.0.0.1:${PORT}`
let cookie = ''
async function call(method, url, body, headers = { 'Content-Type': 'application/json' }) {
  const res = await fetch(base + url, { method, headers: { ...headers, cookie }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)) })
  if (!res.ok) throw new Error(`${method} ${url}: ${res.status} ${await res.text()}`)
  if (url.endsWith('/login')) cookie = res.headers.get('set-cookie').split(';')[0]
  return res.headers.get('content-type')?.includes('json') ? res.json() : Buffer.from(await res.arrayBuffer())
}
async function healthy() {
  for (let i = 0; i < 120; i++) {
    const state = JSON.parse(run('docker', 'inspect', compose('ps', '-q').trim()))[0].State
    if (state.Health ? state.Health.Status === 'healthy' : await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return
    await new Promise((done) => setTimeout(done, 500))
  }
  throw new Error('it never became healthy')
}
// What the catalog holds, to compare before and after.
async function contents() {
  const discs = (await call('GET', '/api/discs')).map(({ id, name, file_count, total_bytes }) => ({ id, name, file_count, total_bytes }))
  const found = await call('GET', '/api/search?q=IMG_41')
  return { discs, found: found.total, previews: (await call('GET', '/api/backup/info')).previews_size }
}

try {
  fs.mkdirSync(path.join(dir, 'data'))
  use(older ?? image)
  await healthy()
  assert.equal((await fetch(`${base}/api/discs`)).status, 401)
  await call('POST', '/api/login', USER)
  assert.match(String(await call('GET', '/')), /<title>Backup Atlas/)
  ok('starts, is healthy and lets only the owner in')

  const picture = Buffer.from('RIFF\0\0\0\0WEBPmade-up').toString('base64')
  for (const { entries, ...source } of SOURCES) {
    const { id } = await call('POST', '/api/scans', source)
    await call('POST', `/api/scans/${id}/entries`, { entries })
    const disc = await call('POST', `/api/scans/${id}/finish`, {})
    const items = entries.filter((e) => e.path.includes('IMG_')).slice(0, 50).map((e) => ({ path: e.path, data: picture, width: 320, height: 240 }))
    if (items.length) await call('POST', `/api/discs/${disc.id}/thumbs`, { items })
  }
  const before = await contents()
  assert.ok(before.discs.length === SOURCES.length && before.found > 0 && before.previews > 0)
  ok(`${before.discs.length} discs added with previews, ${before.found} files found by name`)

  if (older) {
    use(image)
    await healthy()
    assert.deepEqual(await contents(), before)
    ok(`updated from ${older}: the same catalog, still signed in`)
  }
  assert.equal((await call('GET', '/api/backup/info')).version, version)

  compose('restart')
  await healthy()
  assert.deepEqual(await contents(), before)
  ok('a restart keeps the catalog and the login')

  const backup = await call('GET', '/api/backup')
  assert.equal(backup.toString('latin1', 0, 15), 'SQLite format 3')
  for (const { id } of before.discs) await call('DELETE', `/api/discs/${id}`, {})
  assert.equal((await call('GET', '/api/discs')).length, 0)
  const upload = await call('POST', '/api/import', backup, { 'X-Where-Is-It': 'import', 'X-File-Name': 'backup.db' })
  await call('POST', `/api/import/${upload.id}`, { mode: 'replace' })
  assert.deepEqual(await contents(), before)
  ok('a backup brings back a deleted catalog')

  use(image, { https: true })
  await healthy()
  assert.equal((await fetch(`${base}/api/session`)).status, 403)
  ok('with HTTPS_ONLY it is healthy and refuses plain HTTP')
} catch (e) {
  try { console.error(compose('logs', '--tail', '30')) } catch { /* it never started */ }
  throw e
} finally {
  try { compose('down', '-v') } catch { /* it never started */ }
  fs.rmSync(dir, { recursive: true, force: true })
}
