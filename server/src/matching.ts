import { db, entriesVersion } from './db.js'
import { SECTOR, skippedFolders } from './planning.js'

// Which files of a source (a NAS share) are on a disc. A file matches when name and size are the
// same and the disc's path is the end of the source's path: a disc burned from Z:\Users\anna holds
// anna/2024/a.jpg, which is Users/anna/2024/a.jpg in the source.
//
// For every folder at the top of the disc, each source folder with that name is compared with it,
// walking both trees together, so only folders they have in common are read. The one with the most
// matches is where it came from. Others that match nearly as well, with the same dates, are copies of
// that folder and are covered too; the rest only get the files that are left. So a photo of one person never counts for
// another's 2024/IMG_0001.JPG: a wrong "backed up" is worse than burning a file twice. Every ZIP on
// the disc is matched the same way, as if it were a disc.

// Case doesn't matter, nor does the way accents are stored, which differs between systems.
const fold = (name: string) => name.normalize('NFC').toLowerCase()

const sectors = (bytes: number) => Math.ceil(bytes / SECTOR) * SECTOR

export type Differs = { path: string; size: number; source_path: string; source_size: number; source_id: number; folder_id: number }
export type Matches = {
  // The covered source files: id, the folder they're in (0 for the root) and size in sectors.
  ids: Float64Array
  folders: Float64Array
  bytes: Float64Array
  differs: Differs[] // same path and name, other size
  nothing: { files: number; bytes: number } // on the disc (a ZIP is one file), but not in the source
}

type Row = { id: number; name: string; size: number; modified: number | null; is_dir: number; is_archive: number }
type Pair = [disc: Row, source: Row, sourceFolder: number]
type Walk = { same: Pair[]; differ: Pair[] }

// Whether a source folder with that many matches is a copy of the best one, not a coincidence.
const isCopy = (matches: number, best: number) => matches * 2 > best

const MAX_KEPT = 500_000 // source files and folders in memory while matching a disc

// A source's folders by name, until its next scan.
let folderIndex: { sourceId: number; version: number; byName: Map<string, [id: number, parent: number][]> } | null = null

function foldersByName(sourceId: number) {
  const version = entriesVersion(sourceId)
  if (folderIndex?.sourceId === sourceId && folderIndex.version === version) return folderIndex.byName
  const byName = new Map<string, [number, number][]>()
  const rows = db
    .prepare('SELECT id, coalesce(parent_id, 0), name FROM entries WHERE disc_id = ? AND is_dir = 1 AND archive_id IS NULL ORDER BY path')
    .raw()
    .iterate(sourceId) as IterableIterator<[number, number, string]>
  for (const [id, parent, name] of rows) {
    const key = fold(name)
    const list = byName.get(key)
    if (list) list.push([id, parent])
    else byName.set(key, [[id, parent]])
  }
  folderIndex = { sourceId, version, byName }
  return byName
}

const sameDate = (a: Row, b: Row) => a.modified !== null && b.modified !== null && Math.abs(a.modified - b.modified) <= 2000 // discs may round dates

// Stops after every top folder and ZIP, so other requests can be answered in between.
function* matchDisc(discId: number, sourceId: number, skip: string[]): Generator<void, Matches> {
  const select = db.prepare('SELECT id, name, size, modified, is_dir, is_archive FROM entries WHERE disc_id = ? AND parent_id IS ?')
  // Kept for the whole disc: every ZIP with a folder src in it is compared with every src there is.
  type Folder = { rows: Row[]; exact: Map<string, Row>; folded?: Map<string, Row> } // folded only when needed: it's slow
  const sourceFolders = new Map<number, Folder>()
  let kept = 0
  const inSource = (id: number): Folder => {
    let folder = sourceFolders.get(id)
    if (!folder) {
      const rows = select.all(sourceId, id || null) as Row[]
      folder = { rows, exact: new Map(rows.map((r) => [r.name, r])) } // names are unique in a folder
      if ((kept += rows.length + 1) > MAX_KEPT) {
        sourceFolders.clear()
        kept = 0
      }
      sourceFolders.set(id, folder)
    }
    return folder
  }
  const named = (folder: Folder, name: string) =>
    folder.exact.get(name) ?? (folder.folded ??= new Map(folder.rows.map((r) => [fold(r.name), r]))).get(fold(name))
  // Read once for each folder at the top of the disc, however many source folders it's compared with.
  let discFolders = new Map<number, Row[]>()
  const onDisc = (folder: number) => {
    let rows = discFolders.get(folder)
    if (!rows) discFolders.set(folder, (rows = select.all(discId, folder) as Row[]))
    return rows
  }

  function walk(discFolder: number, sourceFolder: number, out: Walk = { same: [], differ: [] }): Walk {
    const folder = inSource(sourceFolder)
    if (!folder.rows.length || skipped.has(sourceFolder)) return out
    for (const row of onDisc(discFolder)) {
      const other = named(folder, row.name)
      if (!other || other.is_dir !== row.is_dir) continue
      if (row.is_dir) walk(row.id, other.id, out)
      else (row.size === other.size ? out.same : out.differ).push([row, other, sourceFolder])
    }
    return out
  }

  const covered = new Map<number, [folder: number, bytes: number]>()
  const matched = new Map<number, Row>() // files on the disc, with the source file each was matched with first
  const differs: Pair[] = []
  const fresh = (pairs: Pair[]) => pairs.filter(([row]) => !matched.has(row.id))
  // Files not matched yet, and copies of those that are: same date as on the disc, or as the first match.
  const usable = (pairs: Pair[], copy: boolean) =>
    !copy ? fresh(pairs) : pairs.filter(([row, source]) => {
      const first = matched.get(row.id)
      return !first || sameDate(source, row) || sameDate(source, first)
    })
  const take = (pairs: Pair[]) => {
    for (const [row, source, folder] of pairs) {
      if (!matched.has(row.id)) matched.set(row.id, source)
      covered.set(source.id, [folder, sectors(source.size)])
    }
  }
  // Best first: the most files with the same date, as not every burning tool keeps dates, then the most files.
  const dated = (pairs: Pair[]) => pairs.filter(([row, source]) => sameDate(row, source)).length
  const ranked = <T extends { same: Pair[] }>(list: T[]) =>
    list.map((item) => ({ item, dated: dated(item.same) }))
      .sort((a, b) => b.dated - a.dated || b.item.same.length - a.item.same.length)
      .map((r) => r.item)

  const skipped = skippedFolders(sourceId, skip)
  const byName = foldersByName(sourceId)
  // NOCASE only knows a to z, so names with accents are looked up in each way they may be written.
  const sameFile = db.prepare(
    `SELECT id, name, size, modified, is_dir, is_archive, coalesce(parent_id, 0) AS parent FROM entries
     WHERE is_dir = 0 AND size = ? AND name COLLATE NOCASE IN (SELECT value FROM json_each(?)) AND disc_id = ? AND archive_id IS NULL`,
  )
  const spellings = (name: string) =>
    JSON.stringify([...new Set([name, name.toLowerCase(), name.toUpperCase()].flatMap((n) => [n.normalize('NFC'), n.normalize('NFD')]))])
  const archives = db.prepare('SELECT id FROM entries WHERE disc_id = ? AND is_archive = 1').pluck().all(discId) as number[]
  for (const container of [null, ...archives]) {
    yield
    const top = select.all(discId, container) as Row[]
    const cameFrom = new Map([[0, 0]]) // source folders the top of the disc corresponds to, with the files matched there
    for (const folder of top) {
      if (!folder.is_dir) continue
      yield
      discFolders = new Map()
      const walks = ranked((byName.get(fold(folder.name)) ?? []).filter(([id]) => !skipped.has(id)).map(([id, parent]) => ({ parent, ...walk(folder.id, id) })))
      const [best] = walks
      for (const w of walks) {
        const use = usable(w.same, isCopy(w.same.length, best.same.length))
        take(use)
        if (w === best || isCopy(use.length, best.same.length)) {
          if (use.length) cameFrom.set(w.parent, (cameFrom.get(w.parent) ?? 0) + use.length)
        }
      }
      if (best && (best.same.length || walks.length === 1)) differs.push(...best.differ)
    }

    // Files at the top have only their name and size to go by. They count where the folders next to
    // them came from, or when at least two of them are together in one source folder.
    const loose = top.filter((r) => !r.is_dir)
    if (!loose.length) continue
    for (const [id] of [...cameFrom].sort((a, b) => b[1] - a[1])) {
      const pairs: Pair[] = []
      for (const row of loose) {
        const source = named(inSource(id), row.name)
        if (source && !source.is_dir) pairs.push([row, source, id])
      }
      take(usable(pairs.filter(([row, source]) => row.size === source.size), true))
      differs.push(...pairs.filter(([row, source]) => row.size !== source.size))
    }
    const found = new Map<number, Pair[]>()
    for (const row of loose) {
      for (const s of sameFile.all(row.size, spellings(row.name), sourceId) as (Row & { parent: number })[]) {
        if (skipped.has(s.parent) || cameFrom.has(s.parent)) continue
        const list = found.get(s.parent)
        if (list) list.push([row, s, s.parent])
        else found.set(s.parent, [[row, s, s.parent]])
      }
    }
    const flat = ranked([...found].map(([id, same]) => ({ id, same })))
    for (const { id, same } of flat) {
      const use = usable(same, isCopy(same.length, flat[0].same.length))
      if (use.length < 2) continue
      take(use)
      for (const row of loose) {
        const source = named(inSource(id), row.name)
        if (source && !source.is_dir && source.size !== row.size) differs.push([row, source, id])
      }
    }
  }
  yield

  const pathOf = db.prepare('SELECT path FROM entries WHERE id = ?').pluck()
  const seen = new Set<number>()
  const changed = differs.filter(([row, source]) => {
    if (matched.has(row.id) || covered.has(source.id) || seen.has(row.id)) return false
    seen.add(row.id)
    return true
  })

  // A ZIP counts as matched when something in it is.
  const known = new Set([...matched.keys(), ...seen])
  const inZips = db.prepare('SELECT id, archive_id FROM entries WHERE disc_id = ? AND archive_id IS NOT NULL AND is_dir = 0').raw()
  const zips = new Set<number>()
  if (archives.length) for (const [id, zip] of inZips.iterate(discId) as IterableIterator<[number, number]>) if (known.has(id)) zips.add(zip)
  const nothing = { files: 0, bytes: 0 }
  const files = db.prepare('SELECT id, size FROM entries WHERE disc_id = ? AND is_dir = 0 AND archive_id IS NULL').raw()
  for (const [id, size] of files.iterate(discId) as IterableIterator<[number, number]>) {
    if (known.has(id) || zips.has(id)) continue
    nothing.files++
    nothing.bytes += size
  }

  return {
    ids: Float64Array.from(covered.keys()),
    folders: Float64Array.from(covered.values(), (v) => v[0]),
    bytes: Float64Array.from(covered.values(), (v) => v[1]),
    differs: changed.map(([row, source, folder]) => ({
      path: pathOf.get(row.id) as string,
      size: row.size,
      source_path: pathOf.get(source.id) as string,
      source_size: source.size,
      source_id: source.id,
      folder_id: folder,
    })),
    nothing,
  }
}

// Kept until the disc or the source is scanned again, or no plan skips the same things.
type Cached = { disc: number; source: number; matches: Matches }
const cache = new Map<string, Cached>()
const running = new Map<string, Promise<void>>()
type Over = { source_id: number; skip: string[] } // a plan
const keyOf = (discId: number, { source_id, skip }: Over) => JSON.stringify([discId, source_id, skip])

export function cachedMatches(discId: number, plan: Over): Matches | undefined {
  const hit = cache.get(keyOf(discId, plan))
  return hit && hit.disc === entriesVersion(discId) && hit.source === entriesVersion(plan.source_id) ? hit.matches : undefined
}

function prune() {
  const plans = db.prepare('SELECT source_id, skip FROM backup_plans').raw().all() as [number, string][]
  const used = new Set(plans.map(([source, skip]) => JSON.stringify([source, JSON.parse(skip)])))
  for (const [key, hit] of cache) {
    const [disc, source, skip] = JSON.parse(key) as [number, number, string[]]
    if (hit.disc !== entriesVersion(disc) || hit.source !== entriesVersion(source) || !used.has(JSON.stringify([source, skip]))) cache.delete(key)
  }
}

// Fills the cache, a little at a time. When something was scanned meanwhile the result is dropped, so
// ask cachedMatches again.
export function match(discId: number, plan: Over): Promise<void> {
  const key = keyOf(discId, plan)
  const busy = running.get(key)
  if (busy) return busy
  const work = async () => {
    const versions = () => ({ disc: entriesVersion(discId), source: entriesVersion(plan.source_id) })
    const before = versions()
    const steps = matchDisc(discId, plan.source_id, plan.skip)
    let since = performance.now()
    for (;;) {
      const step = steps.next()
      if (step.done) {
        prune()
        cache.set(key, { ...before, matches: step.value })
        return
      }
      if (performance.now() - since < 50) continue
      await new Promise((resolve) => setTimeout(resolve, 5)) // long enough for a request to come in
      const now = versions()
      if (now.disc !== before.disc || now.source !== before.source) return
      since = performance.now()
    }
  }
  const promise = work().finally(() => running.delete(key))
  running.set(key, promise)
  return promise
}
