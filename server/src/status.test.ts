import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { Media, Plan } from './plans.js'
import type { PlanStatus } from './status.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const MB = 1_000_000
const file = (path: string, mb: number, modified: number | null = 5000) => ({ path, is_dir: false, size: mb * MB, modified })
let n = 0
const add = async (entries: unknown[], kind = 'disc', name = `${kind} ${++n}`) => (await sendScan({ name, notes: '', kind }, [entries])).body as Disc
async function addPlan(entries: unknown[], more: object = {}) {
  const source = await add(entries, 'folder')
  const media = (await call<Media>('POST', '/media-profiles', { label: '46 MB', usable_bytes: 46 * MB })).body
  const { body } = await call<Plan>('POST', '/plans', {
    name: `Plan ${n}`, source_id: source.id, media_id: media.id, margin_pct: 0, split_slack_bytes: 3 * MB,
    rules: [{ path: 'Users', mode: 'each' }, { path: 'Projects', mode: 'each', when_closed: true }], ...more,
  })
  return { plan: body, source }
}
const status = async (plan: Plan) => (await call<PlanStatus>('GET', `/plans/${plan.id}/status`)).body
const join = (plan: Plan, ...discs: Disc[]) => call('POST', `/plans/${plan.id}/discs`, { disc_ids: discs.map((d) => d.id) })
const setOf = (s: PlanStatus, name: string) => s.sets.find((x) => x.name === name)!

const NAS = [
  file('Users/anna/a.mov', 20), file('Users/anna/b.mov', 10), file('Users/eva/a.mov', 40),
  file('Projects/harbor/p.mov', 10), file('New/z.mov', 5),
]

test('says what is offsite, still here and not backed up, with the discs of each set', async () => {
  const { plan } = await addPlan(NAS)
  const [one, two] = [await add([file('anna/a.mov', 20)]), await add([file('anna/a.mov', 20), file('anna/b.mov', 10)])]
  await join(plan, one, two)
  await call('PATCH', `/plans/${plan.id}/discs`, { disc_ids: [one.id], offsite_at: '2026-12-01' })
  const s = await status(plan)
  assert.deepEqual([s.files, s.offsite.files, s.here.files], [5, 1, 1])
  assert.deepEqual(s.sets.map((x) => [x.name, x.state, x.discs, x.files - x.offsite.files - x.here.files]).sort(), [
    ['New', 'new', 0, 1], ['anna', 'planned', 2, 0], ['eva', 'planned', 0, 1], ['harbor', 'in_progress', 0, 1],
  ])
  await call('PUT', `/plans/${plan.id}/sets`, { path: 'Projects/harbor', state: 'closed' })
  assert.equal(setOf(await status(plan), 'harbor').state, 'planned')
  assert.equal((await call('GET', '/plans/99999/status')).status, 404)
})

test('names the next disc, how many are left, and the sets it finishes', async () => {
  const { plan } = await addPlan([...NAS, file('Users/big/1.mov', 30), file('Users/big/2.mov', 30)])
  const s = await status(plan)
  assert.equal(s.to_go, 4) // two for big, as its files don't fit together; eva; anna
  assert.equal(s.next!.number, 1)
  assert.deepEqual(s.next!.parts.map((p) => p.name), ['big'])
  assert.deepEqual(s.sets.filter((x) => x.on_next).map((x) => x.name), []) // big goes on after it
  await call('PATCH', `/plans/${plan.id}`, { skip: ['/Users/big'] })
  const t = await status(plan)
  assert.deepEqual([t.to_go, t.next!.parts.map((p) => p.name), t.sets.filter((x) => x.on_next).map((x) => x.name)], [2, ['eva'], ['eva']])
})

test('files too big for the media are counted, and keep their set off the next disc', async () => {
  const { plan } = await addPlan([file('Users/anna/a.mov', 60), file('Users/anna/b.mov', 1)])
  const s = await status(plan)
  assert.deepEqual([s.to_go, s.too_big, setOf(s, 'anna').on_next], [1, 1, false])
})

test('the oldest change waiting is of a file on no disc, also in a folder partly on one', async () => {
  const { plan } = await addPlan([
    file('Users/anna/a.mov', 20, 1000), file('Users/anna/b.mov', 10, 3000), file('Users/eva/c.mov', 5, 4000),
    file('Users/eva/d.mov', 5, null), file('Users/eva/e.mov', 5, 0), file('Users/eva/old.tmp', 5, 500),
  ])
  assert.equal((await status(plan)).oldest, 1000)
  const disc = await add([file('anna/a.mov', 20, 1000)])
  await join(plan, disc)
  assert.equal((await status(plan)).oldest, 3000)
  await join(plan, await add([file('anna/b.mov', 10, 3000)]))
  assert.equal((await status(plan)).oldest, 4000)
  await join(plan, await add([file('eva/c.mov', 5, 4000), file('eva/d.mov', 5), file('eva/e.mov', 5)]))
  const s = await status(plan)
  assert.deepEqual([s.oldest, s.to_go, s.next], [null, 0, null])
})

test('a change of media or its size shows right away', async () => {
  const { plan } = await addPlan(NAS)
  assert.equal((await status(plan)).to_go, 2)
  await call('PATCH', `/media-profiles/${plan.media_id}`, { usable_bytes: 200 * MB })
  assert.equal((await status(plan)).to_go, 1)
})
