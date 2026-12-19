import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

// Vite lists the licences of the libraries in the JavaScript (licenses.md). It misses the ones that only bring CSS, code
// that was copied in, and a library that doesn't ship its licence text. The texts next to this file are from their repositories.
const here = import.meta.dirname
const read = (file: string) => fs.readFileSync(path.join(here, file), 'utf8')
const extra = () => ({
  'react-remove-scroll-bar': read('react-remove-scroll-bar.txt'),
  'shadcn/ui (the components in src/components/ui)': read('shadcn-ui.txt'),
  tailwindcss: read('../node_modules/tailwindcss/LICENSE'),
  'tw-animate-css': read('../node_modules/tw-animate-css/LICENSE'),
})

export function complete(list: string, texts: Record<string, string>): string {
  const [intro, ...sections] = list.trim().split(/\n+(?=## )/)
  const missing = { ...texts }
  const filled = sections.map((section) => {
    const [heading, ...text] = section.split('\n')
    const name = heading.slice(3).split(' ')[0]
    const own = texts[name]
    delete missing[name]
    if (text.join('').trim()) return section
    if (!own) throw new Error(`No licence text for ${heading.slice(3)}: add it to web/licenses/`)
    return `${heading}\n\n${own.trim()}`
  })
  return [intro, ...filled, ...Object.entries(missing).map(([name, text]) => `## ${name}\n\n${text.trim()}`)].join('\n\n') + '\n'
}

export function licenses(fileName: string): Plugin {
  let file = ''
  return {
    name: 'licenses',
    apply: 'build',
    configResolved(config) {
      file = path.resolve(config.root, config.build.outDir, fileName)
    },
    closeBundle() {
      fs.writeFileSync(file, complete(fs.readFileSync(file, 'utf8'), extra()))
    },
  }
}
