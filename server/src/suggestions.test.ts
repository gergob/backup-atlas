import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { Media, Plan } from './plans.js'
import type { Suggestions } from './suggestions.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const MB = 1_000_000
const file = (path: string, mb: number) => ({ path, is_dir: false, size: mb * MB, modified: 1000 })
let n = 0
const add = async (entries: unknown[], kind = 'disc', name = `${kind} ${++n}`) => (await sendScan({ name, notes: '', kind }, [entries])).body as Disc
const media = async (mb: number) => (await call<Media>('POST', '/media-profiles', { label: `${mb} MB`, usable_bytes: mb * MB })).body
async function addPlan(entries: unknown[], more: object = {}) {
  const source = await add(entries, 'folder')
  const { body } = await call<Plan>('POST', '/plans', {
    name: `Plan ${n}`, source_id: source.id, media_id: (await media(46)).id, margin_pct: 0, split_slack_bytes: 3 * MB,
    rules: [{ path: 'Users', mode: 'each' }, { path: 'Events', mode: 'one', split: 'may_split' }, { path: 'Projects', mode: 'each', when_closed: true }], ...more,
  })
  return { plan: body, source }
}
const suggest = async (plan: Plan) => (await call<Suggestions>('GET', `/plans/${plan.id}/suggestions`)).body
const show = (s: Suggestions) => s.discs.map((d) => d.parts.map((p) => `${p.name} ${Math.round(p.bytes / MB)}`).join(', '))

const NAS = [
  file('Users/anna/a.mov', 40), file('Users/eva/1/a.mov', 19), file('Users/eva/2/b.mov', 19),
  file('Events/2025/x.mov', 4), file('Events/2026/y.mov', 4), file('Projects/harbor/p.mov', 10),
]

test('suggests discs for what is not backed up, and leaves open projects for later', async () => {
  const { plan } = await addPlan(NAS)
  const s = await suggest(plan)
  assert.deepEqual(show(s), ['anna 40, Events 4', 'eva 38, Events 4'])
  assert.deepEqual([s.to_burn.files, s.later.files, s.waiting.files, s.first_number], [5, 1, 0, 1])
  await call('PUT', `/plans/${plan.id}/sets`, { path: 'Projects/harbor', state: 'closed' })
  assert.deepEqual([(await suggest(plan)).to_burn.files, (await suggest(plan)).later.files], [6, 0])
  assert.equal((await call('GET', '/plans/99999/suggestions')).status, 404)
})

test('folders waiting to be confirmed are in no suggestion', async () => {
  const { plan } = await addPlan([...NAS, file('New/z.mov', 5)])
  const s = await suggest(plan)
  assert.deepEqual([s.to_burn.files, s.waiting.files], [5, 1])
})

test('what is on a disc in the plan is left out, here or offsite', async () => {
  const { plan } = await addPlan(NAS, { label_prefix: 'BA-' })
  const disc = await add([file('anna/a.mov', 40), file('eva/1/a.mov', 19)], 'disc', 'BA-170')
  await call('POST', `/plans/${plan.id}/discs`, { disc_ids: [disc.id] })
  const s = await suggest(plan)
  assert.deepEqual(show(s), ['eva 19, Events 8'])
  assert.equal(s.first_number, 171) // goes on from the labels
  await call('DELETE', `/plans/${plan.id}/discs/${disc.id}`)
  assert.equal((await suggest(plan)).discs.length, 2)
})

test('a disc with many sets lists the biggest', async () => {
  const { plan } = await addPlan(Array.from({ length: 30 }, (_, i) => file(`Users/u${i}/a.jpg`, 0.5 + i / 100)))
  const [disc] = (await suggest(plan)).discs
  assert.deepEqual([disc.set_count, disc.parts.length, disc.parts[0].name, disc.files], [30, 12, 'u29', 30])
})

test('a disc name may go on after its number', async () => {
  const { plan } = await addPlan(NAS, { label_prefix: 'BX-' })
  for (const name of ['BX-170 Anna', 'bx-9', 'BX-2026 12 1234567', 'BX-old']) {
    await call('POST', `/plans/${plan.id}/discs`, { disc_ids: [(await add([file('zzz/q.mov', 1)], 'disc', name)).id] })
  }
  assert.equal((await suggest(plan)).first_number, 2027)
})

test('skipped files are not suggested', async () => {
  const { plan } = await addPlan([...NAS, file('Users/anna/b.tmp', 3)], { skip: ['*.tmp', '/Users/eva'] })
  assert.deepEqual(show(await suggest(plan)), ['anna 40, Events 4', 'Events 4'])
})

test('every media is simulated, with the margin kept free', async () => {
  const [small, big] = [await media(30), await media(200)]
  const { plan } = await addPlan(NAS)
  const of = (s: Suggestions, m: Media) => s.media.find((x) => x.media_id === m.id)!
  let s = await suggest(plan)
  assert.deepEqual([of(s, big).discs, Math.round(of(s, big).fill * 100), of(s, big).too_big], [1, 43, 0])
  assert.deepEqual([of(s, small).discs, of(s, small).too_big], [2, 1]) // anna's file doesn't fit
  await call('PATCH', `/plans/${plan.id}`, { media_id: small.id })
  s = await suggest(plan)
  assert.deepEqual(s.too_big.map((f) => [f.path, f.size, f.fits]), [['Users/anna/a.mov', 40 * MB, '46 MB']])
  assert.equal(s.discs.length, 2)
  await call('PATCH', `/plans/${plan.id}`, { media_id: big.id, margin_pct: 50 })
  s = await suggest(plan)
  assert.ok(s.capacity <= 100 * MB && s.capacity > 99 * MB)
})
