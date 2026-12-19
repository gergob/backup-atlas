import { Hono } from 'hono'
import { db } from './db.js'
import { getDisc } from './discs.js'
import { BadRequest, parseId, readJson } from './http.js'
import { cachedMatches, match, type Differs, type Matches } from './matching.js'
import type { Counts, WorkedOut } from './planning.js'
import { getPlan, planDiscs, setsOf, type Plan, type PlanDisc } from './plans.js'

// The discs in a plan, and how much of the source they cover.

// Covered by a disc that is offsite, or only by discs that are still here. A file on several discs
// counts once.
type Covered = { offsite: Counts; here: Counts }
export type CoveredSet = Counts & Covered & { path: string; name: string; discs: number } // discs: how many have files of it
export type PlanCoverage = Counts & Covered & { // files and bytes: everything that isn't skipped
  sets: CoveredSet[] // the ones waiting to be confirmed too
  discs: PlanDisc[]
}

export type AddPreview = {
  before: Counts & Covered
  after: Counts & Covered // with the checked discs added
  // The disc shown: what it adds to the plan as it is now, on its own.
  disc: {
    disc_id: number
    sets: (Counts & { path: string; name: string; before: Counts; after: Counts })[] // the sets it has files of
    differs_count: number
    differs: Omit<Differs, 'source_id' | 'folder_id'>[] // the first of them
    nothing: Counts
  }
}

const MAX_DIFFERS = 200
const none = (): Counts => ({ files: 0, bytes: 0 })
const addTo = (c: Counts, bytes: number) => {
  c.files++
  c.bytes += bytes
}

function cover(worked: WorkedOut, discs: { matches: Matches; offsite: boolean }[]) {
  const { report, setOfFolder, skippedFiles } = worked
  const sets = new Map<string, CoveredSet>(
    [...report.sets, ...report.waiting].map((s) => [
      s.path,
      { path: s.path, name: s.name, files: s.files, bytes: s.bytes, offsite: none(), here: none(), discs: 0 },
    ]),
  )
  const total: Counts & Covered = { files: report.files, bytes: report.bytes, offsite: none(), here: none() }
  const seen = new Set<number>()
  for (const place of ['offsite', 'here'] as const) {
    for (const { matches, offsite } of discs) {
      if (offsite !== (place === 'offsite')) continue
      const touched = new Set<CoveredSet>()
      matches.ids.forEach((id, i) => {
        const set = sets.get(setOfFolder.get(matches.folders[i]) ?? '\0')
        if (!set || skippedFiles.has(id)) return
        touched.add(set)
        if (seen.has(id)) return
        seen.add(id)
        addTo(set[place], matches.bytes[i])
        addTo(total[place], matches.bytes[i])
      })
      for (const set of touched) set.discs++
    }
  }
  return { total, sets }
}

// Matching a disc reads both file lists, so a plan with many discs takes a while after a rescan.
// One disc at a time, letting other requests through. The plan can change meanwhile, so
// it's read again each time, until everything it needs is there.
export async function whenMatched<T>(planId: number, more: number[], work: (plan: Plan, discs: PlanDisc[]) => T): Promise<T | null> {
  for (;;) {
    const plan = getPlan(planId)
    if (!plan) return null
    const discs = planDiscs(planId)
    const next = [...discs.map((d) => d.disc_id), ...more].find((id) => !cachedMatches(id, plan))
    if (next === undefined) return work(plan, discs)
    await match(next, plan)
  }
}

const inPlan = (plan: Plan, discs: PlanDisc[]) =>
  discs.map((d) => ({ matches: cachedMatches(d.disc_id, plan)!, offsite: d.offsite_at !== null }))

export function coverageOf(plan: Plan, discs: PlanDisc[]): PlanCoverage {
  const { total, sets } = cover(setsOf(plan), inPlan(plan, discs))
  return { ...total, sets: [...sets.values()], discs }
}

// The source files that are on a disc of the plan, with their folder and size.
export function coveredIds(plan: Plan, discs: PlanDisc[]): Map<number, { folder: number; bytes: number }> {
  const { skippedFiles } = setsOf(plan)
  const ids = new Map<number, { folder: number; bytes: number }>()
  for (const { matches } of inPlan(plan, discs)) {
    matches.ids.forEach((id, i) => {
      if (!skippedFiles.has(id)) ids.set(id, { folder: matches.folders[i], bytes: matches.bytes[i] })
    })
  }
  return ids
}

const covered = (c: Covered): Counts => ({ files: c.here.files + c.offsite.files, bytes: c.here.bytes + c.offsite.bytes })

function previewOf(plan: Plan, discs: PlanDisc[], checked: number[], show: number): AddPreview {
  const worked = setsOf(plan)
  const now = inPlan(plan, discs)
  const added = (id: number) => ({ matches: cachedMatches(id, plan)!, offsite: false })
  const before = cover(worked, now)
  const alone = cover(worked, [added(show)])
  const withShown = cover(worked, [...now, added(show)])
  const { differs, nothing } = cachedMatches(show, plan)!
  const all = [...now, ...checked.map(added)]
  const asItIsNow = new Set(all.flatMap(({ matches }) => differs.length ? [...matches.ids] : [])) // on one of the discs
  const listed = differs.filter((d) => !asItIsNow.has(d.source_id) && before.sets.has(worked.setOfFolder.get(d.folder_id) ?? '\0') && !worked.skippedFiles.has(d.source_id))
  return {
    before: before.total,
    after: cover(worked, all).total,
    disc: {
      disc_id: show,
      sets: [...alone.sets.values()]
        .filter((s) => s.here.files)
        .map(({ path, name, files, bytes }) => ({
          path, name, files, bytes, before: covered(before.sets.get(path)!), after: covered(withShown.sets.get(path)!),
        })),
      differs_count: listed.length,
      differs: listed.slice(0, MAX_DIFFERS).map(({ path, size, source_path, source_size }) => ({ path, size, source_path, source_size })),
      nothing,
    },
  }
}

// ---------------------------------------------------------------- what the browser sends

function parseIds(value: unknown): number[] {
  if (!Array.isArray(value) || !value.every((id) => Number.isSafeInteger(id) && id > 0)) throw new BadRequest('disc_ids must be a list of ids')
  return [...new Set(value as number[])]
}

// "2026-12-31"; the day is enough.
function parseDay(value: unknown): string | null {
  if (value === null) return null
  const day = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00:00Z`) : null
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value) throw new BadRequest('offsite_at must be a date such as 2026-12-31')
  return value as string
}

// Why a disc can't join a plan, if it can't. A folder source can, as a flash drive is scanned as one,
// unless it is what a plan protects.
function problemWith(id: number): { error: string; status: 400 | 404 | 409 } | null {
  const disc = getDisc(id)
  if (!disc) return { error: 'Disc not found', status: 404 }
  if (db.prepare('SELECT 1 FROM backup_plans WHERE source_id = ?').get(id)) {
    return { error: `${disc.name} is what a plan protects, so it can't be a copy too`, status: 400 }
  }
  const plan = db.prepare('SELECT p.name FROM plan_discs d JOIN backup_plans p ON p.id = d.plan_id WHERE d.disc_id = ?').pluck().get(id)
  return plan === undefined ? null : { error: `${disc.name} is already in the plan ${plan as string}`, status: 409 }
}

const NO_PLAN = { error: 'Plan not found' }
const NOT_IN_PLAN = { error: "That disc isn't in the plan" }

export const coverageRoutes = new Hono()
  .get('/plans/:id/coverage', async (c) => {
    const result = await whenMatched(parseId(c.req.param('id')), [], coverageOf)
    return result ? c.json(result) : c.json(NO_PLAN, 404)
  })
  // What would change if the checked discs (disc_ids) were added, and what one of the discs holds.
  .post('/plans/:id/discs/preview', async (c) => {
    const body = await readJson(c)
    const id = parseId(c.req.param('id'))
    const checked = parseIds(body.disc_ids)
    const [show] = parseIds([body.show])
    for (const disc of [show, ...checked]) {
      const problem = problemWith(disc)
      if (problem) return c.json({ error: problem.error }, problem.status)
    }
    const result = await whenMatched(id, [show, ...checked], (plan, discs) => {
      const there = new Set(discs.map((d) => d.disc_id)) // added meanwhile
      return previewOf(plan, discs, checked.filter((d) => !there.has(d)), show)
    })
    return result ? c.json(result) : c.json(NO_PLAN, 404)
  })
  .post('/plans/:id/discs', async (c) => {
    const ids = parseIds((await readJson(c)).disc_ids)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    if (!ids.length) throw new BadRequest('No discs to add')
    for (const id of ids) {
      const problem = problemWith(id)
      if (problem) return c.json({ error: problem.error }, problem.status)
    }
    const insert = db.prepare('INSERT INTO plan_discs (disc_id, plan_id) VALUES (?, ?)')
    db.transaction(() => ids.forEach((id) => insert.run(id, plan.id)))()
    return c.json(planDiscs(plan.id))
  })
  // Marks discs as offsite (a date, and where they are) or as back here (null).
  .patch('/plans/:id/discs', async (c) => {
    const body = await readJson(c)
    const ids = parseIds(body.disc_ids)
    const day = parseDay(body.offsite_at)
    if (body.location !== undefined && typeof body.location !== 'string') throw new BadRequest('location must be text')
    const location = day === null ? '' : ((body.location as string | undefined) ?? '').trim()
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const there = new Set(planDiscs(plan.id).map((d) => d.disc_id))
    if (!ids.every((id) => there.has(id))) return c.json(NOT_IN_PLAN, 404)
    const update = db.prepare('UPDATE plan_discs SET offsite_at = ?, location = ? WHERE disc_id = ?')
    db.transaction(() => ids.forEach((id) => update.run(day, location, id)))()
    return c.json(planDiscs(plan.id))
  })
  .delete('/plans/:id/discs/:disc', (c) => {
    const { changes } = db
      .prepare('DELETE FROM plan_discs WHERE plan_id = ? AND disc_id = ?')
      .run(parseId(c.req.param('id')), parseId(c.req.param('disc')))
    return changes ? c.body(null, 204) : c.json(NOT_IN_PLAN, 404)
  })
