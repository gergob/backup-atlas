import { Hono } from 'hono'
import { coveredIds, whenMatched } from './coverage.js'
import { db } from './db.js'
import { getDisc } from './discs.js'
import { parseId } from './http.js'
import { pack, type PackFile, type PackSet, type Packed, type Part } from './packing.js'
import { SECTOR, type Counts } from './planning.js'
import { allMedia, getMedia, setsOf, type Media, type Plan, type PlanDisc } from './plans.js'

// What to burn next: the files that are on no disc of the plan, packed for its media. Worked out
// each time it's asked for, and never stored.

export type Simulated = { media_id: number; discs: number; fill: number; too_big: number } // fill: 0 to 1, on average
export type SuggestedDisc = Omit<Packed, 'parts'> & { set_count: number; parts: Omit<Part, 'folders'>[] } // the biggest parts
export type Suggestions = {
  to_burn: Counts
  later: Counts // in sets planned when they are closed
  waiting: Counts // in new folders, not in a set yet
  capacity: number // of the plan's media, without the margin
  first_number: number // of the next disc
  media: Simulated[]
  discs: SuggestedDisc[]
  too_big_count: number
  too_big: { path: string; size: number; fits: string | null }[] // the first of them, with the media that would do
}

const MAX_TOO_BIG = 100
const MAX_PARTS = 12
const capacityOf = (media: Media, plan: Plan) => Math.floor((media.usable_bytes * (1 - plan.margin_pct / 100)) / SECTOR) * SECTOR

// "BA-170" is number 170, and so is "BA-170 Anna". Numbers go on from the labels of the plan's discs, or from how many there are.
export function nextNumber(plan: Plan, discs: PlanDisc[]): number {
  const numbers = discs.map((d) => {
    const name = getDisc(d.disc_id)?.name ?? ''
    const rest = name.toLowerCase().startsWith(plan.label_prefix.toLowerCase()) ? name.slice(plan.label_prefix.length) : ''
    return Number(/^\d{1,6}(?!\d)/.exec(rest)?.[0] ?? 0)
  })
  return numbers.reduce((a, b) => Math.max(a, b), discs.length) + 1
}

// The files of each set that still have to be burned.
export function toBurn(plan: Plan, discs: PlanDisc[]) {
  const { report, setOfFolder, skippedFiles, folders } = setsOf(plan)
  const covered = coveredIds(plan, discs)
  const onDisc = new Map<number, Counts>() // by folder
  for (const { folder, bytes } of covered.values()) {
    const c = onDisc.get(folder) ?? { files: 0, bytes: 0 }
    onDisc.set(folder, { files: c.files + 1, bytes: c.bytes + bytes })
  }
  const none = () => ({ files: 0, bytes: 0 })
  const counts = { to_burn: none(), later: none(), waiting: none() }
  const planned = new Map<string, PackSet>(report.sets.filter((s) => s.planned).map((s) => [s.path, { path: s.path, name: s.name, split: s.split, folders: [] }]))
  const waiting = new Set(report.waiting.map((s) => s.path))
  const later = new Set(report.sets.filter((s) => !s.planned).map((s) => s.path))
  // Every folder with files on no disc. some: others of its files are on one.
  const leftFolders: (Counts & { id: number; oldest: number | null; some: boolean })[] = []
  for (const folder of folders) {
    const path = setOfFolder.get(folder.id)
    if (path === undefined) continue
    const c = onDisc.get(folder.id)
    const left = { id: folder.id, files: folder.files - (c?.files ?? 0), bytes: folder.bytes - (c?.bytes ?? 0) }
    const set = planned.get(path)
    const to = set ? counts.to_burn : waiting.has(path) ? counts.waiting : later.has(path) ? counts.later : null
    if (!left.files || !to) continue // what was skipped is in none of them
    leftFolders.push({ ...left, oldest: folder.oldest, some: !!c })
    to.files += left.files
    to.bytes += left.bytes
    set?.folders.push(left)
  }

  const inFolder = db.prepare('SELECT id, size FROM entries WHERE disc_id = ? AND parent_id IS ? AND is_dir = 0 ORDER BY name COLLATE NOCASE, name')
  const read = new Map<number, PackFile[]>()
  const filesIn = (folder: number) => {
    let files = read.get(folder)
    if (!files) {
      files = (inFolder.all(plan.source_id, folder || null) as PackFile[])
        .filter((f) => !covered.has(f.id) && !skippedFiles.has(f.id))
        .map((f) => ({ id: f.id, size: Math.ceil(f.size / SECTOR) * SECTOR }))
      read.set(folder, files)
    }
    return files
  }
  return { ...counts, sets: [...planned.values()].filter((s) => s.folders.length), filesIn, left: leftFolders, covered }
}

// What to burn next on the plan's own media.
export function packForPlan(plan: Plan, discs: PlanDisc[]) {
  const rest = toBurn(plan, discs)
  const capacity = capacityOf(getMedia(plan.media_id)!, plan)
  return { rest, capacity, packed: pack(rest.sets, capacity, plan.split_slack_bytes, rest.filesIn) }
}

function suggest(plan: Plan, discs: PlanDisc[]): Suggestions {
  const { to_burn, later, waiting, sets, filesIn } = toBurn(plan, discs)
  const media = allMedia()
  const packed = media.map((m) => ({ media: m, capacity: capacityOf(m, plan), ...pack(sets, capacityOf(m, plan), plan.split_slack_bytes, filesIn) }))
  const ours = packed.find((p) => p.media.id === plan.media_id)!
  const bySize = [...packed].sort((a, b) => a.capacity - b.capacity)
  const file = db.prepare('SELECT path, size FROM entries WHERE id = ?')
  return {
    to_burn, later, waiting,
    capacity: ours.capacity,
    first_number: nextNumber(plan, discs),
    media: packed.map((p) => ({
      media_id: p.media.id,
      discs: p.discs.length,
      fill: p.discs.length ? p.discs.reduce((t, d) => t + d.bytes, 0) / (p.discs.length * p.capacity) : 0,
      too_big: p.tooBig.length,
    })),
    discs: ours.discs.map((d) => ({
      ...d,
      set_count: d.parts.length,
      parts: [...d.parts].sort((a, b) => b.bytes - a.bytes).slice(0, MAX_PARTS).map(({ folders: _, ...part }) => part),
    })),
    too_big_count: ours.tooBig.length,
    too_big: ours.tooBig.slice(0, MAX_TOO_BIG).map((f) => ({
      ...(file.get(f.id) as { path: string; size: number }),
      fits: bySize.find((p) => p.capacity >= f.size)?.media.label ?? null,
    })),
  }
}

export const suggestionRoutes = new Hono().get('/plans/:id/suggestions', async (c) => {
  const result = await whenMatched(parseId(c.req.param('id')), [], suggest)
  return result ? c.json(result) : c.json({ error: 'Plan not found' }, 404)
})
