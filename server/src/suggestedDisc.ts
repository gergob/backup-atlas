import { Hono } from 'hono'
import { csvCell, csvDate } from './backup.js'
import { whenMatched } from './coverage.js'
import { db } from './db.js'
import { parseId } from './http.js'
import type { Part } from './packing.js'
import { isInside, type Counts } from './planning.js'
import { setsOf, type Plan, type PlanDisc } from './plans.js'
import { logSecurity } from './security.js'
import { nextNumber, packForPlan } from './suggestions.js'

// One suggested disc: what to put on it, for the tool that burns it.

export type DiscRow = Counts & {
  path: string
  set: string // the path of its set
  // Not the whole folder: only these files directly in it, out of `of`. The folders in it have rows of their own.
  list?: ListedFile[] // by name
  of?: number
  rest?: { disc: number; files: number }[] // the other suggested discs that get files of it
}
export type ListedFile = { name: string; size: number; modified: number | null }
export type DiscPage = Counts & {
  number: number
  first: number // of the suggested discs
  last: number
  label: string
  capacity: number // of the plan's media, without the margin
  left_for: string | null
  prefix: string // goes before a path: "/", or where the source is on the computer that burns, such as "Z:\"
  parts: Omit<Part, 'folders'>[] // the biggest first
  rows: DiscRow[]
}

type File = { id: number; name: string; path: string; size: number; modified: number | null }

// "Z:" to "Z:\": paths go on from there, with the same kind of slash.
function prefixOf(plan: Plan): string {
  const root = plan.source_root
  const slash = root.includes('\\') || /^[a-z]:/i.test(root) ? '\\' : '/'
  return root.endsWith(slash) ? root : root + slash
}

function discOf(plan: Plan, discs: PlanDisc[], number: number) {
  const { packed, rest, capacity } = packForPlan(plan, discs)
  const first = nextNumber(plan, discs)
  const disc = packed.discs.at(number - first)
  if (number < first || !disc) return null
  const parts = [...disc.parts].sort((a, b) => b.bytes - a.bytes).map((part) => {
    // A folder can be there twice, cut to fill a gap and then with what was left of it.
    const ids = new Map<number, Set<number>>()
    for (const f of part.folders) {
      ids.set(f.id, new Set([...(ids.get(f.id) ?? []), ...(f.ids ?? rest.filesIn(f.id).map((x) => x.id))]))
    }
    return { ...part, ids }
  })
  return { disc, parts, capacity, all: packed.discs, first, last: first + packed.discs.length - 1, label: `${plan.label_prefix}${number}` }
}
type Found = NonNullable<ReturnType<typeof discOf>>

const listFiles = () => db.prepare('SELECT id, name, path, size, modified FROM entries WHERE disc_id = ? AND parent_id IS ? AND is_dir = 0 ORDER BY name COLLATE NOCASE, name')

// The highest folders that go on the disc with everything in them, and the files of the others.
function rowsOf(plan: Plan, { parts, all, first, disc }: Found): DiscRow[] {
  const { folders } = setsOf(plan)
  const files = listFiles()
  const here = new Map(parts.flatMap((p) => [...p.ids].map(([id, ids]) => [id, ids.size])))
  const parted = new Set<string>() // folders holding something that doesn't go on this disc
  const addAbove = (path: string) => {
    for (let p = path; p; ) {
      p = p.slice(0, Math.max(0, p.lastIndexOf('/')))
      if (parted.has(p)) return // and so is everything above it
      parted.add(p)
    }
  }
  for (const f of folders) {
    if (!f.files || here.get(f.id) === f.files) continue
    parted.add(f.path)
    addAbove(f.path)
  }
  // What was skipped by its path stays out too. Names such as Thumbs.db can be in any folder, and would cut up everything.
  const skipped = db
    .prepare('SELECT path FROM entries WHERE disc_id = ? AND path IN (SELECT substr(value, 2) FROM json_each(?))')
    .pluck()
    .all(plan.source_id, JSON.stringify(plan.skip.filter((s) => s.startsWith('/')))) as string[]
  skipped.forEach(addAbove)
  for (const p of parts) addAbove(p.path) // files beside a set are a set of their own

  const restOf = new Map<number, Map<number, number>>() // by folder: how many of its files each other disc gets
  all.forEach((other, i) => {
    if (other === disc) return
    for (const f of other.parts.flatMap((p) => p.folders)) {
      if (!here.has(f.id)) continue
      const discs = restOf.get(f.id) ?? new Map<number, number>()
      restOf.set(f.id, discs.set(first + i, (discs.get(first + i) ?? 0) + f.files))
    }
  })

  return parts.flatMap((part) => {
    const rows = new Map<string, DiscRow>()
    const sizes = new Map<number, number>()
    for (const f of part.folders) sizes.set(f.id, (sizes.get(f.id) ?? 0) + f.bytes)
    for (const folder of folders) {
      const ids = part.ids.get(folder.id)
      if (!ids) continue
      const bytes = sizes.get(folder.id)!
      if (parted.has(folder.path)) {
        const list = (files.all(plan.source_id, folder.id || null) as File[])
          .filter((f) => ids.has(f.id))
          .map(({ name, size, modified }) => ({ name, size, modified }))
        const rest = [...(restOf.get(folder.id) ?? [])].map(([number, count]) => ({ disc: number, files: count }))
        rows.set(folder.path, { path: folder.path, set: part.path, files: ids.size, bytes, list, of: folder.files, rest })
        continue
      }
      let top = folder
      while (top.parent && !parted.has(top.parent.path) && isInside(top.parent.path, part.path)) top = top.parent
      const row = rows.get(top.path) ?? { path: top.path, set: part.path, files: 0, bytes: 0 }
      rows.set(top.path, { ...row, files: row.files + ids.size, bytes: row.bytes + bytes })
    }
    return [...rows.values()]
  })
}

function csvOf(plan: Plan, { parts }: Found): string {
  const prefix = prefixOf(plan)
  const full = (path: string) => prefix + (prefix.endsWith('\\') ? path.replaceAll('/', '\\') : path)
  const files = listFiles()
  const lines = ['\uFEFFpath,size,modified']
  for (const part of parts) {
    for (const { id } of setsOf(plan).folders) {
      const ids = part.ids.get(id)
      if (!ids) continue
      for (const f of files.all(plan.source_id, id || null) as File[]) {
        if (ids.has(f.id)) lines.push([full(f.path), f.size, csvDate(f.modified)].map(csvCell).join(','))
      }
    }
  }
  return `${lines.join('\r\n')}\r\n`
}

const NOT_FOUND = { error: 'No such suggested disc' }

export const suggestedDiscRoutes = new Hono()
  .get('/plans/:id/suggestions/:number', async (c) => {
    const number = parseId(c.req.param('number'))
    const result = await whenMatched(parseId(c.req.param('id')), [], (plan, discs): DiscPage | null => {
      const found = discOf(plan, discs, number)
      if (!found) return null
      const { disc, first, last, label, capacity } = found
      return {
        number, first, last, label, capacity, files: disc.files, bytes: disc.bytes, left_for: disc.left_for, prefix: prefixOf(plan),
        parts: found.parts.map(({ folders: _, ids: __, ...part }) => part),
        rows: rowsOf(plan, found),
      }
    })
    return result ? c.json(result) : c.json(NOT_FOUND, 404)
  })
  .get('/plans/:id/suggestions/:number/list.csv', async (c) => {
    const number = parseId(c.req.param('number'))
    const result = await whenMatched(parseId(c.req.param('id')), [], (plan, discs) => {
      const found = discOf(plan, discs, number)
      return found && { label: found.label, csv: csvOf(plan, found) }
    })
    if (!result) return c.json(NOT_FOUND, 404)
    logSecurity(c, 'CSV downloaded', { disc: result.label })
    return c.body(result.csv, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${result.label.replace(/[^\w .-]/g, '_')}.csv"`,
      'Cache-Control': 'no-store',
    })
  })
