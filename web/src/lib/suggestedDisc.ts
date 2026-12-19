import type { DiscPage, DiscRow, ListedFile } from '@/lib/api'
import { formatBytes, formatDay, plural } from '@/lib/format'
import type { groupDiscs } from '@/lib/plans'
import { listNames } from '@/lib/planStatus'

// Wording for the suggested discs and the page of one, and the list to take to the burning tool.

const TITLE_NAMES = 3

export const discTitle = (number: number, parts: DiscPage['parts']) =>
  `Disc ${number}: ${listNames(parts.slice(0, TITLE_NAMES).map((p) => p.name), parts.length)}`

// The prefix ends with the kind of slash to use. The server writes the CSV the same way.
export const fullPath = (prefix: string, path: string) => prefix + (prefix.endsWith('\\') ? path.replaceAll('/', '\\') : path)

// One path per line: the folders to take whole, and each file where only some of a folder go.
export const pathsToCopy = ({ prefix, rows }: Pick<DiscPage, 'prefix' | 'rows'>) =>
  rows
    .flatMap((r) => (r.list ? r.list.map(({ name }) => (r.path ? `${r.path}/${name}` : name)) : [r.path]))
    .map((path) => fullPath(prefix, path))
    .join('\n')

export function rowNote({ list, files, of, rest = [] }: DiscRow): string | null {
  if (!list) return null
  const others = of! - files
  if (!others) return files === 1 ? 'only the file directly in it' : `only the ${files.toLocaleString()} files directly in it`
  const part = `${files.toLocaleString()} of the ${of!.toLocaleString()} files in it`
  const planned = rest.reduce((t, r) => t + r.files, 0)
  if (!planned) return part
  const discs =
    rest.length === 1 ? `Disc ${rest[0].disc}` : rest.length < 4 ? `Discs ${listNames(rest.map((r) => String(r.disc)), rest.length)}` : `${rest.length} other discs`
  const who = planned < others ? `${planned.toLocaleString()} more` : others === 1 ? 'the other one' : `the other ${others.toLocaleString()}`
  return `${part}, ${who} ${planned === 1 ? 'goes' : 'go'} on ${discs}`
}

// Under a folder of which only some files go along: all of a few, or the first ones.
const A_FEW = 8
const FIRST = 5
export const firstFiles = (list: ListedFile[]) => (list.length > A_FEW ? list.slice(0, FIRST) : list)

export const fileDate = (f: ListedFile) => (f.modified === null ? '' : formatDay(f.modified))

export function matching(list: ListedFile[], text: string): ListedFile[] {
  const fold = (name: string) => name.normalize('NFC').toLowerCase() // a Mac stores accents apart from their letter
  const part = fold(text.trim())
  return part ? list.filter((f) => fold(f.name).includes(part)) : list
}

// Under a suggested disc, or the discs that one set fills.
export function groupNotes({ discs }: ReturnType<typeof groupDiscs>[number], capacity: number): string[] {
  const [disc] = discs
  if (discs.length > 1) return ['bigger than a disc, so it’s split between folders where possible']
  const continuing = disc.parts.filter((p) => p.continues).map((p) => p.name)
  const notes: string[] = []
  if (disc.left_for) notes.push(`${formatBytes(capacity - disc.bytes)} left free so ${disc.left_for} is not split`)
  if (continuing.length) notes.push(`${continuing.join(', ')} ${continuing.length === 1 ? 'continues' : 'continue'} on a later disc`)
  return notes
}

// What the card over a disc's bar says: its sets, and the space used and free. For discs that one set
// fills: the set over all of them, and the space on average.
export function discCard({ label, discs }: ReturnType<typeof groupDiscs>[number], capacity: number) {
  const [disc] = discs
  const several = discs.length > 1
  const sum = (list: { files: number; bytes: number }[]) => list.reduce((t, x) => ({ files: t.files + x.files, bytes: t.bytes + x.bytes }), { files: 0, bytes: 0 })
  const listed = sum(disc.parts)
  const hidden = disc.set_count - disc.parts.length
  const used = Math.round(sum(discs).bytes / discs.length)
  return {
    title: label,
    several,
    used,
    free: capacity - used,
    sets: several
      ? [{ path: disc.parts[0].path, name: `${disc.parts[0].name}, on ${plural(discs.length, 'disc')}`, ...sum(discs) }]
      : disc.parts.map((p) => ({ path: p.path, name: p.whole ? p.name : `${p.name}, part`, files: p.files, bytes: p.bytes })),
    smaller: hidden > 0 ? { count: hidden, files: disc.files - listed.files, bytes: disc.bytes - listed.bytes } : null,
  }
}

// Dragged side by side onto a disc, things of the same name would mix or replace each other. The first
// such name, and a folder it's in, which keeps it apart when it's made on the disc first.
export function clashOf(rows: DiscRow[]): { name: string; folder: string } | null {
  const seen = new Map<string, { name: string; folder: string }>()
  for (const r of rows) {
    const cut = r.path.lastIndexOf('/')
    const folder = r.list ? r.path : r.path.slice(0, Math.max(0, cut))
    for (const name of r.list?.map((f) => f.name) ?? [r.path.slice(cut + 1)]) {
      const key = name.toLowerCase()
      const other = seen.get(key)
      if (!other) seen.set(key, { name, folder })
      else return other.folder ? other : { name, folder }
    }
  }
  return null
}

// A folder of which only files go along. At the top of a disc a lone file can't be recognised later, so
// the folder has to be made there for them.
export const looseFolder = (rows: DiscRow[]): string | null => rows.find((r) => r.list && r.path)?.path ?? null

// The printed inserts of a disc case. Sizes in mm, the usual ones that ready-cut insert paper has too.
export type CaseKind = 'cd' | 'cd-compact' | 'dvd'
export const CASES: Record<CaseKind, { title: string; text: string }> = {
  cd: { title: 'CD case', text: 'Front 12 × 12 cm and back 15.1 × 11.8 cm, on one page' },
  'cd-compact': { title: 'CD case, back in two columns', text: 'The same, with smaller text on the back so more folders fit' },
  dvd: { title: 'DVD case', text: 'One cover around the case, 27.3 × 18.3 cm, landscape' },
}

// What fits on so many lines: when it's not all, the last line says how many more there are.
export function fitList<T>(items: T[], lines: number): { shown: T[]; more: number } {
  if (items.length <= lines) return { shown: items, more: 0 }
  const shown = items.slice(0, Math.max(0, lines - 1))
  return { shown, more: items.length - shown.length }
}
