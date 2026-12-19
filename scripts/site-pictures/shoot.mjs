// Takes the website's pictures (site/img/): starts the built app on an empty catalog of its own, fills it with the
// made-up one in sample.mjs and photographs it in Chrome. Never touches data/.
//   npm run site:pictures        (CHROME=/path/to/chrome when it isn't in the usual place)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { drawPreviews, OFFSITE, PLAN, SEARCHES, SOURCES } from './sample.mjs'

const root = path.join(import.meta.dirname, '../..')
const out = path.join(root, 'site/img')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-pictures-'))
const [PORT, DEBUG] = [3177, 9377]
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(what, check) {
  for (let i = 0; i < 80; i++) {
    const value = await check().catch(() => null)
    if (problem) throw problem
    if (value) return value
    await wait(150)
  }
  throw new Error(`Gave up waiting for ${what}`)
}

// Started programs, to stop them all whatever happens. One that can't start fails the run instead of crashing it.
const started = []
let problem = null
function start(command, args, options) {
  const child = spawn(command, args, options)
  child.on('error', (e) => (problem = e))
  child.on('exit', (code) => (problem ??= new Error(`${command} stopped (${code})`)))
  started.push(child)
  return child
}

// Without a username the server runs without login; it answers only on this computer.
const { APP_USERNAME, APP_PASSWORD, SESSION_SECRET, HTTPS_ONLY, ...env } = process.env
start('node', ['server/dist/index.js'], {
  cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { ...env, PORT, LISTEN_ADDRESS: '127.0.0.1', DATA_DIR: path.join(dir, 'data'), WEB_DIR: path.join(root, 'web/dist') },
})
start(CHROME, ['--headless', `--user-data-dir=${dir}/chrome`, `--remote-debugging-port=${DEBUG}`, '--hide-scrollbars', '--lang=en-US', 'about:blank'], { stdio: 'ignore' })

try {
  const api = `http://localhost:${PORT}/api`
  const call = async (method, url, body) => {
    const res = await fetch(api + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    if (!res.ok) throw new Error(`${method} ${url}: ${await res.text()}`)
    return res.headers.get('content-type')?.includes('json') ? res.json() : res.arrayBuffer()
  }
  await until('the server', () => fetch(`${api}/health`).then((r) => r.ok))
  if ((await call('GET', '/discs')).length) throw new Error('This catalog is not empty: another server is on the port')

  const tab = await until('Chrome', () => fetch(`http://127.0.0.1:${DEBUG}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')))
  const socket = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((done) => (socket.onopen = done))
  const waiting = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    waiting.get(message.id)?.(message)
  }
  let last = 0
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      waiting.set(++last, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)))
      socket.send(JSON.stringify({ id: last, method, params }))
    })
  const run = async (code) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'failed in the page')
    return result.value
  }

  // ---- The catalog
  const SCENES = 60
  const albums = SOURCES.find((s) => s.name === 'Music FLAC').entries.filter((e) => e.meta?.track === 1)
  const previews = await run(`return (${drawPreviews})(${SCENES}, ${albums.length})`)
  const ids = {}
  for (const { entries, ...source } of SOURCES) {
    const scan = await call('POST', '/scans', source)
    await call('POST', `/scans/${scan.id}/entries`, { entries })
    const disc = await call('POST', `/scans/${scan.id}/finish`, {})
    ids[disc.name] = disc.id
    console.log(`${disc.name}: ${disc.file_count} files, ${(disc.total_bytes / 1e9).toFixed(1)} GB`)
    // The same picture for every copy of a file.
    const items = entries.flatMap((e) => {
      const number = Number(e.path.match(/(?:IMG_|DSC0)(\d+)/)?.[1])
      if (number) return [{ path: e.path, data: previews.scenes[(number * 7) % SCENES], width: 320, height: 240 }]
      const album = e.meta?.track === 1 ? albums.findIndex((a) => a.meta.album === e.meta.album) : -1
      return album < 0 ? [] : [{ path: e.path, data: previews.covers[album], width: 320, height: 320 }]
    })
    for (let i = 0; i < items.length; i += 500) await call('POST', `/discs/${disc.id}/thumbs`, { items: items.slice(i, i + 500) })
  }
  for (const search of SEARCHES) await call('POST', '/saved-searches', search)
  const media = (await call('GET', '/media-profiles')).find((m) => m.label.startsWith('M-DISC'))
  const plan = await call('POST', '/plans', { ...PLAN, source_id: ids['Home NAS'], media_id: media.id })
  await call('POST', `/plans/${plan.id}/discs`, { disc_ids: [...OFFSITE, 'Music FLAC'].map((name) => ids[name]) })
  await call('PATCH', `/plans/${plan.id}/discs`, { disc_ids: OFFSITE.map((name) => ids[name]), offsite_at: '2026-11-29', location: 'Bank deposit box' })
  await call('GET', '/backup') // so it isn't "never backed up"

  // ---- The pictures
  const resize = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 640 })
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] })
  const open = async (url, width, height) => {
    await resize(width, height)
    await send('Page.navigate', { url: `http://localhost:${PORT}${url}` })
    await wait(1800)
  }
  const tap = async (text, double = false) => {
    const found = await run(`
      const all = [...document.querySelectorAll('button, a, tr, [role=treeitem], [role=row], [role=gridcell], [role=option], [role=radio]')].filter((e) => e.offsetParent)
      const name = (e) => (e.getAttribute('aria-label') || e.textContent).trim()
      const find = (list) => list.find((e) => name(e) === ${JSON.stringify(text)}) ?? list.find((e) => name(e).startsWith(${JSON.stringify(text)}))
      const hit = find(all.filter((e) => e.closest('main'))) ?? find(all) // the page before the sidebar
      if (!hit) return all.map(name).join(' | ').slice(0, 1500)
      hit.click()
      if (${double}) hit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      return true`)
    if (found !== true) throw new Error(`No "${text}" to click, only: ${found}`)
    await wait(900)
  }
  // `left` cuts off the sidebar (300 px), `top` the header (60 px).
  const shoot = async (name, width, height, { left = 0, top = 0 } = {}) => {
    const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 82, clip: { x: left, y: top, width: width - left, height: height - top, scale: 1 } })
    const file = Buffer.from(data, 'base64')
    fs.writeFileSync(path.join(out, `${name}.webp`), file)
    console.log(`${name}.webp: ${(width - left) * 2}×${(height - top) * 2}, ${Math.round(file.length / 1000)} KB`)
  }
  fs.mkdirSync(out, { recursive: true })
  const summer = `kind=photo&camera=iPhone+15+Pro&sort=taken&taken_from=${new Date(2024, 5, 1).getTime()}&taken_to=${new Date(2024, 8, 1).getTime() - 1}`
  const SHOTS = {
    'hero-desktop': async (name) => {
      await open('/', 1440, 900)
      await tap('Photos 2024')
      for (const folder of ['Phone', '2024-summer']) await tap(folder, true)
      for (const text of ['Grid', 'IMG_4104.HEIC']) await tap(text)
      await shoot(name, 1440, 900, { top: 60 })
    },
    'feature-backup-copies': async (name) => {
      await open('/?view=copies', 1140, 586)
      await shoot(name, 1140, 586, { left: 300, top: 60 })
    },
    'feature-photo-search': async (name) => {
      await open(`/?${summer}`, 1140, 586)
      await shoot(name, 1140, 586, { left: 300, top: 60 })
    },
    'feature-albums': async (name) => {
      await open('/', 1400, 748)
      for (const text of ['Music FLAC', 'Grid']) await tap(text)
      await shoot(name, 1400, 748, { left: 300, top: 60 })
    },
    'feature-backup-plan': async (name) => {
      await open(`/?view=status&plan=${plan.id}`, 1440, 860)
      await shoot(name, 1440, 860, { left: 300, top: 60 })
    },
    'phone-grid': async (name) => {
      await open('/', 390, 844)
      for (const text of ['Photos 2024', 'Phone', '2024-summer', 'Grid']) await tap(text)
      await shoot(name, 390, 844)
    },
    'phone-copies': async (name) => {
      await open('/?view=copies', 390, 844)
      await shoot(name, 390, 844)
    },
    'phone-photo-search': async (name) => {
      await open(`/?${summer}`, 390, 844)
      await shoot(name, 390, 844)
    },
    'phone-shelf': async (name) => {
      await open('/', 390, 844)
      for (const text of ['Music FLAC', 'Grid']) await tap(text)
      await shoot(name, 390, 844)
    },
    'phone-plan': async (name) => {
      await open(`/?view=plan&plan=${plan.id}`, 390, 844)
      await shoot(name, 390, 844)
    },
  }
  const wanted = process.argv.slice(2)
  for (const [name, take] of Object.entries(SHOTS)) {
    if (wanted.length && !wanted.includes(name)) continue
    await take(name).catch((e) => {
      console.error(`${name}: ${e.message}`)
      process.exitCode = 1
    })
  }
  socket.close()
} finally {
  // `pid` is missing when it never started.
  await Promise.all(started.filter((c) => c.pid && c.exitCode === null && c.signalCode === null).map((c) => new Promise((done) => c.once('exit', done) && c.kill())))
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
