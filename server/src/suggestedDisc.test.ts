import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { api } from './app.js'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { Media, Plan } from './plans.js'
import type { DiscPage } from './suggestedDisc.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const MB = 1_000_000
const file = (path: string, mb: number) => ({ path, is_dir: false, size: mb * MB, modified: Date.UTC(2026, 10, 3, 10) })
let n = 0
const add = async (entries: unknown[], kind = 'disc', name = `${kind} ${++n}`) => (await sendScan({ name, notes: '', kind }, [entries])).body as Disc
async function addPlan(entries: unknown[], more: object = {}) {
  const source = await add(entries, 'folder')
  const media = (await call<Media>('POST', '/media-profiles', { label: '46 MB', usable_bytes: 46 * MB })).body
  return (await call<Plan>('POST', '/plans', {
    name: `Plan ${n}`, source_id: source.id, media_id: media.id, margin_pct: 0, split_slack_bytes: 3 * MB,
    rules: [{ path: 'Users', mode: 'each' }, { path: 'Events', mode: 'one', split: 'may_split' }], ...more,
  })).body
}
const page = async (plan: Plan, number: number) => (await call<DiscPage>('GET', `/plans/${plan.id}/suggestions/${number}`)).body
const rows = (p: DiscPage) => p.rows.map((r) => [r.path, r.set, r.files, r.list?.map((f) => f.name) ?? 'whole'])
const csv = async (plan: Plan, number: number) => {
  const res = await api.request(`/plans/${plan.id}/suggestions/${number}/list.csv`)
  return { res, lines: new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer()).split('\r\n') }
}

test('lists the highest folders that go on the disc whole', async () => {
  const plan = await addPlan([
    file('Users/anna/2024/a.mov', 10), file('Users/anna/2025/05/b.mov', 10), file('Users/anna/c.mov', 5), file('Users/anna/2025/Thumbs.db', 1),
    file('Users/bence/a.mov', 20), file('Users/eva/a.mov', 40),
  ], { label_prefix: 'XY-' })
  const one = await page(plan, 1)
  assert.deepEqual([one.number, one.first, one.last, one.label], [1, 1, 2, 'XY-1'])
  assert.deepEqual(rows(one), [['Users/eva', 'Users/eva', 1, 'whole']])
  const two = await page(plan, 2)
  assert.deepEqual(rows(two), [['Users/anna', 'Users/anna', 3, 'whole'], ['Users/bence', 'Users/bence', 1, 'whole']])
  assert.deepEqual(two.parts.map((p) => [p.name, p.files]), [['anna', 3], ['bence', 1]])
  assert.equal(two.files, 4)
  assert.equal((await call('GET', `/plans/${plan.id}/suggestions/3`)).status, 404)
  assert.equal((await call('GET', `/plans/${plan.id}/suggestions/0`)).status, 400)
  assert.equal((await call('GET', '/plans/99999/suggestions/1')).status, 404)
})

test('a set split over discs lists its folders, and the files of a folder that is cut', async () => {
  const plan = await addPlan([
    file('Events/01/a.mov', 20), file('Events/02/a.mov', 10), file('Events/02/b.mov', 10), file('Events/02/c.mov', 20), file('Events/02/d.mov', 20),
  ])
  assert.deepEqual(rows(await page(plan, 1)), [['Events/01', 'Events', 1, 'whole'], ['Events/02', 'Events', 2, ['a.mov', 'b.mov']]])
  const second = await page(plan, 2)
  assert.deepEqual(rows(second), [['Events/02', 'Events', 2, ['c.mov', 'd.mov']]])
  assert.equal(second.rows[0].of, 4)
})

test('the files of a folder that is cut come with their size and date, and where the others go', async () => {
  const plan = await addPlan([file('Events/02/a.mov', 20), file('Events/02/b.mov', 20), file('Events/02/c.mov', 40), file('Events/02/d.mov', 30), file('Events/02/huge.mov', 90)])
  const [one, two, three] = await Promise.all([1, 2, 3].map(async (n) => (await page(plan, n)).rows[0]))
  assert.deepEqual(one.list, ['a.mov', 'b.mov'].map((name) => ({ name, size: 20 * MB, modified: Date.UTC(2026, 10, 3, 10) })))
  assert.deepEqual([one.files, one.of, one.rest], [2, 5, [{ disc: 2, files: 1 }, { disc: 3, files: 1 }]]) // the huge one fits nowhere
  assert.deepEqual(two.rest, [{ disc: 1, files: 2 }, { disc: 3, files: 1 }])
  assert.deepEqual(three.rest, [{ disc: 1, files: 2 }, { disc: 2, files: 1 }])
})

test('a folder holding something that stays out is not listed whole', async () => {
  const plan = await addPlan([
    file('Users/anna/a.mov', 1), file('Users/anna/Scratch/x.mov', 1), file('Users/anna/Keep/k.mov', 1),
    file('Users/eva/a.mov', 1), file('Users/eva/b.mov', 2), file('Users/eva/more/c.mov', 1),
    file('Users/joe/huge.mov', 60), file('Users/joe/ok.mov', 1),
  ], { skip: ['/Users/anna/Scratch', '*.tmp'] })
  await call('POST', `/plans/${plan.id}/discs`, { disc_ids: [(await add([file('eva/b.mov', 2)])).id] })
  assert.deepEqual(rows(await page(plan, 2)), [
    ['Users/anna', 'Users/anna', 1, ['a.mov']], ['Users/anna/Keep', 'Users/anna', 1, 'whole'],
    ['Users/eva', 'Users/eva', 1, ['a.mov']], ['Users/eva/more', 'Users/eva', 1, 'whole'],
    ['Users/joe', 'Users/joe', 1, ['ok.mov']],
  ])
})

test('files in the root of the source, and the whole source', async () => {
  const plan = await addPlan([file('a.mov', 1), file('x/b.mov', 1)], { rules: [{ path: '', mode: 'one' }] })
  assert.deepEqual(rows(await page(plan, 1)), [['', '', 2, 'whole']])
  const loose = await addPlan([file('a.mov', 1), file('x/b.mov', 1)], { rules: [{ path: '', mode: 'each' }] })
  await call('PUT', `/plans/${loose.id}/sets`, { path: '', state: 'active' })
  assert.deepEqual(rows(await page(loose, 1)).sort(), [['', '', 1, ['a.mov']], ['x', 'x', 1, 'whole']])
})

test('the CSV has every file, with paths as the source has them', async () => {
  const plan = await addPlan([file('Users/anna/2024/a, b.mov', 1), file('Users/anna/c.mov', 2), file('Users/anna/x.tmp', 2)])
  const { res, lines } = await csv(plan, 1)
  assert.equal(res.headers.get('content-type'), 'text/csv; charset=utf-8')
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="BA-1.csv"')
  assert.deepEqual(lines, ['\uFEFFpath,size,modified', '/Users/anna/c.mov,2000000,2026-11-03 10:00:00', '"/Users/anna/2024/a, b.mov",1000000,2026-11-03 10:00:00', ''])
  for (const [root, prefix] of [['Z:', 'Z:\\'], ['Z:\\', 'Z:\\'], ['\\\\nas\\office', '\\\\nas\\office\\'], ['/mnt/office/', '/mnt/office/'], ['/mnt/office', '/mnt/office/']]) {
    assert.equal((await call<Plan>('PATCH', `/plans/${plan.id}`, { source_root: ` ${root} ` })).body.source_root, root)
    assert.equal((await page(plan, 1)).prefix, prefix)
    assert.equal((await csv(plan, 1)).lines[1].split(',')[0], `${prefix}Users/anna/c.mov`.replaceAll('/', prefix.includes('\\') ? '\\' : '/'))
  }
  assert.equal((await call('PATCH', `/plans/${plan.id}`, { source_root: 5 })).status, 400)
  assert.equal((await api.request(`/plans/${plan.id}/suggestions/9/list.csv`)).status, 404)
})

test('a label that is no file name still makes one', async () => {
  const plan = await addPlan([file('Users/anna/a.mov', 1)], { label_prefix: 'Büro "A"/' })
  assert.equal((await csv(plan, 1)).res.headers.get('content-disposition'), 'attachment; filename="B_ro _A__1.csv"')
})

test('a folder is not whole either when what stays out is deep inside it', async () => {
  const skipping = await addPlan([file('Users/anna/a.mov', 1), file('Users/anna/b/c/k.mov', 1), file('Users/anna/b/c/Scratch/x.mov', 1)], { skip: ['/Users/anna/b/c/Scratch'] })
  assert.deepEqual(rows(await page(skipping, 1)), [['Users/anna', 'Users/anna', 1, ['a.mov']], ['Users/anna/b/c', 'Users/anna', 1, ['k.mov']]])
  const big = await addPlan([file('a.mov', 1), file('x/y/z/b.mov', 60), file('x/y/c.mov', 1), file('w/d.mov', 1)], { rules: [{ path: '', mode: 'one' }] })
  assert.deepEqual(rows(await page(big, 1)), [['', '', 1, ['a.mov']], ['w', '', 1, 'whole'], ['x/y', '', 1, ['c.mov']]])
})

test('whole folders never hold anything that is not on the disc', async () => {
  // Nested folders of random depth, cut over small discs: every row is checked against the CSV.
  let seed = 7
  const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max
  const files = Array.from({ length: 300 }, (_, i) => file(`Events/${Array.from({ length: random(5) }, () => `d${random(3)}/`).join('')}f${i}.mov`, 1 + random(4)))
  const plan = await addPlan(files)
  const { last } = await page(plan, 1)
  assert.ok(last > 10)
  for (let number = 1; number <= last; number++) {
    const onDisc = (await csv(plan, number)).lines.slice(1, -1).map((l) => l.split(',')[0].slice(1)).sort()
    const listed = (await page(plan, number)).rows.flatMap((r) =>
      r.list ? r.list.map((f) => `${r.path}/${f.name}`) : files.map((f) => f.path).filter((p) => p.startsWith(`${r.path}/`)))
    assert.deepEqual(listed.sort(), onDisc)
  }
})
