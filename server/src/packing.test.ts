import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pack, type PackSet } from './packing.js'

// Sets as folders with file sizes. A disc holds 46 unless said otherwise, with 3 allowed to stay free.
type Folders = Record<string, number[]>
let ids = 0
const files = new Map<number, { id: number; size: number }[]>()
const names = new Map<number, string>()
function set(name: string, folders: Folders | number, split: 'whole' | 'may_split' = 'whole'): PackSet {
  return {
    path: name, name, split,
    folders: Object.entries(typeof folders === 'number' ? { all: [folders] } : folders).map(([folder, sizes]) => {
      const id = ++ids
      files.set(id, sizes.map((size, i) => ({ id: id * 1000 + i, size })))
      names.set(id, folder)
      return { id, files: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0) }
    }),
  }
}
const run = (sets: PackSet[], capacity = 46, slack = 3) => {
  const result = pack(sets, capacity, slack, (id) => files.get(id)!)
  // Always: nothing too full, and every file on one disc or too big.
  const seen: number[] = result.tooBig.map((f) => f.id)
  for (const d of result.discs) {
    assert.ok(d.bytes <= capacity, `${d.bytes} on a disc`)
    assert.equal(d.bytes, d.parts.reduce((sum, p) => sum + p.bytes, 0))
    for (const p of d.parts) for (const f of p.folders) seen.push(...(f.ids ?? files.get(f.id)!.map((x) => x.id)))
  }
  const all = sets.flatMap((s) => s.folders.flatMap((f) => files.get(f.id)!.map((x) => x.id)))
  assert.deepEqual(seen.sort((a, b) => a - b), all.sort((a, b) => a - b))
  return result
}
const show = (sets: PackSet[], capacity?: number, slack?: number) =>
  run(sets, capacity, slack).discs.map((d) => d.parts.map((p) => `${p.name} ${p.bytes}`).join(', '))

test('whole sets go biggest first, each on the first disc it fits on', () => {
  assert.deepEqual(show([set('a', 10), set('b', 30), set('c', 20), set('d', 16)]), ['b 30, d 16', 'c 20, a 10'])
  assert.deepEqual(show([]), [])
})

test('a whole set is never split to fill a gap, and the disc says why it stays empty', () => {
  const { discs } = run([set('Acme', 40), set('Eva', { x: [19], y: [19] })])
  assert.deepEqual(discs.map((d) => [d.parts.map((p) => p.name), d.left_for]), [[['Acme'], 'Eva'], [['Eva'], null]])
})

test('gaps bigger than the threshold are filled from sets that may split, in path order', () => {
  const events = set('Events', { '01': [2, 2], '02': [2, 2], '03': [2, 2], '04': [2, 2] }, 'may_split')
  // 6 free on Acme's disc: folder 01 leaves 2, which is fine, so 02 isn't cut.
  assert.deepEqual(show([set('Acme', 40), set('Eva', 38), events]), ['Acme 40, Events 4', 'Eva 38, Events 8', 'Events 4'])
  // 3 free is allowed.
  assert.deepEqual(show([set('Acme', 43), events]), ['Acme 43', 'Events 16'])
})

test('a folder is cut between files when leaving it out would leave too much free', () => {
  const { discs } = run([set('Acme', 36), set('Events', { big: [3, 3, 3, 3, 3] }, 'may_split')])
  assert.deepEqual(discs.map((d) => d.parts.map((p) => [p.name, p.files, p.whole, p.continues])), [
    [['Acme', 1, true, false], ['Events', 3, false, true]], [['Events', 2, false, false]],
  ])
})

test('a file that does not fit in the gap is passed over', () => {
  assert.deepEqual(show([set('Acme', 40), set('A', { x: [20], y: [5] }, 'may_split')]), ['Acme 40, A 5', 'A 20'])
  assert.deepEqual(show([set('Acme', 40), set('A', 20, 'may_split'), set('B', 5, 'may_split')]), ['Acme 40, B 5', 'A 20'])
})

test('sets that may split share discs one after another', () => {
  assert.deepEqual(show([set('A', { x: [30], y: [20] }, 'may_split'), set('B', { z: [10, 10] }, 'may_split')]), ['A 30, B 10', 'A 20, B 10'])
})

test('a set bigger than a disc is cut between folders, into as few discs as possible', () => {
  const harbor = set('Harbor', { a: [20], b: [20], c: [20], d: [20], e: [5, 5] })
  const { discs } = run([harbor])
  assert.deepEqual(discs.map((d) => d.parts[0].folders.map((f) => names.get(f.id))), [['a', 'b'], ['c', 'd'], ['e']])
  // Between folders alone this would take 3 discs.
  assert.deepEqual(show([set('Harbor', { a: [10, 10, 10], b: [10, 10, 10], c: [10, 10, 10] })], 50), ['Harbor 50', 'Harbor 40'])
})

test('the last part of a big set is a block like any other, and gaps on its discs are used too', () => {
  assert.deepEqual(show([set('Harbor', { a: [40], b: [40], c: [10] }), set('Anna', 36), set('tiny', 5)]), ['Harbor 40, tiny 5', 'Harbor 40', 'Anna 36, Harbor 10'])
})

test('files too big for the media are listed apart', () => {
  const { discs, tooBig } = run([set('Video', { a: [100, 5], b: [50] }), set('More', { c: [47, 1] }, 'may_split')])
  assert.deepEqual(tooBig.map((f) => f.size), [100, 50, 47])
  assert.deepEqual(discs.map((d) => d.parts.map((p) => `${p.name} ${p.bytes}`)), [['Video 5', 'More 1']])
})

test('a threshold bigger than the media, and empty files, are no problem', () => {
  assert.deepEqual(show([set('A', { x: [30, 30], y: [0] }, 'may_split')], 46, 100), ['A 30', 'A 30'])
  assert.deepEqual(show([set('A', 10, 'may_split'), set('B', 10, 'may_split')], 46, 46), ['A 10, B 10'])
  assert.deepEqual(show([set('A', { x: [0] }), set('B', { x: [0, 0] }, 'may_split')]), ['A 0, B 0'])
})

test('a set that may split goes whole on a disc with room before it gets one of its own', () => {
  assert.deepEqual(show([set('A', 44, 'may_split'), set('B', 1, 'may_split')]), ['A 44, B 1'])
  assert.deepEqual(show([set('A', 44), set('B', 1, 'may_split')]), ['A 44, B 1'])
})

test('a set is listed once on a disc, also when its last part fills a gap there', () => {
  const { discs } = run([set('Harbor', { a: [20], b: [20], c: [42], d: [5] })])
  assert.deepEqual(discs.map((d) => d.parts.map((p) => p.bytes)), [[45], [42]])
})

test('space is not said to be left free for a set that would fit there', () => {
  const { discs } = run([set('Harbor', { a: [30], b: [20] }), set('Anna', 15)])
  assert.deepEqual(discs.map((d) => d.left_for), [null, null])
})

test('very many files too big for the media are fine', () => {
  assert.equal(pack([set('A', { x: Array(200_000).fill(50) })], 46, 3, (id) => files.get(id)!).tooBig.length, 200_000)
})

test('a big set never takes more discs than cutting it anywhere would', () => {
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let i = 0; i < 500; i++) {
    const folders = Object.fromEntries(Array.from({ length: 1 + random(8) }, (_, f) => [`f${f}`, Array.from({ length: 1 + random(6) }, () => 1 + random(46))]))
    let [needed, free] = [1, 46]
    for (const size of Object.values(folders).flat()) {
      if (size > free) [needed, free] = [needed + 1, 46]
      free -= size
    }
    const { length } = run([set('Harbor', folders)]).discs // fewer when the last part fits in a gap
    assert.ok(length <= needed, `${length} instead of ${needed}: ${JSON.stringify(folders)}`)
  }
})

test('random sets keep to the rules', () => {
  let seed = 1
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let i = 0; i < 200; i++) {
    const sets = Array.from({ length: random(12) }, (_, s) =>
      set(`s${s}`, Object.fromEntries(Array.from({ length: 1 + random(6) }, (_, f) => [`f${f}`, Array.from({ length: 1 + random(5) }, () => random(i % 2 ? 25 : 55))])), random(2) ? 'whole' : 'may_split'))
    const { discs, tooBig } = run(sets, 46, [0, 3, 20, 46, 100][i % 5])
    for (const d of discs) assert.ok(d.parts.length && new Set(d.parts.map((p) => p.path)).size === d.parts.length)
    const big = new Set(tooBig.map((f) => Math.floor(f.id / 1000)))
    for (const s of sets) {
      if (s.split === 'may_split' || s.folders.some((f) => big.has(f.id))) continue
      const bytes = s.folders.reduce((sum, f) => sum + f.bytes, 0)
      const on = discs.filter((d) => d.parts.some((p) => p.path === s.path))
      if (bytes <= 46) assert.equal(on.length, 1, 'kept whole')
    }
  }
})
