// The website's packing: only public files, and nothing goes out with a launch placeholder still on a page.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isPublic, leftovers, pack } from './pack.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-site-'))
after(() => fs.rmSync(dir, { recursive: true, force: true }))
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
  fs.writeFileSync(path.join(dir, file), text)
}

test('the README, the tests and hidden files stay behind', () => {
  assert.deepEqual(['index.html', 'style.css', 'site.js', 'img', 'favicon.svg'].filter(isPublic).length, 5)
  for (const name of ['README.md', 'site.test.mjs', 'pack.test.js', '.DS_Store']) assert.ok(!isPublic(name), name)
})

test('pack copies the public files, folders included, into an emptied folder', () => {
  write('src/index.html', '<p>Hi</p>')
  write('src/img/a.webp', 'x')
  write('src/README.md', 'notes')
  write('src/site.test.mjs', 'test')
  write('out/stale.html', 'old')
  assert.deepEqual(pack(path.join(dir, 'src'), path.join(dir, 'out')), ['img/a.webp', 'index.html'])
  assert.ok(!fs.existsSync(path.join(dir, 'out/stale.html')))
  assert.equal(fs.readFileSync(path.join(dir, 'out/img/a.webp'), 'utf8'), 'x')
})

test('only the placeholders the visitor fills in may stay', () => {
  write('p/index.html', 'image: [YOUR REGISTRY]/x [CHOOSE A PASSWORD] [A LONG RANDOM STRING] cap_drop: [ALL] [YOUR REGISTRY]')
  write('p/privacy.html', 'ask at [REPOSITORY URL]')
  assert.deepEqual(leftovers(path.join(dir, 'p')), ['index.html: [YOUR REGISTRY]', 'privacy.html: [REPOSITORY URL]'])
})

test('the real site: refused while placeholders are left, packed with --draft', () => {
  const script = fileURLToPath(new URL('./pack.mjs', import.meta.url))
  const out = path.join(dir, 'real')
  const left = leftovers(fileURLToPath(new URL('../../site/', import.meta.url)))
  const plain = spawnSync(process.execPath, [script, out], { encoding: 'utf8' })
  assert.equal(plain.status, left.length ? 1 : 0, plain.stderr)
  const draft = spawnSync(process.execPath, [script, out, '--draft'], { encoding: 'utf8' })
  assert.equal(draft.status, 0, draft.stderr)
  for (const file of ['index.html', 'install.html', 'privacy.html', 'roadmap.html', 'site.js', 'style.css', 'fonts/inter-latin.woff2'])
    assert.ok(fs.existsSync(path.join(out, file)), file)
  assert.ok(!fs.existsSync(path.join(out, 'README.md')) && !fs.existsSync(path.join(out, 'site.test.mjs')))
})
