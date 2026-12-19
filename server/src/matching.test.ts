import './testing.js'
import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { db, migrate } from './db.js'
import type { Disc } from './discs.js'
import type { AddPreview, PlanCoverage } from './coverage.js'
import type { Plan, PlanSummary } from './plans.js'
import { api } from './app.js'
import { call, sendScan } from './testing-api.js'

before(() => migrate(db, false))

const K = 2048
// Each size stands for different contents.
const file = (path: string, size = K, more = {}) => ({ path, is_dir: false, size, modified: 1000, ...more })
let n = 0
const add = async (entries: unknown[], kind = 'disc') => (await sendScan({ name: `${kind} ${++n}`, notes: '', kind }, [entries])).body as Disc
async function addPlan(entries: unknown[], more: object = {}) {
  const source = await add(entries, 'folder')
  const { body } = await call<Plan>('POST', '/plans', { name: `Plan ${n}`, source_id: source.id, rules: [{ path: 'Users', mode: 'each' }, { path: '', mode: 'each' }], ...more })
  return { plan: body, source }
}
const preview = async (plan: Plan, disc: Disc, checked: Disc[] = [disc]) =>
  (await call<AddPreview>('POST', `/plans/${plan.id}/discs/preview`, { disc_ids: checked.map((d) => d.id), show: disc.id })).body
const join = (plan: Plan, ...discs: Disc[]) => call<{ error?: string }>('POST', `/plans/${plan.id}/discs`, { disc_ids: discs.map((d) => d.id) })
const coverage = async (plan: Plan) => (await call<PlanCoverage>('GET', `/plans/${plan.id}/coverage`)).body
// "Users/anna 2/3": covered files of the sets that have any.
const covered = (c: PlanCoverage) => c.sets.filter((s) => s.here.files + s.offsite.files).map((s) => `${s.path} ${s.here.files + s.offsite.files}/${s.files}`)
const after = async (entries: unknown[], discEntries: unknown[], more: object = {}) => {
  const { plan } = await addPlan(entries, more)
  const disc = await add(discEntries)
  const p = await preview(plan, disc)
  await join(plan, disc)
  return { plan, disc, p, covered: covered(await coverage(plan)) }
}

const NAS = [
  file('Users/anna/2024/a.jpg', 1001), file('Users/anna/2024/b.jpg', 1002), file('Users/anna/c.txt', 1003),
  file('Users/eva/2024/a.jpg', 2001), file('Users/eva/d.txt', 2002),
  file('Ebooks/x/e.epub', 3001),
]

test('a disc covers the files it holds, wherever in the source its folders came from', async () => {
  for (const prefix of ['', 'Users/']) {
    const strip = (p: string) => p.slice('Users/'.length - prefix.length)
    const disc = NAS.filter((f) => f.path.startsWith('Users/anna')).map((f) => ({ ...f, path: strip(f.path) }))
    assert.deepEqual((await after(NAS, disc)).covered, ['Users/anna 3/3'], prefix)
  }
})

test('case and the way accents are stored do not matter', async () => {
  const { covered } = await after([file('Users/eva/Képek/Ó.jpg'.normalize('NFC'))], [file('EVA/Képek/Ó.JPG'.normalize('NFD'))])
  assert.deepEqual(covered, ['Users/eva 1/1'])
})

test('the same name and size in another folder is not enough', async () => {
  assert.deepEqual((await after(NAS, [file('Other/a.jpg', 1001), file('b.jpg', 1002)])).covered, [])
  assert.deepEqual((await after(NAS, [file('anna/2023/a.jpg', 1001)])).covered, [])
})

test('a file on the disc covers one file, in the folder the rest of the disc came from', async () => {
  const twins = [file('Users/anna/2024/a.jpg', 1), file('Users/eva/2024/a.jpg', 1), file('Users/eva/2024/b.jpg', 2)]
  assert.deepEqual((await after(twins, [file('2024/a.jpg', 1), file('2024/b.jpg', 2)])).covered, ['Users/eva 2/2'])
})

test('two copies of a folder in the source are both covered, also when one changed a little or is skipped', async () => {
  const anna = (top: string, names = ['a', 'b', 'c']) => names.map((x, i) => file(`${top}/anna/2024/${x}.jpg`, 10 + i))
  const disc = anna('x').map((f) => ({ ...f, path: f.path.slice(2) }))
  const { covered } = await after([...anna('#recycle'), ...anna('Old'), ...anna('Users', ['a', 'b', 'new'])], disc)
  assert.deepEqual(covered, ['Old 3/3', 'Users/anna 2/3'])
  const flat = disc.map((f) => ({ ...f, path: f.path.slice('anna/2024/'.length) }))
  assert.deepEqual((await after([...anna('#recycle'), ...anna('Users')], flat)).covered, ['Users/anna 3/3'])
})

test('a copy of a folder covers the files beside it too', async () => {
  const anna = (top: string) => [file(`${top}anna/2024/a.jpg`, 10), file(`${top}anna/2024/b.jpg`, 11), file(`${top}anna/c.txt`, 12)]
  const disc = anna('').map((f) => ({ ...f, path: f.path.slice('anna/'.length) }))
  assert.deepEqual((await after([...anna('Old/'), ...anna('Users/')], disc)).covered, ['Old 3/3', 'Users/anna 3/3'])
})

test('another folder with the same names and sizes, but other dates, is no copy', async () => {
  const pictures = (top: string, modified: number) => [0, 1, 2].map((i) => file(`${top}2024/IMG_${i}.BMP`, 500, { modified: modified + i * 60_000 }))
  const source = [...pictures('Users/anna/', 1e12), ...pictures('Users/eva/', 2e12)]
  assert.deepEqual((await after(source, pictures('', 2e12 + 1000))).covered, ['Users/eva 3/3']) // a disc may round dates
  assert.deepEqual((await after(source, pictures('', 1e12))).covered, ['Users/anna 3/3'])
  // Burned without keeping the dates: still one folder only.
  assert.equal((await after(source, pictures('', 3e12))).covered.length, 1)
})

test('a skipped folder is never where a disc came from', async () => {
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  const old = names.map((x, i) => file(`Old/anna/${x}.jpg`, 10 + i))
  const live = names.map((x, i) => file(`Users/anna/${x}.jpg`, i < 2 ? 10 + i : 900 + i))
  const { p, covered } = await after([...old, ...live], old.map((f) => ({ ...f, path: f.path.slice(4) })), { skip: ['/Old'] })
  assert.deepEqual(covered, ['Users/anna 2/6'])
  assert.equal(p.disc.differs_count, 4)
})

test('a folder on the disc may hold files from several folders', async () => {
  const two = [file('Users/anna/Photos/a.jpg', 1), file('Users/eva/Photos/b.jpg', 2)]
  assert.deepEqual((await after(two, [file('Photos/a.jpg', 1), file('Photos/b.jpg', 2)])).covered, ['Users/anna 1/1', 'Users/eva 1/1'])
})

test('files at the top of the disc count when the disc was made from inside a folder', async () => {
  assert.deepEqual((await after(NAS, [file('2024/a.jpg', 1001), file('2024/b.jpg', 1002), file('c.txt', 1003)])).covered, ['Users/anna 3/3'])
  assert.deepEqual((await after(NAS, [file('a.jpg', 1001), file('b.jpg', 1002)])).covered, ['Users/anna 2/3'])
  const { plan } = await addPlan([file('root.txt', 7), file('Users/anna/x')])
  const disc = await add([file('root.txt', 7)])
  assert.equal((await preview(plan, disc)).after.here.files, 1)
})

test('files at the top of the disc belong to the folder its other folders came from', async () => {
  const source = [file('Users/anna/2024/a.jpg', 1), file('Users/anna/c.txt', 2), file('Users/eva/c.txt', 2, { modified: 9e9 }), file('Users/eva/d.txt', 3, { modified: 9e9 })]
  assert.deepEqual((await after(source, [file('2024/a.jpg', 1), file('c.txt', 2), file('d.txt', 3)])).covered, ['Users/anna 2/2'])
})

test('accents and case do not matter at the top of the disc either', async () => {
  const source = [file('Users/eva/2024/a.jpg', 1), file('Users/eva/Képek.zip'.normalize('NFC'), 2)]
  assert.deepEqual((await after(source, [file('2024/a.jpg', 1), file('KÉPEK.zip'.normalize('NFD'), 2)])).covered, ['Users/eva 2/2'])
  const loose = [file('Users/eva/á.jpg'.normalize('NFC'), 1), file('Users/eva/é.jpg'.normalize('NFC'), 2)]
  assert.deepEqual((await after(loose, [file('á.jpg'.normalize('NFD'), 1), file('É.jpg'.normalize('NFD'), 2)])).covered, ['Users/eva 2/2'])
})

test('files inside a ZIP on the disc count, by their path in the ZIP', async () => {
  const zip = [file('backup/anna.zip', 999, { is_archive: true }), file('backup/anna.zip/anna/2024/a.jpg', 1001), file('backup/anna.zip/anna/c.txt', 1003)]
  const { covered, p } = await after(NAS, zip)
  assert.deepEqual(covered, ['Users/anna 2/3'])
  assert.equal(p.disc.nothing.files, 0)
})

test('a ZIP in the source is one file', async () => {
  const zip = [file('Users/anna/old.zip', 500, { is_archive: true }), file('Users/anna/old.zip/in/x.txt', 5)]
  assert.deepEqual((await after(zip, [file('anna/old.zip', 500)])).covered, ['Users/anna 1/1'])
  assert.deepEqual((await after(zip, [file('in/x.txt', 5)])).covered, [])
})

test('changed files are listed and stay uncovered; what matches nothing is counted', async () => {
  const { covered, p } = await after(NAS, [file('anna/2024/a.jpg', 1001), file('anna/c.txt', 999), file('Movies/m.mkv', 5000)])
  assert.deepEqual(covered, ['Users/anna 1/3'])
  assert.deepEqual([p.disc.differs_count, p.disc.differs], [1, [{ path: 'anna/c.txt', size: 999, source_path: 'Users/anna/c.txt', source_size: 1003 }]])
  assert.deepEqual(p.disc.nothing, { files: 1, bytes: 5000 })
  assert.deepEqual(p.disc.sets.map((s) => [s.path, s.files, s.before.files, s.after.files]), [['Users/anna', 3, 0, 1]])
})

test('a changed file is not listed when another disc has it as it is now', async () => {
  const { plan } = await addPlan(NAS)
  const old = await add([file('anna/2024/a.jpg', 1001), file('anna/c.txt', 999)])
  const now = await add([file('anna/2024/b.jpg', 1002), file('anna/c.txt', 1003)])
  assert.equal((await preview(plan, old)).disc.differs_count, 1)
  assert.equal((await preview(plan, old, [old, now])).disc.differs_count, 0)
  await join(plan, now)
  assert.equal((await preview(plan, old)).disc.differs_count, 0)
})

test('skipped files and folders never count', async () => {
  const entries = [...NAS, file('Users/anna/t.tmp', 9), file('Users/eva/@eaDir/z', 8)]
  const { plan, p } = await after(entries, entries, { skip: ['*.tmp', '@eaDir', '/Ebooks'] })
  const c = await coverage(plan)
  assert.deepEqual([c.files, c.here.files, c.offsite.files, p.after.here.files], [5, 5, 0, 5])
})

test('nothing counts until a disc is added, and removing it undoes that', async () => {
  const { plan } = await addPlan(NAS)
  const disc = await add([file('anna/c.txt', 1003)])
  const p = await preview(plan, disc)
  assert.deepEqual([p.before.here, p.after.here], [{ files: 0, bytes: 0 }, { files: 1, bytes: K }])
  assert.equal((await preview(plan, disc, [])).after.here.files, 0)
  assert.equal((await coverage(plan)).here.files, 0)
  assert.equal((await join(plan, disc)).status, 200)
  const listed = async () => (await call<PlanSummary[]>('GET', '/plans')).body.find((x) => x.id === plan.id)!.discs.map((d) => d.disc_id)
  assert.deepEqual([(await coverage(plan)).here.files, await listed()], [1, [disc.id]])
  assert.equal((await call('DELETE', `/plans/${plan.id}/discs/${disc.id}`)).status, 204)
  assert.deepEqual([(await coverage(plan)).here.files, await listed()], [0, []])
  assert.equal((await call('DELETE', `/plans/${plan.id}/discs/${disc.id}`)).status, 404)
})

test('a disc is in one plan at most, and adding is all or nothing', async () => {
  const { plan, source } = await addPlan(NAS)
  const other = await addPlan(NAS)
  const [a, b] = [await add([file('anna/c.txt', 1003)]), await add([file('eva/d.txt', 2002)])]
  await join(other.plan, a)
  assert.equal((await join(plan, b, a)).status, 409)
  assert.equal((await join(plan, { id: 999999 } as Disc)).status, 404)
  assert.equal((await join(plan, source)).status, 400)
  assert.equal((await join(plan)).status, 400)
  assert.equal((await coverage(plan)).discs.length, 0)
})

test('two copies of a file count once, as offsite when one of them is', async () => {
  const { plan } = await addPlan(NAS)
  const [a, b] = [await add([file('anna/c.txt', 1003), file('anna/2024/a.jpg', 1001)]), await add([file('anna/c.txt', 1003)])]
  await join(plan, a, b)
  const mark = (body: object) => call<{ error?: string }>('PATCH', `/plans/${plan.id}/discs`, body)
  assert.equal((await mark({ disc_ids: [b.id], offsite_at: '2026-12-12', location: ' Bank box 2 ' })).status, 200)
  const c = await coverage(plan)
  assert.deepEqual([c.here.files, c.offsite.files, c.files], [1, 1, 6])
  assert.deepEqual(c.discs.map((d) => [d.disc_id, d.offsite_at, d.location]), [[a.id, null, ''], [b.id, '2026-12-12', 'Bank box 2']])
  await mark({ disc_ids: [b.id], offsite_at: null })
  assert.equal((await coverage(plan)).offsite.files, 0)
  assert.equal((await mark({ disc_ids: [b.id], offsite_at: 'soon' })).status, 400)
  assert.equal((await mark({ disc_ids: [999999], offsite_at: null })).status, 404)
})

test('coverage follows a rescan of the source and of the disc', async () => {
  const { plan, source } = await addPlan(NAS)
  const disc = await add([file('anna/c.txt', 1003)])
  await join(plan, disc)
  assert.equal((await coverage(plan)).here.files, 1)
  await sendScan({ disc_id: source.id }, [NAS.map((f) => (f.path === 'Users/anna/c.txt' ? { ...f, size: 1 } : f))])
  assert.equal((await coverage(plan)).here.files, 0)
  await sendScan({ disc_id: disc.id }, [[file('anna/c.txt', 1), file('eva/d.txt', 2002)]])
  assert.equal((await coverage(plan)).here.files, 2)
  await call('DELETE', `/discs/${disc.id}`)
  assert.deepEqual([(await coverage(plan)).here.files, (await coverage(plan)).discs.length], [0, 0])
})

test('the CSV export says which plan a disc is in', async () => {
  const { plan } = await addPlan([file('Users/anna/csv-test.txt', 5)], { name: 'Csv plan' })
  const disc = await add([file('anna/csv-test.txt', 5)])
  await join(plan, disc)
  await call('PATCH', `/plans/${plan.id}/discs`, { disc_ids: [disc.id], offsite_at: '2026-12-01', location: 'Bank, box 2' })
  const lines = (await (await api.request('/export.csv')).text()).split('\r\n')
  assert.match(lines[0], /,camera,plan,offsite,location$/)
  const rows = lines.filter((l) => l.includes('csv-test.txt'))
  assert.ok(rows.some((l) => l.endsWith(',Csv plan,2026-12-01,"Bank, box 2"')), rows.join('\n'))
  assert.ok(rows.some((l) => l.endsWith(',,,')), rows.join('\n'))
})
