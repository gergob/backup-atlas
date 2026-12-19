import { Hono } from 'hono'
import { coverageOf, whenMatched, type CoveredSet, type PlanCoverage } from './coverage.js'
import { db } from './db.js'
import { parseId } from './http.js'
import type { Counts } from './planning.js'
import { setsOf, type Plan, type PlanDisc } from './plans.js'
import { nextNumber, packForPlan, type toBurn } from './suggestions.js'

// A plan at a glance, for the Backup status page and the sidebar: what its discs cover, and what's next.

export type StatusSet = CoveredSet & {
  state: 'new' | 'in_progress' | 'planned' // new: not confirmed; in_progress: planned when it's closed
  on_next: boolean // the next suggested disc takes all that's left of it
}
export type PlanStatus = Omit<PlanCoverage, 'sets' | 'discs'> & {
  sets: StatusSet[]
  oldest: number | null // the earliest `modified` of the files on no disc
  to_go: number // suggested discs
  next: (Counts & { number: number; capacity: number; set_count: number; parts: { path: string; name: string }[] }) | null // the biggest parts
  too_big: number // files that don't fit on the plan's media
}

const MAX_PARTS = 4

function oldestLeft(plan: Plan, { left, covered }: ReturnType<typeof toBurn>): number | null {
  const { skippedFiles } = setsOf(plan)
  const inFolder = db.prepare('SELECT id, modified FROM entries WHERE disc_id = ? AND parent_id IS ? AND is_dir = 0 AND modified > 0')
  let oldest = Infinity
  for (const folder of left) {
    if (folder.oldest === null || folder.oldest >= oldest) continue
    if (!folder.some) {
      oldest = folder.oldest
      continue
    }
    // Its oldest file may be on a disc.
    for (const f of inFolder.all(plan.source_id, folder.id || null) as { id: number; modified: number }[]) {
      if (f.modified < oldest && !covered.has(f.id) && !skippedFiles.has(f.id)) oldest = f.modified
    }
  }
  return oldest === Infinity ? null : oldest
}

function statusOf(plan: Plan, discs: PlanDisc[]): PlanStatus {
  const { sets, discs: _, ...total } = coverageOf(plan, discs)
  const { rest, capacity, packed } = packForPlan(plan, discs)
  const next = packed.discs.at(0)
  const onNext = new Map(next?.parts.map((p) => [p.path, p.files]))
  const { report } = setsOf(plan)
  const isNew = new Set(report.waiting.map((s) => s.path))
  const inProgress = new Set(report.sets.filter((s) => !s.planned).map((s) => s.path))
  return {
    ...total,
    sets: sets.map((s) => ({
      ...s,
      state: isNew.has(s.path) ? 'new' : inProgress.has(s.path) ? 'in_progress' : 'planned',
      on_next: onNext.get(s.path) === s.files - s.offsite.files - s.here.files,
    })),
    oldest: oldestLeft(plan, rest),
    to_go: packed.discs.length,
    next: next
      ? {
          number: nextNumber(plan, discs), files: next.files, bytes: next.bytes, capacity, set_count: next.parts.length,
          parts: [...next.parts].sort((a, b) => b.bytes - a.bytes).slice(0, MAX_PARTS).map(({ path, name }) => ({ path, name })),
        }
      : null,
    too_big: packed.tooBig.length,
  }
}

export const statusRoutes = new Hono().get('/plans/:id/status', async (c) => {
  const result = await whenMatched(parseId(c.req.param('id')), [], statusOf)
  return result ? c.json(result) : c.json({ error: 'Plan not found' }, 404)
})
