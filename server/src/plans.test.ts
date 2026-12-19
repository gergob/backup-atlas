import './testing.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, test } from 'node:test'
import { Hono } from 'hono'
import { api } from './app.js'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { Media, Plan, PlanSummary, Rule } from './plans.js'
import type { SetsReport } from './planning.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const K = 2048
const file = (path: string, size = K, more = {}) => ({ path, is_dir: false, size, modified: 1000, ...more })
const NAS = [
  file('Projects/Alpha/a.txt'), file('Projects/Alpha/deep/b.txt'), file('Projects/Beta/c.txt'),
  file('Users/anna/d.jpg'), file('Users/eva/e.jpg'),
  file('Library/Ebooks/f.epub'),
]
const RULES = [
  { path: '/Projects', mode: 'each', name: 'One set per project', when_closed: true },
  { path: 'Users/', mode: 'each', name: 'One set per user' },
  { path: 'Library/Ebooks', mode: 'one', name: 'Ebooks', split: 'may_split' },
]
let n = 0
const addSource = async (entries: unknown[], kind = 'folder') =>
  (await sendScan({ name: `NAS ${++n}`, notes: '', kind }, [entries])).body
async function addPlan(source: Disc, more: object = {}) {
  const res = await call<Plan & { error?: string }>('POST', '/plans', { name: `Plan ${n}`, source_id: source.id, rules: RULES, ...more })
  assert.equal(res.status, 201, res.body.error)
  return res.body
}
const report = async (plan: Plan) => (await call<SetsReport>('GET', `/plans/${plan.id}/sets`)).body
const paths = (list: { path: string }[]) => list.map((s) => s.path).sort()
const setUp = (plan: Plan, change: object) => call<SetsReport & { error?: string }>('PUT', `/plans/${plan.id}/sets`, change)

test('the usual media are there to start with, and the list can be edited', async () => {
  const list = (await call<Media[]>('GET', '/media-profiles')).body
  assert.equal(list.find((m) => m.label === 'M-DISC BD DL 50 GB')!.usable_bytes, 50_050_629_632)
  const added = await call<Media>('POST', '/media-profiles', { label: 'Flash 128', usable_bytes: 128e9, price_cents: 1500 })
  assert.equal(added.status, 201)
  const edited = await call<Media>('PATCH', `/media-profiles/${added.body.id}`, { price_cents: null })
  assert.deepEqual([edited.body.label, edited.body.usable_bytes, edited.body.price_cents], ['Flash 128', 128e9, null])
  assert.equal((await call('POST', '/media-profiles', { label: 'x', usable_bytes: 0 })).status, 400)
  const plan = await addPlan(await addSource(NAS), { media_id: added.body.id })
  assert.equal((await call('DELETE', `/media-profiles/${added.body.id}`)).status, 409)
  await call('DELETE', `/plans/${plan.id}`)
  assert.equal((await call('DELETE', `/media-profiles/${added.body.id}`)).status, 204)
})

test('a plan keeps its settings, starts with sensible ones, and can be changed and deleted', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source, { name: ' Offsite ' })
  assert.deepEqual(
    [plan.name, plan.source_id, plan.margin_pct, plan.split_slack_bytes, plan.label_prefix, plan.rescan_days],
    ['Offsite', source.id, 1, 3e9, 'BA-', 7],
  )
  assert.ok(plan.skip.includes('@eaDir'))
  assert.deepEqual(plan.rules.map((r) => [r.path, r.mode, r.split, r.when_closed]), [
    ['Projects', 'each', 'whole', true], ['Users', 'each', 'whole', false], ['Library/Ebooks', 'one', 'may_split', false],
  ])
  const changed = await call<Plan>('PATCH', `/plans/${plan.id}`, { name: 'Second copy', margin_pct: 2.5, skip: ['*.tmp', '*.tmp', ' '] })
  assert.deepEqual([changed.body.name, changed.body.margin_pct, changed.body.skip, changed.body.split_slack_bytes], ['Second copy', 2.5, ['*.tmp'], 3e9])
  assert.ok((await call<Plan[]>('GET', '/plans')).body.some((p) => p.id === plan.id))
  assert.equal((await call('DELETE', `/plans/${plan.id}`)).status, 204)
  assert.equal((await call('GET', `/plans/${plan.id}`)).status, 404)
  assert.equal((await call('GET', `/plans/${plan.id}/sets`)).status, 404)
})

test('bad plans are refused', async () => {
  const source = await addSource(NAS)
  const disc = await addSource(NAS, 'disc')
  const bad = [
    { source_id: disc.id }, { source_id: 999999 }, { name: '' }, { media_id: 999999 }, { margin_pct: -1 }, { margin_pct: 60 },
    { rescan_days: 1.5 }, { skip: 'x' }, { rules: [{ path: '../x', mode: 'one' }] }, { rules: [{ path: 'x', mode: 'two' }] },
    { rules: [{ path: 'x', mode: 'one', split: 'maybe' }] },
  ]
  for (const more of bad) {
    const { status } = await call('POST', '/plans', { name: 'bad', source_id: source.id, rules: [], ...more })
    assert.equal(status, 400, JSON.stringify(more))
  }
  assert.ok(!(await call<Plan[]>('GET', '/plans')).body.some((p) => p.name === 'bad'))
})

test('rules turn folders into sets', async () => {
  const plan = await addPlan(await addSource(NAS))
  const { sets, waiting } = await report(plan)
  assert.deepEqual(
    sets.map((s) => [s.path, s.name, s.files, s.bytes, s.split, s.planned]).sort(),
    [
      ['Library/Ebooks', 'Ebooks', 1, K, 'may_split', true],
      ['Projects/Alpha', 'Alpha', 2, 2 * K, 'whole', false],
      ['Projects/Beta', 'Beta', 1, K, 'whole', false],
      ['Users/anna', 'anna', 1, K, 'whole', true],
      ['Users/eva', 'eva', 1, K, 'whole', true],
    ],
  )
  assert.deepEqual(waiting, [])
})

test('a folder joins the first rule that matches', async () => {
  const plan = await addPlan(await addSource(NAS), {
    rules: [{ path: 'Projects/Alpha/deep', mode: 'one' }, { path: 'Projects', mode: 'one' }, { path: '', mode: 'each' }],
  })
  const { sets } = await report(plan)
  assert.deepEqual(sets.map((s) => [s.path, s.files]).sort(), [['Library', 1], ['Projects', 2], ['Projects/Alpha/deep', 1], ['Users', 2]])
  const ids = plan.rules.map((r) => r.id)
  const moved = await call<Plan>('PUT', `/plans/${plan.id}/rules/order`, { ids: [ids[1], ids[0], ids[2]] })
  assert.deepEqual(moved.body.rules.map((r) => r.id), [ids[1], ids[0], ids[2]])
  assert.deepEqual(paths((await report(plan)).sets), ['Library', 'Projects', 'Users'])
  assert.equal((await call('PUT', `/plans/${plan.id}/rules/order`, { ids: [ids[0]] })).status, 400)
})

test('a similar folder name does not match a rule', async () => {
  const plan = await addPlan(await addSource([file('Users/anna/a'), file('Users2/bob/b')]), { rules: [{ path: 'Users', mode: 'one' }] })
  const { sets, waiting } = await report(plan)
  assert.deepEqual([paths(sets), paths(waiting)], [['Users'], ['Users2']])
})

test('sizes count in 2 KB sectors, without ZIP contents and without skipped files and folders', async () => {
  const plan = await addPlan(
    await addSource([
      file('a/1.txt', 1), file('a/empty', 0), file('a/z.zip', K + 1, { is_archive: true }), file('a/z.zip/in.txt', 9 * K),
      file('a/x.TMP'), file('a/@eaDir/thumb/t.jpg'), file('a/100%.txt', 5), file('Scratch/big', 9 * K), file('Scratchpad/s', K),
    ]),
    { rules: [{ path: '', mode: 'each' }], skip: ['*.tmp', '@eaDir', '/Scratch', '100_.txt'] },
  )
  const { sets, files, bytes } = await report(plan)
  assert.deepEqual(sets.map((s) => [s.path, s.files, s.bytes]).sort(), [['Scratchpad', 1, K], ['a', 4, 4 * K]])
  assert.deepEqual([files, bytes], [5, 5 * K])
})

test('new folders wait after a rescan until they are confirmed or skipped', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source)
  const more = [...NAS, file('Projects/2026-Harbor/x'), file('Users/bob/x'), file('Shared/Templates/t'), file('Shared/Templates/sub/t'), file('root.txt')]
  await sendScan({ disc_id: source.id }, [more])
  const first = await report(plan)
  assert.equal(first.sets.length, 5)
  assert.deepEqual(
    first.waiting.map((w) => [w.path, w.loose, w.files, w.rule_id !== null]).sort(),
    [['', true, 1, false], ['Projects/2026-Harbor', false, 1, true], ['Shared', false, 2, false], ['Users/bob', false, 1, true]],
  )

  await setUp(plan, { path: 'Projects/2026-Harbor', state: 'active', name: 'Project Harbor 2026' })
  await setUp(plan, { path: 'Shared', state: 'active' })
  await setUp(plan, { path: '', state: 'active', name: 'Loose files' })
  const { body: done } = await setUp(plan, { path: 'Users/bob', state: 'skipped' })
  assert.deepEqual(done.waiting, [])
  assert.deepEqual(done.sets.filter((s) => !first.sets.some((f) => f.path === s.path)).map((s) => [s.path, s.name, s.files]).sort(), [
    ['', 'Loose files', 1], ['Projects/2026-Harbor', 'Project Harbor 2026', 1], ['Shared', 'Shared', 2],
  ])
  assert.ok((await call<Plan>('GET', `/plans/${plan.id}`)).body.skip.includes('/Users/bob'))

  // Still the same after another rescan, and what's new next to loose files waits again.
  await sendScan({ disc_id: source.id }, [[...more, file('Fresh/y'), file('root2.txt')]])
  const later = await report(plan)
  assert.deepEqual(paths(later.waiting), ['Fresh'])
  assert.equal(later.sets.find((s) => s.path === '')!.files, 2)
})

test('loose files beside sets can be skipped without skipping the sets', async () => {
  const plan = await addPlan(await addSource([...NAS, file('Projects/readme.txt')]))
  assert.deepEqual((await report(plan)).waiting.map((w) => [w.path, w.loose]), [['Projects', true]])
  const { body } = await setUp(plan, { path: 'Projects', state: 'skipped' })
  assert.deepEqual([body.waiting.length, body.sets.length, paths(body.skipped), body.files], [0, 5, ['Projects'], 6])
  const { body: back } = await setUp(plan, { path: 'Projects', state: 'active' })
  assert.deepEqual([back.sets.length, back.skipped.length], [6, 0])
})

test('a set can be renamed and closed, and keeps that through a rescan', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source)
  await setUp(plan, { path: 'Projects/Alpha', name: 'Project Alpha' })
  await setUp(plan, { path: 'Projects/Alpha', state: 'closed' })
  await sendScan({ disc_id: source.id }, [NAS])
  const alpha = (await report(plan)).sets.find((s) => s.path === 'Projects/Alpha')!
  assert.deepEqual([alpha.name, alpha.state, alpha.planned], ['Project Alpha', 'closed', true])
  assert.equal((await setUp(plan, { path: 'Nowhere', state: 'active' })).status, 404)
  assert.equal((await setUp(plan, { path: 'Projects/Alpha', state: 'odd' })).status, 400)
})

test('a new rule confirms its own sets but not folders already waiting', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source)
  await sendScan({ disc_id: source.id }, [[...NAS, file('Users/new/x'), file('Photos/2024/x'), file('Photos/2025/x')]])
  const added = await call<Plan>('POST', `/plans/${plan.id}/rules`, { path: 'Photos', mode: 'each' })
  assert.equal(added.status, 201)
  const now = await report(plan)
  assert.deepEqual(paths(now.waiting), ['Users/new'])
  assert.equal(now.sets.length, 7)

  const rule = added.body.rules.at(-1) as Rule
  const edited = await call<Plan>('PATCH', `/plans/${plan.id}/rules/${rule.id}`, { mode: 'one', name: 'Photos' })
  assert.equal(edited.body.rules.at(-1)!.mode, 'one')
  assert.ok((await report(plan)).sets.some((s) => s.path === 'Photos' && s.files === 2))

  await call('DELETE', `/plans/${plan.id}/rules/${rule.id}`)
  const gone = await report(plan)
  assert.deepEqual([paths(gone.waiting), gone.sets.length], [['Photos', 'Users/new'], 5])
  assert.equal((await call('PATCH', `/plans/${plan.id}/rules/999999`, { mode: 'one' })).status, 404)
})

test('rules can be tried out before there is a plan', async () => {
  const source = await addSource([...NAS, file('Other/x')])
  const before = (await call<Plan[]>('GET', '/plans')).body.length
  const { status, body } = await call<SetsReport>('POST', '/plans/preview', { source_id: source.id, rules: RULES })
  assert.equal(status, 200)
  assert.deepEqual([body.sets.length, paths(body.waiting)], [5, ['Other']])
  assert.equal((await call<Plan[]>('GET', '/plans')).body.length, before)
})

test('loose files in the root are named after the source, also when it gets another name', async () => {
  const source = await addSource([file('a.txt')])
  const plan = await addPlan(source)
  assert.equal((await report(plan)).waiting[0].name, source.name)
  await call('PATCH', `/discs/${source.id}`, { name: 'Office NAS' })
  assert.equal((await report(plan)).waiting[0].name, 'Office NAS')
})

test('a new rule goes before the broader rules that would take its folders', async () => {
  const plan = await addPlan(await addSource(NAS), { rules: [{ path: 'Users', mode: 'each' }, { path: '', mode: 'each' }] })
  const add = async (rule: object) => (await call<Plan>('POST', `/plans/${plan.id}/rules`, rule)).body.rules.map((r) => `${r.path}:${r.mode}`)
  assert.deepEqual(await add({ path: 'Projects', mode: 'each' }), ['Users:each', 'Projects:each', ':each'])
  assert.deepEqual(await add({ path: 'Users/anna', mode: 'one' }), ['Users/anna:one', 'Users:each', 'Projects:each', ':each'])
  assert.deepEqual(await add({ path: 'Projects', mode: 'one' }), ['Users/anna:one', 'Users:each', 'Projects:each', 'Projects:one', ':each'])
  assert.deepEqual(paths((await report(plan)).sets), ['Library', 'Projects/Alpha', 'Projects/Beta', 'Users/anna', 'Users/eva'])
})

test('a source is only counted again after it was scanned', async () => {
  const source = await addSource(NAS)
  const other = await addSource(NAS)
  const plan = await addPlan(source)
  const total = async () => (await report(plan)).files
  assert.equal(await total(), 6)
  // Behind the app's back, to see whether the files are read again.
  db.prepare("DELETE FROM entries WHERE disc_id = ? AND name = 'f.epub'").run(source.id)
  await call('PATCH', `/discs/${other.id}`, { name: 'Renamed' })
  await sendScan({ disc_id: other.id }, [[file('x')]])
  await call('DELETE', `/discs/${other.id}`)
  await call('PATCH', `/plans/${plan.id}`, { name: 'Other name' })
  assert.equal(await total(), 6)
  assert.equal((await call<Plan>('PATCH', `/plans/${plan.id}`, { skip: ['a.txt'] })).status, 200)
  assert.equal(await total(), 4)
  await sendScan({ disc_id: source.id }, [[...NAS, file('Users/eva/new')]])
  assert.equal(await total(), 6)
})

test('the list of plans says how many sets there are and how many folders wait', async () => {
  const plan = await addPlan(await addSource([...NAS, file('Shared/x'), file('Other/x')]))
  const count = async () => {
    const p = (await call<PlanSummary[]>('GET', '/plans')).body.find((x) => x.id === plan.id)!
    return [p.set_count, p.waiting_count]
  }
  assert.deepEqual(await count(), [5, 2])
  await setUp(plan, { path: 'Shared', state: 'active' })
  assert.deepEqual(await count(), [6, 1])
})

test('two plans over one source are independent, and go when the source is deleted', async () => {
  const source = await addSource(NAS)
  const [a, b] = [await addPlan(source), await addPlan(source, { rules: [{ path: '', mode: 'each' }] })]
  await setUp(a, { path: 'Users/anna', name: 'Anna' })
  assert.deepEqual(paths((await report(b)).sets), ['Library', 'Projects', 'Users'])
  await call('DELETE', `/discs/${source.id}`)
  for (const p of [a, b]) assert.equal((await call('GET', `/plans/${p.id}`)).status, 404)
})

test('adding discs from a backup brings their plans along', async () => {
  const source = await addSource(NAS)
  const media = (await call<Media>('POST', '/media-profiles', { label: 'Odd media', usable_bytes: 5e9 })).body
  const plan = await addPlan(source, { name: 'Travelling plan', media_id: media.id })
  await setUp(plan, { path: 'Users/anna', name: 'Anna' })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-atlas-copy-'))
  try {
    await db.backup(path.join(dir, 'copy.db'))
    await call('DELETE', `/discs/${source.id}`)
    await call('DELETE', `/media-profiles/${media.id}`)
    const up = await new Hono().route('/api', api).request('/api/import', {
      method: 'POST', headers: { 'X-Where-Is-It': 'import' }, body: fs.readFileSync(path.join(dir, 'copy.db')),
    })
    const { id } = (await up.json()) as { id: string }
    const merged = await call<{ discs: number; plans: number }>('POST', `/import/${id}`, { mode: 'merge' })
    assert.deepEqual([merged.status, merged.body.discs, merged.body.plans], [200, 1, 1])
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
  const back = (await call<Plan[]>('GET', '/plans')).body.find((p) => p.name === 'Travelling plan')!
  const { sets, waiting } = await report(back)
  assert.deepEqual([sets.length, waiting.length, sets.find((s) => s.path === 'Users/anna')!.name], [5, 0, 'Anna'])
  assert.equal((await call<Media[]>('GET', '/media-profiles')).body.find((m) => m.id === back.media_id)!.label, 'Odd media')
})

// ---------------------------------------------------------------- one path, different contents

const one = (path: string) => ({ path, mode: 'one' })
const each = (path: string) => ({ path, mode: 'each' })
const deleteRule = (plan: Plan, i: number) => call('DELETE', `/plans/${plan.id}/rules/${plan.rules[i].id}`)

test("skipping a rule's leftover files leaves the sets below them alone", async () => {
  const plan = await addPlan(await addSource([file('P/readme'), file('P/A/x'), file('P/B/x')]), { rules: [each('P'), each('')] })
  const before = await report(plan)
  assert.deepEqual(before.sets.map((s) => [s.path, s.loose]), [['P', true], ['P/A', false], ['P/B', false]])
  const { body } = await setUp(plan, { path: 'P', state: 'skipped' })
  assert.deepEqual([paths(body.sets), paths(body.skipped)], [['P/A', 'P/B'], ['P']])
  const { body: back } = await setUp(plan, { path: 'P', state: 'active' })
  assert.deepEqual(paths(back.sets), ['P', 'P/A', 'P/B'])
})

test('a set with folders of its own and other sets inside cannot be skipped in one go', async () => {
  const plan = await addPlan(await addSource([file('P/A/x'), file('P/rest/x')]), { rules: [one('P/A'), one('P')] })
  assert.equal((await setUp(plan, { path: 'P', state: 'skipped' })).status, 409)
  assert.equal((await report(plan)).sets.length, 2)
})

test('skipped loose files stay skipped under a broader rule, but never take a whole folder along', async () => {
  const plan = await addPlan(await addSource([file('P/readme'), file('P/A/x')]), { rules: [each('P')] })
  await setUp(plan, { path: 'P', state: 'skipped' })
  await call('POST', `/plans/${plan.id}/rules`, each(''))
  const wider = await report(plan)
  assert.deepEqual([paths(wider.sets), paths(wider.skipped), wider.waiting.length], [['P/A'], ['P'], 0])
  await deleteRule(plan, 0)
  const whole = await report(plan)
  assert.deepEqual([whole.skipped.length, whole.sets.length, whole.waiting.map((w) => [w.path, w.files])], [0, 0, [['P', 2]]])
  const { body } = await setUp(plan, { path: 'P', state: 'active' })
  assert.deepEqual(body.sets.map((s) => [s.path, s.files]), [['P', 2]])
})

test('deciding about a folder replaces an old decision about its loose files', async () => {
  const source = await addSource([file('S/loose'), file('S/A/x')])
  const plan = await addPlan(source, { rules: [one('S/A')] })
  await setUp(plan, { path: 'S', state: 'skipped' })
  await deleteRule(plan, 0)
  await sendScan({ disc_id: source.id }, [[file('S/A/x'), file('S/B/x')]])
  assert.deepEqual((await report(plan)).waiting.map((w) => [w.path, w.loose]), [['S', false]])
  const { body } = await setUp(plan, { path: 'S', state: 'active', name: 'New name' })
  assert.deepEqual([body.skipped.length, body.sets.map((s) => [s.path, s.name, s.files])], [0, [['S', 'New name', 2]]])
})

test('changing the level of a rule does not confirm folders that were waiting', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source, { rules: [one('Photos'), each('Users')] })
  await sendScan({ disc_id: source.id }, [[...NAS, file('Photos/2024/x'), file('Photos/2025/x'), file('Users/new/x')]])
  const change = (i: number, mode: string) => call('PATCH', `/plans/${plan.id}/rules/${plan.rules[i].id}`, { mode })
  await change(0, 'each')
  await change(1, 'one')
  const ruled = (await report(plan)).waiting.filter((w) => w.rule_id !== null)
  assert.deepEqual(paths(ruled), ['Photos/2024', 'Photos/2025', 'Users'])
})

test('a waiting folder is confirmed only by saying so', async () => {
  const plan = await addPlan(await addSource([...NAS, file('Other/x')]))
  assert.equal((await setUp(plan, { path: 'Other', name: 'Renamed' })).status, 400)
  assert.equal((await setUp(plan, { path: 'Other' })).status, 400)
  assert.deepEqual(paths((await report(plan)).waiting), ['Other'])
})

test('a folder made a set by hand stays one after a rule came and went', async () => {
  const plan = await addPlan(await addSource([...NAS, file('Shared/x')]))
  await setUp(plan, { path: 'Shared', state: 'active' })
  const { body } = await call<Plan>('POST', `/plans/${plan.id}/rules`, one('Shared'))
  await setUp(plan, { path: 'Shared', name: 'Shared things' })
  await call('DELETE', `/plans/${plan.id}/rules/${body.rules.at(-1)!.id}`)
  const now = await report(plan)
  assert.deepEqual([now.sets.find((s) => s.path === 'Shared')?.name, now.waiting.length], ['Shared things', 0])
})

// ---------------------------------------------------------------- names and limits

test('folders that differ only in case or end with a space are handled as they are', async () => {
  const plan = await addPlan(await addSource([file('Users/Bob/x'), file('Users/bob/x'), file('Users/Foo /x')]), { rules: [each('Users')] })
  const { body } = await setUp(plan, { path: 'Users/Bob', state: 'skipped' })
  assert.deepEqual(paths(body.sets), ['Users/Foo ', 'Users/bob'])
  assert.equal((await setUp(plan, { path: 'Users/Foo ', name: 'Foo' })).status, 200)
  assert.deepEqual(paths((await setUp(plan, { path: 'Users/Foo ', state: 'skipped' })).body.sets), ['Users/bob'])
})

test('a long skip list works, and an absurd pattern is refused', async () => {
  const source = await addSource(NAS)
  const many = Array.from({ length: 3000 }, (_, i) => `/Old/${i}`)
  const ok = await call<SetsReport>('POST', '/plans/preview', { source_id: source.id, rules: RULES, skip: [...many, '/Users/eva'] })
  assert.deepEqual([ok.status, ok.body.sets?.length], [200, 4])
  const refused = [['x'.repeat(300)], Array.from({ length: 300 }, (_, i) => `*.${i}`)]
  for (const skip of refused) assert.equal((await call('POST', '/plans/preview', { source_id: source.id, skip })).status, 400)
})

test('a source with a plan stays a folder', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source)
  assert.equal((await call('PATCH', `/discs/${source.id}`, { kind: 'disc' })).status, 409)
  assert.equal((await call('PATCH', `/discs/${source.id}`, { kind: 'folder', name: 'Still fine' })).status, 200)
  await call('DELETE', `/plans/${plan.id}`)
  assert.equal((await call('PATCH', `/discs/${source.id}`, { kind: 'disc' })).status, 200)
})

// ---------------------------------------------------------------- import

// Uploads a copy of the catalog as it is now, after `meanwhile` changed the live one.
async function importCopy(meanwhile: () => Promise<unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-atlas-copy-'))
  try {
    await db.backup(path.join(dir, 'copy.db'))
    await meanwhile()
    const up = await new Hono().route('/api', api).request('/api/import', {
      method: 'POST', headers: { 'X-Where-Is-It': 'import' }, body: fs.readFileSync(path.join(dir, 'copy.db')),
    })
    const check = (await up.json()) as { id: string; new_plans: string[] }
    const merged = await call<{ discs: number; plans: number }>('POST', `/import/${check.id}`, { mode: 'merge' })
    return { check, merged: merged.body }
  } finally {
    fs.rmSync(dir, { recursive: true })
  }
}

test('a deleted plan comes back from a backup that has nothing else new, also next to one of the same name', async () => {
  const source = await addSource(NAS)
  const [a, b] = [await addPlan(source, { name: 'Same', source_root: 'Z:' }), await addPlan(source, { name: 'Same', rules: [] })]
  const { check, merged } = await importCopy(async () => {
    for (const p of [a, b]) await call('DELETE', `/plans/${p.id}`)
  })
  assert.deepEqual([check.new_plans, merged.discs, merged.plans], [['Same', 'Same'], 0, 2])
  const back = (await call<PlanSummary[]>('GET', '/plans')).body.filter((p) => p.name === 'Same')
  assert.deepEqual(back.map((p) => p.source_root).sort(), ['', 'Z:'])
  const again = await importCopy(async () => {})
  assert.deepEqual([again.check.new_plans, again.merged.plans], [[], 0])
})

test('a plan is not attached to a disc that has the name of its source', async () => {
  const source = await addSource(NAS)
  const plan = await addPlan(source, { name: 'Misplaced' })
  const { check, merged } = await importCopy(async () => {
    await call('DELETE', `/plans/${plan.id}`)
    await call('PATCH', `/discs/${source.id}`, { kind: 'disc' })
  })
  assert.deepEqual([check.new_plans, merged.plans], [[], 0])
})

test('an imported plan keeps apart a source and a disc of the same name', async () => {
  const source = await addSource(NAS)
  const disc = (await sendScan({ name: source.name, notes: '', kind: 'disc' }, [NAS])).body as { id: number }
  const plan = await addPlan(source, { name: 'Twins' })
  await call('POST', `/plans/${plan.id}/discs`, { disc_ids: [disc.id] })
  await importCopy(() => call('DELETE', `/plans/${plan.id}`))
  const back = (await call<PlanSummary[]>('GET', '/plans')).body.find((p) => p.name === 'Twins')!
  assert.deepEqual([back.source_id, back.discs.map((d) => d.disc_id)], [source.id, [disc.id]])
})
