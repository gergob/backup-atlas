import { db, entriesVersion } from './db.js'
import { getDisc } from './discs.js'

// Backup sets: which files of a source belong together. Worked out from the plan's rules over the
// source's folders, never stored; only what the admin decided about a set is (its name, closed,
// confirmed). See docs/design/backup-planning.md.

export type Rule = {
  id: number
  path: string // a folder in the source, '' for its root
  mode: 'each' | 'one' // every folder directly inside is a set, or the folder itself is one
  name: string
  split: 'whole' | 'may_split'
  when_closed: boolean // leave sets out of suggestions until they're closed
}

// What was decided about a set. `origin` says where the set comes from: a rule, or a folder no rule
// covers that was made a set, whole ('folder') or only the files directly in it ('loose'). The same
// path can hold either, depending on the rules, so a decision about loose files never applies to the
// whole folder. Only loose files are ever skipped here; a skipped folder is in the plan's skip list.
export type SetRow = {
  path: string
  name: string // '' for the usual name
  origin: 'rule' | 'folder' | 'loose'
  state: 'active' | 'closed' | 'skipped'
}

export type Counts = { files: number; bytes: number }
// `loose`: only the files directly in the folder, because folders below it belong elsewhere.
export type WaitingSet = Counts & { path: string; loose: boolean; name: string; rule_id: number | null }
export type BackupSet = WaitingSet & { split: Rule['split']; state: 'active' | 'closed'; planned: boolean }

export type SetsReport = Counts & { // everything that isn't skipped
  sets: BackupSet[]
  waiting: WaitingSet[] // new folders, in no set until confirmed
  skipped: (Counts & { path: string })[] // skipped loose files; skipped folders are in the plan's skip list
}

// The sets, and which files are in them, for working out what discs cover.
export type WorkedOut = {
  report: SetsReport
  setOfFolder: Map<number, string> // folder id (0 for the root) to the path of the set its files are in
  folders: Folder[] // that aren't skipped, in path order
  skippedFiles: Set<number> // by pattern or path; files in skipped folders aren't listed
}

// Discs store files in 2 KB sectors.
export const SECTOR = 2048

type Folder = Counts & { id: number; path: string; parent: Folder | null; skipped: boolean; oldest: number | null } // oldest: by `modified`, of its own files

export const isInside = (path: string, folder: string) => folder === '' || path === folder || path.startsWith(`${folder}/`)
const collator = new Intl.Collator(undefined, { numeric: true }) // much faster than localeCompare
const lastName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

// Skip patterns are names with * and ? ("*.tmp"), matched against every file and folder name in any
// case, or an exact path from the source's root ("/Scratch"). Written for SQL's LIKE.
const likeName = (pattern: string) => pattern.replace(/[\\%_]/g, '\\$&').replaceAll('*', '%').replaceAll('?', '_')

// Counting reads every file of the source, so the last few results are kept until its next scan.
const MAX_COUNTED = 8
type Counted = { folders: Folder[]; skippedFiles: Set<number> }
const counted = new Map<string, { version: number; result: Counted }>()

function foldersOf(sourceId: number, skip: string[]): Counted {
  const key = JSON.stringify([sourceId, skip])
  const version = entriesVersion(sourceId)
  const last = counted.get(key)
  const result = last?.version === version ? last.result : readFolders(sourceId, skip)
  counted.delete(key) // the most recently used go last
  counted.set(key, { version, result })
  if (counted.size > MAX_COUNTED) counted.delete(counted.keys().next().value!)
  return result
}

// The folders the plan leaves out, by id.
export const skippedFolders = (sourceId: number, skip: string[]) =>
  new Set(foldersOf(sourceId, skip).folders.filter((f) => [...upwards(f)].some((up) => up.skipped)).map((f) => f.id))

function readFolders(sourceId: number, skip: string[]): Counted {
  const names = skip.filter((s) => !s.startsWith('/')).map(likeName)
  const paths = skip.filter((s) => s.startsWith('/')).map((s) => s.slice(1))
  const isSkipped = [...names.map(() => "name LIKE ? ESCAPE '\\'"), 'path IN (SELECT value FROM json_each(?))'].join(' OR ')
  const params = [...names, JSON.stringify(paths)]

  const root: Folder = { id: 0, path: '', parent: null, skipped: false, files: 0, bytes: 0, oldest: null }
  const rows = db
    .prepare(`SELECT id, parent_id, path, (${isSkipped}) AS skipped FROM entries WHERE disc_id = ? AND is_dir = 1 AND archive_id IS NULL`)
    .raw()
    .all(...params, sourceId) as [number, number | null, string, number][]
  const byId = new Map<number | null, Folder>([[null, root]])
  for (const [id, , path, skipped] of rows) byId.set(id, { id, path, parent: null, skipped: !!skipped, files: 0, bytes: 0, oldest: null })
  for (const [id, parentId] of rows) byId.get(id)!.parent = byId.get(parentId)!
  // A ZIP is one file here, whatever is inside it.
  const files = db
    .prepare(
      `SELECT parent_id, count(*), sum((size + ${SECTOR - 1}) / ${SECTOR} * ${SECTOR}), min(CASE WHEN modified > 0 THEN modified END) FROM entries
       WHERE disc_id = ? AND is_dir = 0 AND archive_id IS NULL AND NOT (${isSkipped}) GROUP BY parent_id`,
    )
    .raw()
    .iterate(sourceId, ...params) as IterableIterator<[number | null, number, number, number | null]>
  for (const [parentId, count, bytes, oldest] of files) Object.assign(byId.get(parentId)!, { files: count, bytes, oldest })
  const skippedFiles = db
    .prepare(`SELECT id FROM entries WHERE disc_id = ? AND is_dir = 0 AND archive_id IS NULL AND (${isSkipped})`)
    .pluck()
    .all(sourceId, ...params) as number[]
  return { folders: [...byId.values()], skippedFiles: new Set(skippedFiles) }
}

// Every folder before the ones in it, and those by name.
function inPathOrder(folders: Folder[]): Folder[] {
  const inside = new Map<Folder | null, Folder[]>()
  for (const f of folders) {
    const list = inside.get(f.parent)
    if (list) list.push(f)
    else inside.set(f.parent, [f])
  }
  const result: Folder[] = []
  const todo = [...(inside.get(null) ?? [])]
  for (let f = todo.pop(); f; f = todo.pop()) {
    result.push(f)
    const names = (inside.get(f) ?? []).map((folder) => ({ folder, name: lastName(folder.path) }))
    names.sort((a, b) => collator.compare(b.name, a.name)) // the last one first, as it's taken from the end
    for (const n of names) todo.push(n.folder)
  }
  return result
}

function* upwards(folder: Folder) {
  for (let f: Folder | null = folder; f; f = f.parent) yield f
}

// The set a folder is in by the rules: the first one that matches.
function ruleFor(path: string, rules: Rule[]): { rule: Rule; set: string } | null {
  for (const rule of rules) {
    if (!isInside(path, rule.path)) continue
    if (rule.mode === 'one') return { rule, set: rule.path }
    if (path === rule.path) continue // files next to the sets, not in one
    const start = rule.path ? rule.path.length + 1 : 0
    const end = path.indexOf('/', start)
    return { rule, set: end < 0 ? path : path.slice(0, end) }
  }
  return null
}

// With `confirmed`, sets made by a rule don't have to be confirmed first (trying rules out).
export function workOutSets(sourceId: number, rules: Rule[], skip: string[], decided: SetRow[], confirmed = false): WorkedOut {
  const rows = new Map(decided.map((r) => [r.path, r]))
  const sourceName = getDisc(sourceId)?.name ?? ''
  const { folders: all, skippedFiles } = foldersOf(sourceId, skip)
  const folders = all.filter((f) => {
    for (const up of upwards(f)) if (up.skipped) return false
    return true
  })

  // ownFiles: nothing in it but files directly in its folder.
  type Found = Counts & { path: string; loose: boolean; ownFiles: boolean; rule: Rule | null }
  const found = new Map<string, Found>()
  const setOfFolder = new Map<number, string>()
  const add = (path: string, loose: boolean, rule: Rule | null, folder: Folder) => {
    const set = found.get(path) ?? { path, loose, ownFiles: true, rule, files: 0, bytes: 0 }
    set.ownFiles &&= folder.path === path
    set.files += folder.files
    set.bytes += folder.bytes
    found.set(path, set)
    setOfFolder.set(folder.id, path)
  }

  // Folders holding something that belongs to a set, or that a rule looks into: never a set whole.
  const mixed = new Set<string>([''])
  const mark = (path: string) => {
    for (let p = path; p && !mixed.has(p); p = p.slice(0, Math.max(0, p.lastIndexOf('/')))) mixed.add(p)
  }
  for (const rule of rules) mark(rule.path)

  const left: Folder[] = []
  for (const folder of folders) {
    if (!folder.files) continue
    const match = ruleFor(folder.path, rules)
    if (match) {
      add(match.set, false, match.rule, folder)
      mark(folder.path)
    } else if (rows.get(folder.path)?.origin === 'loose') {
      add(folder.path, true, null, folder)
      mark(folder.path)
    } else {
      const made = [...upwards(folder)].find((f) => rows.get(f.path)?.origin === 'folder')
      if (made) {
        add(made.path, false, null, folder)
        mark(folder.path)
      } else {
        left.push(folder)
      }
    }
  }
  // The rest is offered as whole folders, as high up as possible.
  for (const folder of left) {
    if (mixed.has(folder.path)) {
      add(folder.path, true, null, folder)
      continue
    }
    let top = folder
    while (top.parent && !mixed.has(top.parent.path)) top = top.parent
    add(top.path, false, null, folder)
  }

  // A rule's set is loose too when the folders below it went to other sets.
  const above = new Set<string>()
  for (const { path } of found.values()) {
    for (let p = path; p; ) {
      p = p.slice(0, Math.max(0, p.lastIndexOf('/')))
      above.add(p)
    }
  }
  for (const set of found.values()) if (set.rule && set.ownFiles && above.has(set.path)) set.loose = true

  const report: SetsReport = { sets: [], waiting: [], skipped: [], files: 0, bytes: 0 }
  for (const { path, loose, ownFiles, rule, files, bytes } of found.values()) {
    const row = rows.get(path)
    const applies = row && (row.origin === 'loose' ? loose || (rule && ownFiles) : rule || (row.origin === 'folder' && !loose))
    const known = applies ? row : undefined
    if (known?.state === 'skipped') {
      report.skipped.push({ path, files, bytes })
      continue
    }
    report.files += files
    report.bytes += bytes
    const name = known?.name || (rule?.mode === 'one' && rule.name) || lastName(path) || sourceName
    const set = { path, loose, name, files, bytes, rule_id: rule?.id ?? null }
    if (!known && !(rule && confirmed)) {
      report.waiting.push(set)
      continue
    }
    const state = known?.state === 'closed' ? 'closed' : 'active'
    report.sets.push({ ...set, split: rule?.split ?? 'whole', state, planned: !rule?.when_closed || state === 'closed' })
  }
  const byName = (a: { path: string }, b: { path: string }) => collator.compare(a.path, b.path)
  report.sets.sort(byName)
  report.waiting.sort(byName)
  report.skipped.sort(byName)
  return { report, setOfFolder, folders: inPathOrder(folders), skippedFiles }
}
