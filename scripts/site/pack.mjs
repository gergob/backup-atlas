// Packs the public website into one folder, ready to copy to the server that serves it (docs/site-hosting.md).
//   node scripts/site/pack.mjs [folder] [--draft]
// Leaves out what isn't part of the website (README.md, the tests), and refuses while a page still has a
// placeholder that waits for the launch, unless --draft (to look at it somewhere private first).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

// Placeholders the visitor fills in themselves (the compose file) stay; every other one must be gone.
export const KEPT = ['[CHOOSE A PASSWORD]', '[A LONG RANDOM STRING]', '[ALL]']

export const isPublic = (name) => name !== 'README.md' && !/\.test\.m?js$/.test(name) && !name.startsWith('.')

// The launch placeholders left on the pages in `dir`, as "page: [TEXT]".
export function leftovers(dir) {
  const found = []
  for (const page of fs.readdirSync(dir).filter((n) => n.endsWith('.html')).sort()) {
    for (const [text] of fs.readFileSync(path.join(dir, page), 'utf8').matchAll(/\[[A-Z][A-Z ]*\]/g)) {
      if (!KEPT.includes(text) && !found.includes(`${page}: ${text}`)) found.push(`${page}: ${text}`)
    }
  }
  return found
}

// Copies the public files of `from` into `to`, which is emptied first. Returns the files copied.
export function pack(from, to) {
  fs.rmSync(to, { recursive: true, force: true })
  const copied = []
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
      if (!isPublic(entry.name)) continue
      const file = path.join(rel, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile()) {
        fs.mkdirSync(path.join(to, rel), { recursive: true })
        fs.copyFileSync(path.join(from, file), path.join(to, file))
        copied.push(file)
      }
    }
  }
  walk('')
  return copied.sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const draft = args.includes('--draft')
  const out = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(root, 'site-dist'))
  const site = path.join(root, 'site')
  if (out === site || site.startsWith(out + path.sep)) {
    console.error(`Won't pack into ${out}: it holds the site itself.`)
    process.exit(1)
  }
  const left = leftovers(site)
  if (left.length && !draft) {
    console.error(`Not ready to go online: these placeholders are still on the pages.\n  ${left.join('\n  ')}`)
    console.error('Fill them in, or pack with --draft to look at it somewhere private first.')
    process.exit(1)
  }
  const files = pack(site, out)
  console.log(`${files.length} files in ${out}${left.length ? ` (draft: ${left.length} placeholders left)` : ''}`)
  const shown = path.relative(process.cwd(), out)
  console.log(`Copy them with: rsync -av --delete ${shown && !shown.startsWith('..') ? shown : out}/ you@server:/srv/backup-atlas/`)
}
