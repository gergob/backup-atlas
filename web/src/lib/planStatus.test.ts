import { describe, expect, it } from 'vitest'
import type { Disc, PlanStatus, PlanSummary, StatusSet } from '@/lib/api'
import { attention, keepStatuses, leastProtectedFirst, listNames, notBackedUp, setShare, setStatus } from '@/lib/planStatus'

const GB = 2 ** 30
const c = (files: number, gb: number) => ({ files, bytes: gb * GB })
const set = (more: Partial<StatusSet>): StatusSet => ({
  path: 'Users/anna', name: 'Anna', ...c(10, 10), offsite: c(0, 0), here: c(0, 0), discs: 0, state: 'planned', on_next: false, ...more,
})
const status = (more: Partial<PlanStatus>): PlanStatus => ({
  ...c(10, 10), offsite: c(0, 0), here: c(0, 0), sets: [], oldest: null, to_go: 0, next: null, too_big: 0, ...more,
})

describe('a set on the status page', () => {
  it('says where the rest of it is', () => {
    expect(setStatus(set({ offsite: c(10, 10) }), 171)).toEqual({ text: 'protected', waiting: false })
    expect(setStatus(set({ offsite: c(4, 4), here: c(6, 6) }), 171)).toEqual({ text: 'burned, still here', waiting: false })
    expect(setStatus(set({ offsite: c(6, 6), on_next: true }), 171)).toEqual({ text: 'on suggested disc 171', waiting: false })
    expect(setStatus(set({ offsite: c(6, 6), here: c(1, 1) }), 171)).toEqual({ text: '3.0 GB waiting', waiting: true })
    expect(setStatus(set({ state: 'new' }), 171)).toEqual({ text: 'new, not confirmed', waiting: true })
    expect(setStatus(set({ state: 'in_progress' }), 171)).toEqual({ text: 'in progress', waiting: false })
  })

  it('is protected by its files, as empty ones have no bytes', () => {
    const empty = { ...set({}), ...c(2, 0) }
    expect(setShare(empty)).toBe(0)
    expect(setStatus(empty, null).text).toBe('0 B waiting')
    expect(setShare({ ...empty, offsite: c(2, 0) })).toBe(1)
    expect(setShare(set({ offsite: c(5, 10) }))).toBeLessThan(1) // only empty files left
    expect(setShare(set({ offsite: c(5, 4) }))).toBe(0.4)
  })

  it('comes least protected first, and the one with most left among equals', () => {
    const sets = [set({ name: 'done', offsite: c(10, 10) }), set({ name: 'half', offsite: c(5, 5) }), set({ name: 'small', ...c(1, 1) }), set({ name: 'burned', ...c(50, 50), here: c(50, 50) }), set({ name: 'big', ...c(20, 20) })]
    expect(leastProtectedFirst(sets).map((s) => s.name)).toEqual(['big', 'small', 'burned', 'half', 'done'])
  })
})

it('counts what is not backed up, with the new folders apart', () => {
  const s = status({
    ...c(30, 30), offsite: c(5, 5), here: c(5, 5),
    sets: [set({ offsite: c(5, 5), here: c(5, 5) }), set({}), set({ state: 'new' })],
  })
  expect(notBackedUp(s)).toEqual({ files: 20, bytes: 20 * GB, sets: 1, newFolders: 1 })
})

it('lists a few names', () => {
  expect(listNames(['A'], 1)).toBe('A')
  expect(listNames(['A', 'B'], 2)).toBe('A and B')
  expect(listNames(['A', 'B', 'C'], 3)).toBe('A, B and C')
  expect(listNames(['A', 'B', 'C'], 5)).toBe('A, B, C and 2 more')
})

describe('needs attention', () => {
  const now = Date.parse('2026-12-12T12:00:00Z')
  const source = { scanned_at: '2026-12-11 12:00:00' } as Disc
  const plan = { rescan_days: 7, discs: [] as PlanSummary['discs'] } as PlanSummary
  const kinds = (p: PlanSummary, s: PlanStatus, src = source) => attention(p, s, src, now).map((a) => a.kind)

  it('has nothing to say when all is well', () => {
    expect(kinds(plan, status({}))).toEqual([])
  })

  it('lists new folders, the next disc, files too big and discs still here', () => {
    const disc = (disc_id: number, offsite_at: string | null) => ({ disc_id, offsite_at, added_at: '2026-12-01 10:00:00', location: '' })
    const s = status({ sets: [set({ state: 'new' }), set({})], next: { ...c(1, 1), number: 3, capacity: 2, set_count: 1, parts: [] }, too_big: 2 })
    const found = attention({ ...plan, discs: [disc(1, '2026-12-02'), disc(2, null)] }, s, source, now)
    expect(found.map((a) => a.kind)).toEqual(['new', 'next', 'too_big', 'here'])
    expect(found.flatMap((a) => (a.kind === 'new' ? a.folders.length : a.kind === 'here' ? a.discs.map((d) => d.disc_id) : []))).toEqual([1, 2])
  })

  it('asks for a rescan only past the reminder', () => {
    const scanned = (at: string) => kinds(plan, status({}), { scanned_at: at } as Disc)
    expect(scanned('2026-12-05 13:00:00')).toEqual([])
    expect(scanned('2026-12-05 11:00:00')).toEqual(['scan'])
    expect(attention(plan, status({}), { scanned_at: '2026-11-30 11:00:00' } as Disc, now)).toEqual([{ kind: 'scan', days: 12 }])
  })
})

it('forgets the status of plans that are gone, as a new plan can get their id', () => {
  const plan = (id: number) => ({ id }) as PlanSummary
  const old = new Map([1, 2].map((id) => [id, { plan: plan(id), data: status({}), error: null }]))
  expect([...keepStatuses(old, [plan(2)]).keys()]).toEqual([2])
  expect(keepStatuses(old, null).size).toBe(0) // the catalog was replaced
  expect(keepStatuses(old, [plan(1), plan(2), plan(3)])).toBe(old)
})
