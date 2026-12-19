// The licence is said the same way everywhere, and the README works for a stranger.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const root = path.join(import.meta.dirname, '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')

test('MIT, in the licence file, the packages and the image', () => {
  assert.match(read('LICENSE'), /^MIT License\n\nCopyright \(c\) 2026 Gergo Bogdan\n/)
  for (const dir of ['', 'server/', 'web/']) assert.equal(JSON.parse(read(`${dir}package.json`)).license, 'MIT', dir)
  assert.match(read('Dockerfile'), /org\.opencontainers\.image\.licenses="MIT"/)
  assert.match(read('README.md'), /\[MIT\]\(LICENSE\)/)
})

test('the README: its files exist, and it has no issue numbers, which mean nothing in another repository', () => {
  const readme = read('README.md')
  const links = [...readme.matchAll(/\]\(([^)#]+)\)|(?:src|srcset)="([^"]+)"/g)].map((m) => m[1] ?? m[2]).filter((l) => !l.startsWith('http'))
  assert.ok(links.length >= 4)
  for (const link of links) assert.ok(fs.existsSync(path.join(root, link)), link)
  for (const [, anchor] of readme.matchAll(/\]\(#([^)]+)\)/g)) {
    const headings = [...readme.matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\w\s-]/g, '').replace(/ /g, '-'))
    assert.ok(headings.includes(anchor), anchor)
  }
  assert.doesNotMatch(readme, /#\d+\b|\bGreg\b/)
})

test('people read the new name, Backup Atlas, not the old ones', () => {
  const old = /where\s?is\s?it|coldshelf/gi
  // One sentence in the README says why the code has the old name.
  assert.deepEqual(read('README.md').replace(/^The Docker service and some names .*$/m, '').match(old), null)
  assert.equal(JSON.parse(read('package.json')).name, 'backup-atlas')
  for (const file of ['web/index.html', 'web/public/site.webmanifest', ...fs.readdirSync(path.join(root, 'site')).filter((f) => f.endsWith('.html')).map((f) => `site/${f}`)]) {
    assert.ok(read(file).includes('Backup Atlas'), file)
    assert.deepEqual(read(file).replaceAll("'whereisit:theme'", '').match(old), null, file)
  }
})

// For a public repository: the example names are made up, and numbers of issues elsewhere say nothing.
test('no names of people or old issue numbers in the code, the docs and the design pages', () => {
  const files = ['docs', 'server/src', 'web/src', 'scripts', 'site']
    .flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((f) => path.join(dir, f)))
    .filter((f) => /\.(md|html|css|[cm]?[jt]sx?|sh)$/.test(f) && f !== path.join('scripts', path.basename(import.meta.filename)))
  files.push('CLAUDE.md', 'README.md', 'Dockerfile', 'docker-compose.yml', '.env.example')
  assert.ok(files.length > 150)
  const name = /\bgreg\b/i
  const found = []
  for (const file of files) {
    for (const line of read(file).split('\n')) {
      const issue = !file.includes('source') && /(^|[\s(–|])#\d{1,3}(?![\w-])/.test(line.replace(/^#!/, ''))
      const oldName = file.includes('design') && /where is it\b(?! at the time)|whereisit|coldshelf/i.test(line)
      if (issue || name.test(line) || oldName) found.push(`${file}: ${line.trim().slice(0, 100)}`)
    }
  }
  assert.deepEqual(found, [])
})
