import { describe, expect, it } from 'vitest'
import type { BackupSet, Disc, PlanSummary, Rule, SuggestedDisc, WaitingSet } from '@/lib/api'
import { addSkip, costLabel, discPlans, groupDiscs, mediaInput, discsNeeded, discsToAdd, groupSets, insertRule, moveItem, offsiteDefaults, packingSettings, percentOf, rulePattern, ruleTitle, setPath, skipProblem, today, waitingHint } from '@/lib/plans'

const rule = (more: Partial<Rule>): Rule => ({ id: 1, path: 'Projects', mode: 'each', name: '', split: 'whole', when_closed: false, ...more })
const waiting = (more: Partial<WaitingSet>): WaitingSet => ({ path: 'Shared', name: 'Shared', loose: false, files: 1, bytes: 1, rule_id: null, ...more })
const set = (path: string, rule_id: number | null): BackupSet => ({ ...waiting({ path, rule_id }), split: 'whole', state: 'active', planned: true })

describe('rules', () => {
  it('shows what a rule covers', () => {
    expect(rulePattern(rule({}))).toBe('/Projects/*')
    expect(rulePattern(rule({ path: '' }))).toBe('/*')
    expect(rulePattern(rule({ path: 'Library/Ebooks', mode: 'one' }))).toBe('/Library/Ebooks')
    expect(rulePattern(rule({ path: '', mode: 'one' }))).toBe('/')
  })

  it('has a title, also without a name', () => {
    expect(ruleTitle(rule({ name: 'One set per project' }))).toBe('One set per project')
    expect(ruleTitle(rule({}))).toBe('One set per folder in Projects')
    expect(ruleTitle(rule({ path: '' }))).toBe('One set per folder')
    expect(ruleTitle(rule({ path: 'Library/Ebooks', mode: 'one' }))).toBe('Ebooks')
    expect(ruleTitle(rule({ path: '', mode: 'one' }))).toBe('Everything')
  })

  it('groups sets by their rule, with the ones made by hand apart', () => {
    const rules = [rule({ id: 7 }), rule({ id: 8, path: 'Users' })]
    const { byRule, byHand } = groupSets(rules, [set('Projects/a', 7), set('Shared', null), set('Projects/b', 7)])
    expect(byRule.get(7)!.map((s) => s.path)).toEqual(['Projects/a', 'Projects/b'])
    expect(byRule.get(8)).toEqual([])
    expect(byHand.map((s) => s.path)).toEqual(['Shared'])
  })

  it('puts a new rule before the broader ones that would take its folders', () => {
    const list = [rule({ path: 'Users' }), rule({ path: '' })]
    const added = (path: string) => insertRule(list, rule({ path })).map((r) => r.path)
    expect(added('Projects')).toEqual(['Users', 'Projects', ''])
    expect(added('Users/anna')).toEqual(['Users/anna', 'Users', ''])
    expect(added('Users2')).toEqual(['Users', 'Users2', ''])
    expect(added('')).toEqual(['Users', '', ''])
  })

  it('moves a rule up and down, and not past the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 1, 2)).toEqual(['a', 'b'])
  })
})

describe('folders in no set yet', () => {
  it('says why, and what happens next', () => {
    const rules = [rule({ id: 7, name: 'One set per project' })]
    expect(waitingHint(waiting({ path: 'Projects/Harbor', name: 'Harbor', rule_id: 7 }), rules)).toBe('Matches “One set per project”. Becomes the set Harbor.')
    expect(waitingHint(waiting({}), rules)).toMatch(/^Matches no rule/)
    expect(waitingHint(waiting({ loose: true }), rules)).toMatch(/^Only the files directly in this folder/)
  })

  it('shows paths from the root of the source', () => {
    expect(setPath({ path: 'Users/eva' })).toBe('/Users/eva')
    expect(setPath({ path: '' })).toBe('/')
  })
})

describe('always skip', () => {
  it('adds names and paths once', () => {
    expect(addSkip(['*.tmp'], ' *.bak ')).toEqual(['*.tmp', '*.bak'])
    expect(addSkip(['*.tmp'], '*.tmp')).toEqual(['*.tmp'])
    expect(addSkip([], 'Scratch/old/')).toEqual(['/Scratch/old'])
    expect(addSkip(['/Scratch'], '/Scratch/')).toEqual(['/Scratch'])
    expect(addSkip(['a'], '  ')).toEqual(['a'])
    expect(addSkip(['a'], '/')).toEqual(['a'])
  })

  it('warns about wildcards in a path, which would match nothing', () => {
    expect(skipProblem('/Users/*')).toMatch(/wildcards/)
    expect(skipProblem('*.tmp')).toBeNull()
    expect(skipProblem('/Scratch')).toBeNull()
  })
})

it('works out the fewest discs, with the safety margin', () => {
  const media = { usable_bytes: 100 }
  expect(discsNeeded(0, media, 1)).toBe(0)
  expect(discsNeeded(99, media, 1)).toBe(1)
  expect(discsNeeded(100, media, 1)).toBe(2)
  expect(discsNeeded(100, media, 0)).toBe(1)
})

it('reads the packing settings as typed, and refuses what is not a usable number', () => {
  const typed = { media_id: 3, margin: '1.5', slack: '3', label_prefix: ' BA- ' }
  expect(packingSettings(typed)).toEqual({ media_id: 3, margin_pct: 1.5, split_slack_bytes: 3e9, label_prefix: 'BA-' })
  for (const bad of [{ margin: '' }, { margin: '60' }, { margin: 'x' }, { slack: '-1' }, { slack: ' ' }]) {
    expect(packingSettings({ ...typed, ...bad })).toBeNull()
  }
})

describe('discs in plans', () => {
  const disc = (id: number, scanned_at: string, kind: Disc['kind'] = 'disc') => ({ id, kind, scanned_at, name: `d${id}` }) as Disc
  const plans = [{ id: 1, source_id: 9, discs: [{ disc_id: 2, added_at: '', offsite_at: null, location: '' }] }] as unknown as PlanSummary[]

  it('finds the plan a disc is in', () => {
    const { plan, disc: entry } = discPlans(plans).get(2)!
    expect([plan.id, entry.offsite_at]).toEqual([1, null])
    expect(discPlans(plans).has(3)).toBe(false)
  })

  it('offers what is in no plan and is not a source, newest first', () => {
    const list = [disc(1, '2026-01-01 10:00:00'), disc(2, '2026-01-02 10:00:00'), disc(3, '2026-01-03 10:00:00'), disc(9, '2026-01-04 10:00:00', 'folder'), disc(8, '2026-01-05 10:00:00', 'folder')]
    expect(discsToAdd(list, plans).map((d) => d.id)).toEqual([3, 1, 8]) // other folders last: a flash drive may be one
  })
})

it('never rounds up to everything or down to nothing', () => {
  expect([percentOf(0, 100), percentOf(1, 1000), percentOf(999, 1000), percentOf(5, 5), percentOf(0, 0)]).toEqual(['0%', '<1%', '99%', '100%', '0%'])
})

it('gives the local day for a date field', () => {
  expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
})

it('starts Mark as offsite with the date and place only when all the discs share them', () => {
  const d = (offsite_at: string | null, location = '') => ({ disc_id: 1, added_at: '', offsite_at, location })
  const start = (...discs: ReturnType<typeof d>[]) => offsiteDefaults(discs, '2026-12-31')
  expect(start(d('2026-01-10', 'Box 1'))).toEqual({ day: '2026-01-10', location: 'Box 1' })
  expect(start(d('2026-01-10', 'Box 1'), d('2026-01-10', 'Box 1'))).toEqual({ day: '2026-01-10', location: 'Box 1' })
  expect(start(d('2026-01-10', 'Box 1'), d(null))).toEqual({ day: '2026-12-31', location: '' })
})

describe('suggested discs', () => {
  const disc = (...names: string[]) => ({ bytes: names.length, set_count: names.length, parts: names.map((name) => ({ path: name, name })) }) as unknown as SuggestedDisc

  it('makes one row of discs that hold only parts of the same set', () => {
    const rows = groupDiscs([disc('Harbor'), disc('Harbor'), disc('Harbor', 'Anna'), disc('Eva'), disc('Bob')], 171)
    expect(rows.map((r) => [r.label, r.discs.length])).toEqual([['Disc 171–172', 2], ['Disc 173', 1], ['Disc 174', 1], ['Disc 175', 1]])
    expect(groupDiscs([], 1)).toEqual([])
  })
})

it('shows what discs cost', () => {
  expect(costLabel({ price_cents: 450 }, 64)).toBe((288).toLocaleString(undefined, { minimumFractionDigits: 2 }))
  expect(costLabel({ price_cents: null }, 64)).toBeNull()
})

it('reads a media as typed', () => {
  expect(mediaInput({ label: ' Flash ', gb: '128,5', price: '' })).toEqual({ label: 'Flash', usable_bytes: 128.5e9, price_cents: null })
  expect(mediaInput({ label: 'Flash', gb: '128', price: '4.5' })?.price_cents).toBe(450)
  for (const bad of [{ label: '', gb: '1', price: '' }, { label: 'x', gb: '0', price: '' }, { label: 'x', gb: '1', price: 'abc' }, { label: 'x', gb: '1', price: '-1' }, { label: 'x', gb: '1,000', price: '' }, { label: 'x', gb: '1.000', price: '' }, { label: 'x', gb: '1', price: '1,250' }]) {
    expect(mediaInput(bad)).toBeNull()
  }
})
