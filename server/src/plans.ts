import type Database from 'better-sqlite3'
import { Hono } from 'hono'
import { catalogVersion, db } from './db.js'
import { getDisc, parseName } from './discs.js'
import { BadRequest, parseId, readJson } from './http.js'
import { isInside, workOutSets, type Rule, type SetRow, type WorkedOut } from './planning.js'

// Backup plans: their settings, rules and media, and what was decided about their sets.

export type { Rule }
export type Media = { id: number; label: string; usable_bytes: number; price_cents: number | null; position: number }
export type Plan = {
  id: number
  name: string
  source_id: number
  media_id: number
  margin_pct: number
  split_slack_bytes: number
  label_prefix: string
  source_root: string // where the source is on the computer that burns, such as "Z:\"
  skip: string[]
  rescan_days: number
  created_at: string
  rules: Rule[]
}
// In the list of plans: how many sets it has, and how many folders wait to be confirmed or skipped.
export type PlanDisc = { disc_id: number; added_at: string; offsite_at: string | null; location: string }
export type PlanSummary = Plan & { set_count: number; waiting_count: number; discs: PlanDisc[] }
type Settings = Omit<Plan, 'id' | 'source_id' | 'created_at' | 'rules'>
type RuleInput = Omit<Rule, 'id'>

// Skip patterns that are names; the number of paths isn't limited.
const MAX_NAMES = 200
const MAX_NAME = 255
const DEFAULT_SKIP = ['@eaDir', '#recycle', '.DS_Store', 'Thumbs.db', 'desktop.ini', '*.tmp']

// ---------------------------------------------------------------- reading

export const getMedia = (id: number) => db.prepare('SELECT * FROM media_profiles WHERE id = ?').get(id) as Media | undefined

export const allMedia = () => db.prepare('SELECT * FROM media_profiles ORDER BY position, id').all() as Media[]

export function getPlan(id: number): Plan | undefined {
  const row = db.prepare('SELECT * FROM backup_plans WHERE id = ?').get(id) as (Omit<Plan, 'skip' | 'rules'> & { skip: string }) | undefined
  if (!row) return undefined
  const rules = db
    .prepare('SELECT id, path, mode, name, split, when_closed FROM backup_rules WHERE plan_id = ? ORDER BY position, id')
    .all(id) as (Omit<Rule, 'when_closed'> & { when_closed: number })[]
  return { ...row, skip: JSON.parse(row.skip) as string[], rules: rules.map((r) => ({ ...r, when_closed: !!r.when_closed })) }
}

// The sets of each plan, until the catalog or the plan changes.
const cache = new Map<number, { version: number; worked: WorkedOut }>()

export function setsOf(plan: Plan): WorkedOut {
  const cached = cache.get(plan.id)
  if (cached?.version === catalogVersion) return cached.worked
  const decided = db.prepare('SELECT path, name, origin, state FROM backup_sets WHERE plan_id = ?').all(plan.id) as SetRow[]
  const worked = workOutSets(plan.source_id, plan.rules, plan.skip, decided)
  cache.set(plan.id, { version: catalogVersion, worked })
  return worked
}

// The discs added to a plan, oldest first.
export const planDiscs = (planId: number) =>
  db.prepare('SELECT disc_id, added_at, offsite_at, location FROM plan_discs WHERE plan_id = ? ORDER BY added_at, disc_id').all(planId) as PlanDisc[]

// ---------------------------------------------------------------- writing

// Runs a change to a plan in one transaction, and returns the plan after it.
function changePlan(id: number, change: () => void): Plan {
  try {
    return db.transaction(() => {
      change()
      cache.delete(id)
      return getPlan(id)!
    })()
  } finally {
    cache.delete(id)
  }
}

const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

// A path and every folder above it, up to the root ('').
function* upwards(path: string) {
  for (let p = path; ; p = parentPath(p)) {
    yield p
    if (!p) return
  }
}

// Changes a plan's rules. The sets they make were asked for, so they're confirmed right away, but
// not when they hold something that was already waiting (it turned up in a scan and nobody has seen
// it yet) or was skipped: those wait for a yes.
function changeRules(plan: Plan, change: () => void): Plan {
  return changePlan(plan.id, () => {
    const before = setsOf(plan).report
    const waiting = before.waiting.filter((w) => w.rule_id !== null)
    const unseen = new Set(waiting.filter((w) => !w.loose).map((w) => w.path))
    const holdsUnseen = new Set([...waiting, ...before.skipped].flatMap((w) => [...upwards(w.path)]))
    const isUnseen = (path: string) => holdsUnseen.has(path) || [...upwards(path)].some((p) => unseen.has(p))
    change()
    cache.delete(plan.id)
    const confirm = db.prepare(
      `INSERT INTO backup_sets (plan_id, path, origin) VALUES (?, ?, 'rule')
       ON CONFLICT DO UPDATE SET origin = 'rule', state = 'active'`,
    )
    for (const set of setsOf(getPlan(plan.id)!).report.waiting) {
      if (set.rule_id !== null && !isUnseen(set.path)) confirm.run(plan.id, set.path)
    }
  })
}

function orderRules(ids: number[]) {
  const move = db.prepare('UPDATE backup_rules SET position = ? WHERE id = ?')
  ids.forEach((id, i) => move.run(i + 1, id))
}

function insertRule(planId: number, rule: RuleInput): number {
  const { lastInsertRowid } = db.prepare(
    `INSERT INTO backup_rules (plan_id, position, path, mode, name, split, when_closed)
     VALUES (@planId, (SELECT coalesce(max(position), 0) + 1 FROM backup_rules WHERE plan_id = @planId),
             @path, @mode, @name, @split, @when_closed)`,
  ).run({ ...rule, planId, when_closed: rule.when_closed ? 1 : 0 })
  return Number(lastInsertRowid)
}

function saveSettings(id: number, s: Settings) {
  db.prepare(
    `UPDATE backup_plans SET name = @name, media_id = @media_id, margin_pct = @margin_pct,
       split_slack_bytes = @split_slack_bytes, label_prefix = @label_prefix, source_root = @source_root, skip = @skip, rescan_days = @rescan_days
     WHERE id = @id`,
  ).run({
    id, name: s.name, media_id: s.media_id, margin_pct: s.margin_pct, split_slack_bytes: s.split_slack_bytes,
    label_prefix: s.label_prefix, source_root: s.source_root, skip: JSON.stringify(s.skip), rescan_days: s.rescan_days,
  })
}

// ---------------------------------------------------------------- what the browser sends

type Body = Record<string, unknown>

function number(value: unknown, what: string, min: number, max: number, whole = true): number {
  if (typeof value !== 'number' || !(value >= min && value <= max) || (whole && !Number.isInteger(value))) {
    throw new BadRequest(`${what} must be a ${whole ? 'whole ' : ''}number from ${min} to ${max}`)
  }
  return value
}

function text(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new BadRequest(`${what} must be text`)
  return value.trim()
}

function oneOf<T extends string>(value: unknown, what: string, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new BadRequest(`${what} must be ${options.join(' or ')}`)
  return value as T
}

function yesNo(value: unknown, what: string): boolean {
  if (typeof value !== 'boolean') throw new BadRequest(`${what} must be true or false`)
  return value
}

// "/Projects/" to "Projects", '' for the source's root. Not trimmed: names can end with a space.
function folderPath(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequest('path must be text')
  const parts = value.split('/').filter((p) => p && p !== '.')
  if (parts.includes('..')) throw new BadRequest('invalid path')
  return parts.join('/')
}

function parseSkip(value: unknown): string[] {
  if (!Array.isArray(value)) throw new BadRequest('skip must be a list')
  const list = value.map((v) => {
    const pattern = text(v, 'skip pattern')
    return pattern.includes('/') ? `/${folderPath((v as string).trimStart())}` : pattern
  })
  const clean = [...new Set(list)].filter((s) => s && s !== '/')
  const names = clean.filter((s) => !s.startsWith('/'))
  if (names.length > MAX_NAMES || names.some((s) => s.length > MAX_NAME)) {
    throw new BadRequest(`At most ${MAX_NAMES} skip patterns, each up to ${MAX_NAME} characters`)
  }
  return clean
}

// What's left out keeps its value in `old`.
function parseRule(value: unknown, old?: Rule): RuleInput {
  if (typeof value !== 'object' || value === null) throw new BadRequest('invalid rule')
  const body = value as Body
  const now = { path: old?.path, mode: old?.mode, name: old?.name ?? '', split: old?.split ?? 'whole', when_closed: old?.when_closed ?? false, ...body }
  return {
    path: folderPath(now.path),
    mode: oneOf(now.mode, 'mode', ['each', 'one']),
    name: text(now.name, 'name'),
    split: oneOf(now.split, 'split', ['whole', 'may_split']),
    when_closed: yesNo(now.when_closed, 'when_closed'),
  }
}

function parseRules(value: unknown): RuleInput[] {
  if (!Array.isArray(value)) throw new BadRequest('rules must be a list')
  return value.map((r) => parseRule(r))
}

function parseSettings(body: Body, old: Settings): Settings {
  const now = { ...old, ...body }
  const mediaId = number(now.media_id, 'media_id', 1, Number.MAX_SAFE_INTEGER)
  if (!getMedia(mediaId)) throw new BadRequest('No such media')
  return {
    name: parseName(now.name),
    media_id: mediaId,
    margin_pct: number(now.margin_pct, 'margin_pct', 0, 50, false),
    split_slack_bytes: number(now.split_slack_bytes, 'split_slack_bytes', 0, 1e12),
    label_prefix: text(now.label_prefix, 'label_prefix'),
    source_root: text(now.source_root, 'source_root'),
    skip: parseSkip(now.skip),
    rescan_days: number(now.rescan_days, 'rescan_days', 1, 3650),
  }
}

function parseSource(value: unknown): number {
  const id = number(value, 'source_id', 1, Number.MAX_SAFE_INTEGER)
  if (getDisc(id)?.kind !== 'folder') throw new BadRequest('A plan needs a folder source, such as a NAS share')
  return id
}

function parseMedia(body: Body, old?: Media): Omit<Media, 'id' | 'position'> {
  const now = { price_cents: null, ...old, ...body } as Body
  return {
    label: parseName(now.label),
    usable_bytes: number(now.usable_bytes, 'usable_bytes', 1, 1e15),
    price_cents: now.price_cents === null ? null : number(now.price_cents, 'price_cents', 0, 1e9),
  }
}

// ---------------------------------------------------------------- import

type PlanRow = Record<string, string | number | null> & { id: number; name: string; source_id: number; media_id: number }

// The plans in another catalog that this one doesn't have: by name, over the source of that name.
// A source that isn't here will be added with it; one that is a disc here can't have plans. The other
// catalog is a connection of its own, or attached to ours as src.
export function plansToImport(conn: Database.Database, schema: 'main' | 'src'): PlanRow[] {
  const ours = new Set(
    (db.prepare('SELECT p.name, d.name FROM main.backup_plans p JOIN main.discs d ON d.id = p.source_id').raw().all() as string[][]).map(
      (row) => JSON.stringify(row),
    ),
  )
  const ourKind = db.prepare("SELECT kind FROM main.discs WHERE name = ? ORDER BY kind = 'folder' DESC").pluck()
  const theirs = conn
    .prepare(
      `SELECT p.*, d.name AS source, d.kind AS source_kind
       FROM ${schema}.backup_plans p JOIN ${schema}.discs d ON d.id = p.source_id ORDER BY p.id`,
    )
    .all() as (PlanRow & { source: string; source_kind: string })[]
  return theirs.filter(
    (p) => (ourKind.get(p.source) ?? p.source_kind) === 'folder' && !ours.has(JSON.stringify([p.name, p.source])),
  )
}

// Copies plans from the catalog attached as src, see merge in backup.ts. `added` maps the ids of the
// discs that were just copied; the others are found by name.
export function mergePlans(plans: PlanRow[], added: Map<number, number>) {
  const theirDisc = db.prepare('SELECT name, kind FROM src.discs WHERE id = ?').raw()
  const discNamed = db.prepare('SELECT id FROM main.discs WHERE name = ? AND kind = ? ORDER BY id').pluck()
  const ourDisc = (id: number) => added.get(id) ?? (discNamed.get(theirDisc.get(id)) as number | undefined)
  const haveMedia = db.prepare('SELECT id FROM main.media_profiles WHERE label = ? AND usable_bytes = ?').pluck()
  for (const plan of plans) {
    const sourceId = added.get(plan.source_id) ?? (discNamed.get([plan.source, 'folder']) as number) // it may be a disc there
    const media = db.prepare('SELECT * FROM src.media_profiles WHERE id = ?').get(plan.media_id) as Media
    const mediaId = (haveMedia.get(media.label, media.usable_bytes) as number | undefined) ?? insertMedia(media)
    const planId = Number(
      db
        .prepare(
          `INSERT INTO main.backup_plans
             (name, source_id, media_id, margin_pct, split_slack_bytes, label_prefix, source_root, skip, rescan_days, created_at)
           VALUES (@name, @sourceId, @mediaId, @margin_pct, @split_slack_bytes, @label_prefix, @source_root, @skip, @rescan_days, @created_at)`,
        )
        .run({ ...plan, sourceId, mediaId }).lastInsertRowid,
    )
    db.prepare(
      `INSERT INTO main.backup_rules (plan_id, position, path, mode, name, split, when_closed)
       SELECT ?, position, path, mode, name, split, when_closed FROM src.backup_rules WHERE plan_id = ?`,
    ).run(planId, plan.id)
    db.prepare(
      `INSERT INTO main.backup_sets (plan_id, path, name, origin, state)
       SELECT ?, path, name, origin, state FROM src.backup_sets WHERE plan_id = ?`,
    ).run(planId, plan.id)
    // A disc stays in the plan it's in here.
    const addDisc = db.prepare(
      'INSERT INTO main.plan_discs (disc_id, plan_id, added_at, offsite_at, location) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
    )
    type PlanDisc = { disc_id: number; added_at: string; offsite_at: string | null; location: string }
    for (const d of db.prepare('SELECT * FROM src.plan_discs WHERE plan_id = ?').all(plan.id) as PlanDisc[]) {
      const discId = ourDisc(d.disc_id)
      if (discId !== undefined && discId !== sourceId) addDisc.run(discId, planId, d.added_at, d.offsite_at, d.location)
    }
  }
}

function insertMedia(m: Omit<Media, 'id' | 'position'>): number {
  return Number(
    db
      .prepare(
        `INSERT INTO main.media_profiles (label, usable_bytes, price_cents, position)
         VALUES (?, ?, ?, (SELECT coalesce(max(position), 0) + 1 FROM main.media_profiles))`,
      )
      .run(m.label, m.usable_bytes, m.price_cents).lastInsertRowid,
  )
}

// ---------------------------------------------------------------- routes

const NO_PLAN = { error: 'Plan not found' }
const NO_MEDIA = { error: 'Media not found' }
const NO_RULE = { error: 'Rule not found' }

export const planRoutes = new Hono()
  .get('/media-profiles', (c) => c.json(allMedia()))
  .post('/media-profiles', async (c) => c.json(getMedia(insertMedia(parseMedia(await readJson(c))))!, 201))
  .patch('/media-profiles/:id', async (c) => {
    const id = parseId(c.req.param('id'))
    const body = await readJson(c)
    const old = getMedia(id)
    if (!old) return c.json(NO_MEDIA, 404)
    const m = parseMedia(body, old)
    db.prepare('UPDATE media_profiles SET label = ?, usable_bytes = ?, price_cents = ? WHERE id = ?').run(m.label, m.usable_bytes, m.price_cents, id)
    return c.json(getMedia(id)!)
  })
  .delete('/media-profiles/:id', (c) => {
    const id = parseId(c.req.param('id'))
    if (!getMedia(id)) return c.json(NO_MEDIA, 404)
    const user = db.prepare('SELECT name FROM backup_plans WHERE media_id = ?').pluck().get(id) as string | undefined
    if (user !== undefined) return c.json({ error: `The plan "${user}" uses this media` }, 409)
    db.prepare('DELETE FROM media_profiles WHERE id = ?').run(id)
    return c.body(null, 204)
  })

  .get('/plans', (c) => {
    const ids = db.prepare('SELECT id FROM backup_plans ORDER BY name COLLATE NOCASE, id').pluck().all() as number[]
    const summary = (plan: Plan): PlanSummary => {
      const { sets, waiting } = setsOf(plan).report
      return { ...plan, set_count: sets.length, waiting_count: waiting.length, discs: planDiscs(plan.id) }
    }
    return c.json(ids.map((id) => summary(getPlan(id)!)))
  })
  // Confirms every set the rules make: the admin has just chosen them.
  .post('/plans', async (c) => {
    const body = await readJson(c)
    const sourceId = parseSource(body.source_id)
    const firstMedia = db.prepare('SELECT id FROM media_profiles ORDER BY position, id').pluck().get() as number
    const settings = parseSettings(body, {
      name: '', media_id: firstMedia, margin_pct: 1, split_slack_bytes: 3e9, label_prefix: 'BA-', source_root: '', skip: DEFAULT_SKIP, rescan_days: 7,
    })
    const rules = parseRules(body.rules ?? [])
    const plan = db.transaction(() => {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO backup_plans (name, source_id, media_id) VALUES (?, ?, ?)')
        .run(settings.name, sourceId, settings.media_id)
      const id = Number(lastInsertRowid)
      cache.delete(id) // a deleted plan's id can come back
      saveSettings(id, settings)
      return changeRules(getPlan(id)!, () => rules.forEach((r) => insertRule(id, r)))
    })()
    return c.json(plan, 201)
  })
  // The sets some rules would make, without saving anything.
  .post('/plans/preview', async (c) => {
    const body = await readJson(c)
    const sourceId = parseSource(body.source_id)
    const rules = parseRules(body.rules ?? []).map((r, i) => ({ ...r, id: i + 1 }))
    return c.json(workOutSets(sourceId, rules, parseSkip(body.skip ?? DEFAULT_SKIP), [], true).report)
  })
  .get('/plans/:id', (c) => {
    const plan = getPlan(parseId(c.req.param('id')))
    return plan ? c.json(plan) : c.json(NO_PLAN, 404)
  })
  .patch('/plans/:id', async (c) => {
    const body = await readJson(c)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const settings = parseSettings(body, plan)
    return c.json(changePlan(plan.id, () => saveSettings(plan.id, settings)))
  })
  .delete('/plans/:id', (c) => {
    const id = parseId(c.req.param('id'))
    const { changes } = db.prepare('DELETE FROM backup_plans WHERE id = ?').run(id)
    cache.delete(id)
    return changes ? c.body(null, 204) : c.json(NO_PLAN, 404)
  })

  .post('/plans/:id/rules', async (c) => {
    const body = await readJson(c)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const rule = parseRule(body)
    // Before the first rule about a folder above it, which would take its folders.
    const before = plan.rules.findIndex((r) => r.path !== rule.path && isInside(rule.path, r.path))
    const add = () => {
      const id = insertRule(plan.id, rule)
      if (before < 0) return
      const ids = plan.rules.map((r) => r.id)
      orderRules([...ids.slice(0, before), id, ...ids.slice(before)])
    }
    return c.json(changeRules(plan, add), 201)
  })
  .put('/plans/:id/rules/order', async (c) => {
    const { ids } = await readJson(c)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const known = new Set(plan.rules.map((r) => r.id))
    if (!Array.isArray(ids) || ids.length !== known.size || new Set(ids).size !== known.size || !ids.every((id) => known.has(id))) {
      throw new BadRequest('ids must list every rule once')
    }
    return c.json(changeRules(plan, () => orderRules(ids as number[])))
  })
  .patch('/plans/:id/rules/:rule', async (c) => {
    const body = await readJson(c)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const old = plan.rules.find((r) => r.id === parseId(c.req.param('rule')))
    if (!old) return c.json(NO_RULE, 404)
    const rule = parseRule(body, old)
    const save = db.prepare(
      'UPDATE backup_rules SET path = @path, mode = @mode, name = @name, split = @split, when_closed = @when_closed WHERE id = @id',
    )
    return c.json(changeRules(plan, () => save.run({ ...rule, id: old.id, when_closed: rule.when_closed ? 1 : 0 })))
  })
  .delete('/plans/:id/rules/:rule', (c) => {
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const old = plan.rules.find((r) => r.id === parseId(c.req.param('rule')))
    if (!old) return c.json(NO_RULE, 404)
    return c.json(changeRules(plan, () => db.prepare('DELETE FROM backup_rules WHERE id = ?').run(old.id)))
  })

  .get('/plans/:id/sets', (c) => {
    const plan = getPlan(parseId(c.req.param('id')))
    return plan ? c.json(setsOf(plan).report) : c.json(NO_PLAN, 404)
  })
  // Decides about one set, by its path: confirm or close it (state active, closed), rename it, or
  // skip it. A skipped folder joins the plan's skip list; skipped loose files are remembered here,
  // as the path would take the folders beside them along.
  .put('/plans/:id/sets', async (c) => {
    const body = await readJson(c)
    const plan = getPlan(parseId(c.req.param('id')))
    if (!plan) return c.json(NO_PLAN, 404)
    const path = folderPath(body.path)
    const state = body.state === undefined ? null : oneOf(body.state, 'state', ['active', 'closed', 'skipped'])
    const name = body.name === undefined ? null : text(body.name, 'name')
    if (state === null && name === null) throw new BadRequest('Nothing to change')
    const { sets, waiting, skipped } = setsOf(plan).report
    const isNew = waiting.some((s) => s.path === path)
    const set = [...sets, ...waiting].find((s) => s.path === path)
    if (!set && !skipped.some((s) => s.path === path)) return c.json({ error: 'No such set' }, 404)
    if (isNew && state === null) throw new BadRequest('Confirm this folder first')

    if (state === 'skipped' && set && !set.loose) {
      if (!path) throw new BadRequest("The whole source can't be skipped")
      if ([...sets, ...waiting, ...skipped].some((s) => s.path.startsWith(`${path}/`))) {
        return c.json({ error: 'Other sets are inside this folder. Skip its folders one by one, or change the rules.' }, 409)
      }
      const skip = [...new Set([...plan.skip, `/${path}`])]
      return c.json(setsOf(changePlan(plan.id, () => saveSettings(plan.id, { ...plan, skip }))).report)
    }

    const byRule = set ? set.rule_id !== null : false
    const after = changePlan(plan.id, () => {
      if (isNew) {
        // Whatever was decided about this path before was about something else.
        const origin = state === 'skipped' ? 'loose' : byRule ? 'rule' : set!.loose ? 'loose' : 'folder'
        db.prepare('INSERT OR REPLACE INTO backup_sets (plan_id, path, origin, name, state) VALUES (?, ?, ?, ?, ?)').run(
          plan.id, path, origin, name ?? '', state,
        )
        return
      }
      // The origin stays, so a set made by hand outlives a rule that came and went.
      db.prepare(
        `UPDATE backup_sets SET name = coalesce(@name, name), state = coalesce(@state, state),
           origin = CASE WHEN @state = 'skipped' THEN 'loose' ELSE origin END
         WHERE plan_id = @planId AND path = @path`,
      ).run({ planId: plan.id, path, name, state })
    })
    return c.json(setsOf(after).report)
  })
