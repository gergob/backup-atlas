// Checks on the website's files: node --test site/site.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'

const dir = import.meta.dirname
const pages = ['index.html', 'install.html', 'privacy.html', 'roadmap.html']
const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8')
const all = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1])
const part = (html, tag) => html.match(new RegExp(`<${tag}[\\s\\S]*</${tag}>`))[0]

// The only scripts: our own Umami, which counts visits, and site.js.
const umami = 'https://stats.backup-atlas.com'
// site.js goes first: it has what Umami calls before sending, and doesn't wait for a slow Umami.
const scripts = `
    <script defer src="site.js"></script>
    <script defer src="${umami}/backup-atlas.js" data-website-id="a0780560-c1c9-4461-8b53-7a240bfe6100" data-domains="backup-atlas.com" data-do-not-track="true" data-before-send="cleanVisit"></script>
  </head>`
const policy = `default-src 'self'; script-src 'self' ${umami}; connect-src 'self' ${umami}; base-uri 'none'; form-action 'none'`

test('no page loads anything from another site, but for the visit counter', () => {
  for (const page of pages) {
    const whole = read(page)
    assert.deepEqual(all(whole, /http-equiv="Content-Security-Policy" content="([^"]*)"/g), [policy], page)
    assert.ok(whole.includes(scripts), page)
    const html = whole.replace(scripts, '')
    assert.doesNotMatch(html, /<script|<iframe| style="|<style| on\w+="|javascript:/i, page)
    for (const url of [...all(html, /\ssrc(?:set)?="([^"]*)"/g), ...all(html, /<link[^>]*\shref="([^"]*)"/g)]) {
      assert.doesNotMatch(url, /^(\w+:|\/\/)/, `${page}: ${url}`)
    }
  }
  assert.doesNotMatch(read('style.css'), /@import|url\(['"]?(\w+:|\/\/)/)
})

test('every link, picture and font is there', () => {
  for (const page of pages) {
    for (const url of all(read(page), /\s(?:src|srcset|href)="([^"]*)"/g)) {
      if (/^(https?|mailto):/.test(url)) continue
      const [file, anchor] = url.split('#')
      const target = file || page
      assert.ok(fs.existsSync(path.join(dir, target)), `${page}: ${url}`)
      if (anchor) assert.ok(read(target).includes(`id="${anchor}"`), `${page}: ${url}`)
    }
  }
  const fonts = all(read('style.css'), /url\(['"]?([^'")]*)/g)
  assert.ok(fonts.length >= 2)
  for (const url of fonts) assert.ok(fs.existsSync(path.join(dir, url)), url)
  for (const licence of ['Inter-OFL.txt', 'JetBrainsMono-OFL.txt']) assert.match(read(`fonts/${licence}`), /SIL OPEN FONT LICENSE/i)
})

test('the header and footer are the same on every page, but for the current page', () => {
  const plain = (html) => html.replaceAll(' aria-current="page"', '').replaceAll('index.html#', '#')
  const home = read('index.html')
  for (const page of pages) {
    const html = read(page)
    for (const tag of ['header', 'footer']) assert.equal(plain(part(html, tag)), plain(part(home, tag)), `${page} ${tag}`)
    const current = all(part(html, 'header'), /href="([^"]*)" aria-current="page"/g)
    assert.deepEqual(current, ['install.html', 'roadmap.html'].filter((p) => p === page), page)
  }
})

test('every page has its own title and description, and one h1', () => {
  const titles = new Set(pages.map((page) => all(read(page), /<title>([^<]*)/g)[0]))
  assert.equal(titles.size, pages.length)
  for (const page of pages) {
    const html = read(page)
    assert.match(html, /<meta name="description" content="[^"]{40,}"/, page)
    assert.equal(all(html, /(<h1)/g).length, 1, page)
  }
})

test('the menu and the home page have every section, in order', () => {
  const home = read('index.html')
  assert.deepEqual(all(home, /<section[^>]* id="([^"]*)"/g), ['top', 'how', 'features', 'planning', 'safety', 'install', 'built', 'faq'])
  const menu = part(home, 'header').match(/<nav[\s\S]*<\/nav>/)[0]
  assert.deepEqual(all(menu, />([^<]+)<\/a>/g), ['Features', 'Backup planning', 'Install guide', 'Data safety', 'FAQ', 'Roadmap'])
  assert.equal(all(home, /(<details )/g).length, 7)
  assert.match(home, /<title>Backup Atlas: search your backups and plan the next one</)
})

test('pictures are light, have a size and a text, and wait until they are scrolled to', () => {
  const home = read('index.html')
  const pictures = all(home, /(<img [^>]*src="img\/[^>]*>)/g)
  assert.ok(pictures.length >= 6)
  for (const img of pictures) {
    assert.match(img, / alt="[^"]{10,}"/, img)
    assert.match(img, / width="\d+" height="\d+"/, img)
  }
  const later = home.slice(home.indexOf('id="how"'))
  for (const img of all(later, /(<img [^>]*src="img\/[^>]*>)/g)) assert.match(img, / loading="lazy"/, img)
  const files = fs.readdirSync(path.join(dir, 'img'))
  for (const file of files) {
    assert.ok(home.includes(`img/${file}`), `${file} is not used`)
    assert.ok(fs.statSync(path.join(dir, 'img', file)).size < 300_000, `${file} is too big`)
  }
})

// The container isn't root: a folder Docker makes itself would be root's, and the app couldn't write to it.
test('the install steps make the data folder before starting, for the right user', () => {
  const install = read('index.html').match(/<section id="install"[\s\S]*?<\/section>/)[0]
  assert.match(install, /    user: "1000:1000"/)
  assert.match(install, /\$ mkdir -p data<\/b>\n<b>\$ docker compose up -d/)
})

test('nothing on the pages that was dropped, and only the placeholders that wait for the launch', () => {
  const known = ['[CHOOSE A PASSWORD]', '[A LONG RANDOM STRING]']
  for (const page of pages) {
    const html = read(page)
    assert.doesNotMatch(html, /\bMVP\b|early release|mailto:/i, page)
    for (const text of all(html, /(\[[A-Z][A-Z ]*\])/g)) assert.ok(known.includes(text) || text === '[ALL]', `${page}: ${text}`)
  }
})

test('the install guide: every section is in its list, and it keeps up with the README and the compose file', () => {
  const guide = read('install.html')
  const repo = (file) => read(`../${file}`)
  const sections = all(guide, /<section id="([^"]*)"/g)
  assert.deepEqual(sections, ['requirements', 'install', 'settings', 'first-disc', 'https', 'updating', 'backup'])
  assert.deepEqual(all(guide.match(/<aside[\s\S]*<\/aside>/)[0], /href="#([^"]*)"/g), sections)
  const settings = all(guide, /<th scope="row"><code>(\w+)<\/code>/g)
  for (const name of all(repo('README.md'), /^\| `(\w+)`/gm)) assert.ok(settings.includes(name), name)
  for (const line of ['user: ', 'read_only: true', 'tmpfs: [/tmp]', 'cap_drop: [ALL]', 'security_opt: ["no-new-privileges:true"]']) {
    assert.ok(repo('docker-compose.yml').includes(line), line)
    for (const page of ['index.html', 'install.html']) assert.ok(read(page).includes(line), `${page}: ${line}`)
  }
  // BIND alone doesn't close the port, and it makes the app believe whoever connects from a private address.
  assert.match(guide, /ports: \["127\.0\.0\.1:3000:3000"\][^<]*(<[^>]*>[^<]*)*BIND: "127/)
  assert.match(guide, /client_max_body_size/)
  assert.match(guide, /\$ mkdir -p data<\/b>\n<b>\$ docker compose up -d/)
})

// Most of the app was written by AI coding agents: the home page says so, and every page's footer links there.
test('the home page says how it is built, and the footer leads there', () => {
  const home = read('index.html')
  const built = home.match(/<section id="built"[\s\S]*?<\/section>/)[0]
  assert.match(built, /AI coding agents \(Claude Code\)/)
  assert.match(built, /review every change/)
  assert.match(home, /<details data-question="ai-built">[\s\S]*?href="#built"/)
  assert.match(part(home, 'footer'), /<a href="#built">Built with AI coding agents<\/a>/)
  assert.match(read('../AI_DISCLOSURE.md'), /Claude Code/)
})

test('the privacy page and the roadmap have their sections', () => {
  const sections = (page) => all(read(page), /<h2>([^<]*)/g)
  assert.deepEqual(sections('privacy.html'), ['The app', 'This website', 'Downloads', 'Questions'])
  const privacy = read('privacy.html')
  assert.match(privacy, /this website counts visits without cookies or anything that identifies you\./)
  assert.match(privacy, /no analytics, [^<]*\(The visit counting below is for this website only\.\)/)
  for (const said of ['Umami', 'no cookies', 'Do Not Track', 'city', 'operating system', 'Install with Docker', 'copying the compose file', 'how far down']) {
    assert.ok(privacy.slice(privacy.indexOf('<h2>This website')).includes(said), said)
  }
  assert.doesNotMatch(privacy, /doesn't track you|loads nothing from other sites/)
  const roadmap = read('roadmap.html')
  assert.deepEqual(sections('roadmap.html'), ['Coming up', 'Done'])
  assert.deepEqual([...new Set(all(roadmap, /<span class="state[^"]*">([^<]*)/g))], ['Next', 'Planned', 'Done'])
  // What is coming is in the plan too.
  const plan = read('../docs/PLAN.md').toLowerCase()
  for (const name of all(roadmap.slice(0, roadmap.indexOf('<h2>Done')), /<h3>([^<]*)/g)) assert.ok(plan.includes(name.toLowerCase()), name)
})

test('links that are counted say which and where', () => {
  const where = (html, at) => {
    const before = html.slice(0, at)
    if (before.includes('<footer')) return 'footer'
    if (!before.includes('</header>')) return before.includes('<nav') && !before.includes('</nav>') ? 'menu' : 'header'
    if (html.indexOf('<section', at) < 0 && !html.slice(at).includes('</section>')) return undefined // after the last one
    return all(before, /<section[^>]* id="([^"]*)"/g).at(-1)
  }
  for (const page of pages) {
    const html = read(page)
    let counted = 0
    for (const link of html.matchAll(/<a [^>]*>/g)) {
      const href = link[0].match(/href="([^"]*)"/)[1]
      const event = { 'install.html': 'install-guide', 'roadmap.html': 'roadmap', '#install': 'install-docker', 'index.html#install': 'install-docker' }[href]
      const inList = page === 'install.html' && href === '#install'
      const name = /^https:\/\/github\.com\//.test(href) ? 'github' : inList ? undefined : event
      assert.equal(link[0].match(/data-umami-event="([^"]*)"/)?.[1], name, `${page}: ${link[0]}`)
      if (!name) continue
      counted++
      const place = link[0].match(/data-umami-event-where="([^"]*)"/)?.[1]
      const spot = where(html, link.index)
      assert.equal(place, spot === 'top' ? 'hero' : (spot ?? page.replace('.html', '')), `${page}: ${link[0]}`)
    }
    assert.ok(counted >= 5, page)
  }
})

test('every question has a short name to count it by', () => {
  const names = all(read('index.html'), /<details data-question="([a-z-]+)">/g)
  assert.equal(new Set(names).size, 7)
})

// Runs site.js against just enough of a page.
async function run(page, { umami = true, slow = false, clipboard = true } = {}) {
  const html = read(page)
  const element = (more = {}) => ({
    listeners: {},
    addEventListener(type, listener) { this.listeners[type] = listener },
    ...more,
  })
  const text = html.match(/<div class="compose">\s*<pre[^>]*><code>([\s\S]*?)<\/code>/)[1].replace(/<[^>]*>/g, '')
  const pre = element({ textContent: text })
  const box = element({ children: [], querySelector: () => pre, append(child) { this.children.push(child) } })
  const questions = all(html, /<details data-question="([^"]*)">/g).map((question) => element({ open: false, dataset: { question } }))
  const headings = all(html, /<section[^>]* id="([^"]*)"/g).map((id) => ({ id }))
  const events = []
  const copied = []
  const timers = new Map()
  let seen
  const loaded = []
  const context = {
    URL,
    location: { href: 'https://site.example/' },
    addEventListener: (type, listener) => type === 'load' && loaded.push(listener),
    document: {
      getElementById: (id) => headings.find((h) => h.id === id) ?? null,
      querySelector: (q) => {
        if (q === '.compose') return box
        const id = q.match(/^#(\w+) h2$/)?.[1]
        return headings.find((h) => h.id === id) ?? null
      },
      querySelectorAll: (q) => (q.includes('details') ? questions : []),
      createElement: () => element(),
    },
    navigator: clipboard ? { clipboard: { writeText: async (t) => void copied.push(t) } } : {},
    IntersectionObserver: class {
      watched = new Set()
      constructor(callback) { seen = (target, isIntersecting) => this.watched.has(target) && callback([{ isIntersecting, target }], this) }
      observe(target) { this.watched.add(target) }
      unobserve(target) { this.watched.delete(target) }
    },
    setTimeout: (run) => { timers.set(timers.size + 1, run); return timers.size },
    clearTimeout: (id) => timers.delete(id),
  }
  context.window = context
  vm.runInNewContext(read('site.js'), context)
  const load = () => {
    if (umami) context.umami = { track: (name, data) => events.push([name, { ...data }]) }
    for (const listener of loaded.splice(0)) listener()
  }
  if (!slow) load()
  const wait = () => { for (const [id, run] of timers) { timers.delete(id); run() } }
  return {
    box, pre, questions, headings, events, copied, load, wait, clean: context.cleanVisit,
    scrollTo: (heading) => seen?.(heading, true),
    scrollPast: (heading) => { seen?.(heading, true); seen?.(heading, false) },
  }
}

test('the copy button copies the compose file alone, and says so', async () => {
  for (const page of ['index.html', 'install.html']) {
    const { box, pre, events, copied } = await run(page)
    const [button] = box.children
    assert.equal(button.textContent, 'Copy')
    await button.listeners.click()
    assert.equal(button.textContent, 'Copied')
    assert.match(copied[0], /^(# docker-compose\.yml\n)?services:\n[\s\S]*security_opt: \[[^\]]*\]\n$/, page)
    assert.doesNotMatch(copied[0], /^\$/m)
    pre.listeners.copy()
    const name = page === 'index.html' ? 'home' : 'install'
    assert.deepEqual(events, [['copy-compose', { page: name, how: 'button' }], ['copy-compose', { page: name, how: 'keys' }]])
  }
  assert.equal((await run('index.html', { clipboard: false })).box.children.length, 0)
})

test('sections and questions are counted, each section once, and only on the home page', async () => {
  const { headings, questions, events, scrollTo, scrollPast, wait } = await run('index.html')
  // A click in the menu scrolls past the headings on the way.
  for (const heading of headings) scrollPast(heading)
  wait()
  assert.deepEqual(events, [])
  for (const heading of [...headings, ...headings]) {
    scrollTo(heading)
    wait()
  }
  assert.deepEqual(events, ['planning', 'safety', 'install', 'faq'].map((section) => ['reach', { section }]))
  events.length = 0
  questions[1].open = true
  questions[1].listeners.toggle()
  questions[1].open = false
  questions[1].listeners.toggle()
  assert.deepEqual(events, [['faq-open', { question: 'copy-files' }]])
  const guide = await run('install.html')
  for (const heading of guide.headings) guide.scrollTo(heading)
  guide.wait()
  assert.deepEqual(guide.events, [])
})

test('without Umami everything works, and site.js keeps and sends nothing itself', async () => {
  const { box, pre, questions, headings, scrollTo, copied, wait } = await run('index.html', { umami: false })
  await box.children[0].listeners.click()
  pre.listeners.copy()
  scrollTo(headings.find((h) => h.id === 'faq'))
  wait()
  questions[0].open = true
  questions[0].listeners.toggle()
  assert.equal(copied.length, 1)
  assert.doesNotMatch(read('site.js'), /cookie|Storage|fetch|XMLHttp|sendBeacon|innerHTML|https?:/)
})

test('while Umami is still loading, the button is there and nothing is lost', async () => {
  const { box, events, load } = await run('index.html', { slow: true })
  await box.children[0].listeners.click()
  assert.deepEqual(events, [])
  load()
  assert.deepEqual(events, [['copy-compose', { page: 'home', how: 'button' }]])
})

test('what is sent leaves out the language and everything in an address that could point at a person', async () => {
  const { clean } = await run('index.html')
  const sent = (url, referrer) => ({ ...clean('event', { url, referrer, language: 'en-US', screen: '1x1' }) })
  assert.deepEqual(sent('https://site.example/?fbclid=abc&utm_source=reddit&utm_content=selfhosted&email=a%40b.c#faq', 'https://other.example/page?user=1#x'), {
    url: 'https://site.example/?utm_source=reddit&utm_content=selfhosted#faq', referrer: 'https://other.example/page', screen: '1x1',
  })
  // From page to page Umami gives the path alone, and nothing for a typed address.
  assert.equal(sent('https://site.example/', '/install.html?gclid=1').referrer, 'https://site.example/install.html')
  assert.equal(sent('https://site.example/', '').referrer, '')
})
