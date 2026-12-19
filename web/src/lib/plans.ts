import type { BackupSet, Disc, Media, MediaInput, PlanDisc, PlanSettings, PlanSummary, Rule, RuleInput, SuggestedDisc, WaitingSet } from '@/lib/api'
import { formatDay, plural } from '@/lib/format'

// Wording and small helpers for backup plans. The sets themselves are worked out on the server.

// What a new plan starts with: every folder at the top of the source is a set.
export const FIRST_RULE: RuleInput = { path: '', mode: 'each', name: '', split: 'whole', when_closed: false }
export const DEFAULT_SKIP = ['@eaDir', '#recycle', '.DS_Store', 'Thumbs.db', 'desktop.ini', '*.tmp']

const lastName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

// Where something is, from the root of the source.
export const setPath = ({ path }: { path: string }) => `/${path}`

// "/Projects/*" for a set per folder, "/Library/Ebooks" for one set.
export const rulePattern = ({ path, mode }: RuleInput) => (mode === 'one' ? `/${path}` : path ? `/${path}/*` : '/*')

export function ruleTitle({ path, mode, name }: RuleInput): string {
  if (name) return name
  if (mode === 'one') return lastName(path) || 'Everything'
  return path ? `One set per folder in ${lastName(path)}` : 'One set per folder'
}

export function groupSets(rules: Rule[], sets: BackupSet[]) {
  const byRule = new Map<number, BackupSet[]>(rules.map((r) => [r.id, []]))
  const byHand: BackupSet[] = [] // confirmed folders no rule covers
  for (const s of sets) ((s.rule_id !== null && byRule.get(s.rule_id)) || byHand).push(s)
  return { byRule, byHand }
}

// Adds a rule before the first one about a folder above it, which would take its folders. The server
// does the same for a plan that exists.
export function insertRule<T extends RuleInput>(rules: T[], rule: T): T[] {
  const broader = (r: T) => r.path !== rule.path && (r.path === '' || rule.path.startsWith(`${r.path}/`))
  const at = rules.findIndex(broader)
  return at < 0 ? [...rules, rule] : [...rules.slice(0, at), rule, ...rules.slice(at)]
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const next = list.filter((_, i) => i !== from)
  next.splice(to, 0, list[from])
  return next
}

export function waitingHint(w: WaitingSet, rules: Rule[]): string {
  const rule = rules.find((r) => r.id === w.rule_id)
  if (rule) return `Matches “${ruleTitle(rule)}”. Becomes the set ${w.name}.`
  if (w.loose) return 'Only the files directly in this folder. The folders next to them are handled on their own.'
  return 'Matches no rule. Make it its own set, add a rule for it, or skip it.'
}

// Adds a name pattern ("*.tmp") or, with a slash in it, a path ("/Scratch") to Always skip.
export function addSkip(skip: string[], text: string): string[] {
  const entry = text.trim()
  const clean = entry.includes('/') ? `/${entry.split('/').filter(Boolean).join('/')}` : entry
  return !clean || clean === '/' || skip.includes(clean) ? skip : [...skip, clean]
}

export const skipProblem = (text: string) =>
  text.includes('/') && /[*?]/.test(text) ? 'A path can’t have wildcards. Use a name such as *.tmp, or a whole path such as /Scratch.' : null

// The fewest discs the bytes could take; packing whole sets can need more.
export const discsNeeded = (bytes: number, media: Pick<Media, 'usable_bytes'>, marginPct: number) =>
  Math.ceil(bytes / (media.usable_bytes * (1 - marginPct / 100)))

export const REMINDERS: [number, string][] = [
  [1, 'Every day'],
  [7, 'Every week'],
  [14, 'Every two weeks'],
  [30, 'Every month'],
  [90, 'Every three months'],
]
export const reminderLabel = (days: number) => REMINDERS.find(([d]) => d === days)?.[1] ?? `Every ${plural(days, 'day')}`

export type PackingValues = { media_id: number; margin: string; slack: string; label_prefix: string } // numbers as typed

// What was typed, as settings; null when a number isn't usable.
export function packingSettings(
  v: PackingValues,
): Pick<PlanSettings, 'media_id' | 'margin_pct' | 'split_slack_bytes' | 'label_prefix'> | null {
  const margin = v.margin.trim() === '' ? NaN : Number(v.margin)
  const slack = v.slack.trim() === '' ? NaN : Number(v.slack)
  if (!(margin >= 0 && margin <= 50) || !(slack >= 0 && slack <= 1000)) return null
  return { media_id: v.media_id, margin_pct: margin, split_slack_bytes: Math.round(slack * 1e9), label_prefix: v.label_prefix.trim() }
}

// The plan each disc is in, by disc id. A disc is in one plan at most.
export const discPlans = (plans: PlanSummary[]) =>
  new Map<number, { plan: PlanSummary; disc: PlanDisc }>(plans.flatMap((plan) => plan.discs.map((disc) => [disc.disc_id, { plan, disc }])))

// What can be added to a plan, newest first. Folder sources come last: most are no backup, but a
// flash drive is scanned as one. What a plan protects can't be a copy.
export function discsToAdd(discs: Disc[], plans: PlanSummary[]): Disc[] {
  const taken = discPlans(plans)
  const sources = new Set(plans.map((p) => p.source_id))
  return discs
    .filter((d) => !taken.has(d.id) && !sources.has(d.id))
    .sort((a, b) => Number(a.kind === 'folder') - Number(b.kind === 'folder') || b.scanned_at.localeCompare(a.scanned_at))
}

// Rounded down, so only everything is 100%.
export function percentOf(part: number, whole: number): string {
  if (!part || !whole) return '0%'
  const percent = Math.floor((part / whole) * 100)
  return percent ? `${percent}%` : '<1%'
}

// "2026-12-31", here rather than in UTC.
export const today = (now = new Date()) =>
  [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')

// The day stored for an offsite disc, for display.
export const dayLabel = (day: string) => formatDay(new Date(`${day}T12:00:00`).getTime())

// What Mark as offsite starts with: the date and place the discs have, if it's the same for all.
export function offsiteDefaults(discs: PlanDisc[], now = today()): { day: string; location: string } {
  const [first] = discs
  const same = first?.offsite_at && discs.every((d) => d.offsite_at === first.offsite_at && d.location === first.location)
  return same ? { day: first.offsite_at!, location: first.location } : { day: now, location: '' }
}

// Suggested discs as rows: the discs a set fills on its own become one, "Disc 174–200".
export function groupDiscs(discs: SuggestedDisc[], firstNumber: number): { label: string; number: number; discs: SuggestedDisc[] }[] {
  const groups: { from: number; discs: SuggestedDisc[] }[] = []
  discs.forEach((disc, i) => {
    const last = groups.at(-1)
    const before = last?.discs[0]
    if (before && before.set_count === 1 && disc.set_count === 1 && before.parts[0].path === disc.parts[0].path) last.discs.push(disc)
    else groups.push({ from: firstNumber + i, discs: [disc] })
  })
  return groups.map(({ from, discs }) => ({ number: from, label: discs.length > 1 ? `Disc ${from}–${from + discs.length - 1}` : `Disc ${from}`, discs }))
}

// Without a currency, as prices are typed without one.
export const costLabel = (media: Pick<Media, 'price_cents'>, discs: number) =>
  media.price_cents === null ? null : ((media.price_cents * discs) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// A media as typed ("128,5" GB), or null when something isn't usable.
export function mediaInput(typed: { label: string; gb: string; price: string }): MediaInput | null {
  // "1,000" and "1.000" could be a thousand or one: not guessed.
  const number = (text: string) => (text.trim() && !/,\d{3}$|\.000$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN)
  const label = typed.label.trim()
  const gb = number(typed.gb)
  const price = typed.price.trim() ? number(typed.price) : null
  if (!label || !(gb >= 0.001 && gb <= 1e6) || (price !== null && !(price >= 0 && price <= 1e7))) return null
  return { label, usable_bytes: Math.round(gb * 1e9), price_cents: price === null ? null : Math.round(price * 100) }
}
