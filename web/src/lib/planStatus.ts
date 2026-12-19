import type { Disc, PlanDisc, PlanStatus, PlanSummary, StatusSet } from '@/lib/api'
import { formatBytes, scannedAt } from '@/lib/format'

// What the Backup status page says about a plan. The numbers come from the server.

const left = (s: Pick<StatusSet, 'files' | 'bytes' | 'offsite' | 'here'>) => ({
  files: s.files - s.offsite.files - s.here.files,
  bytes: s.bytes - s.offsite.bytes - s.here.bytes,
})

// How much of a set is offsite, 0 to 1; 1 only when every file is, also the empty ones.
export function setShare(s: StatusSet): number {
  if (s.offsite.files === s.files) return 1
  return s.bytes ? Math.min(s.offsite.bytes / s.bytes, 0.999) : 0
}

export function setStatus(s: StatusSet, nextNumber: number | null): { text: string; waiting: boolean } {
  const rest = left(s)
  if (!rest.files) return { text: s.here.files ? 'burned, still here' : 'protected', waiting: false }
  if (s.state === 'new') return { text: 'new, not confirmed', waiting: true }
  if (s.state === 'in_progress') return { text: 'in progress', waiting: false }
  if (s.on_next && nextNumber !== null) return { text: `on suggested disc ${nextNumber}`, waiting: false }
  return { text: `${formatBytes(rest.bytes)} waiting`, waiting: true }
}

export const leastProtectedFirst = (sets: StatusSet[]) =>
  [...sets].sort((a, b) => setShare(a) - setShare(b) || left(b).bytes - left(a).bytes || b.bytes - a.bytes)

export function notBackedUp(s: PlanStatus) {
  const waiting = s.sets.filter((x) => left(x).files)
  const newFolders = waiting.filter((x) => x.state === 'new').length
  return { ...left(s), sets: waiting.length - newFolders, newFolders }
}

// "Anna, Bence and Eva", "Anna, Bence, Eva and 2 more": the first names, out of `total`.
export function listNames(names: string[], total: number): string {
  const all = total > names.length ? [...names, `${(total - names.length).toLocaleString()} more`] : names
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : (all[0] ?? '')
}

export type Attention =
  | { kind: 'new'; folders: StatusSet[] }
  | { kind: 'next'; next: NonNullable<PlanStatus['next']> }
  | { kind: 'too_big'; count: number }
  | { kind: 'here'; discs: PlanDisc[] }
  | { kind: 'scan'; days: number }

const DAY = 24 * 60 * 60 * 1000

export function attention(plan: PlanSummary, status: PlanStatus, source: Disc, now = Date.now()): Attention[] {
  const folders = status.sets.filter((s) => s.state === 'new')
  const here = plan.discs.filter((d) => !d.offsite_at)
  const age = now - scannedAt(source)
  const list: Attention[] = []
  if (folders.length) list.push({ kind: 'new', folders })
  if (status.next) list.push({ kind: 'next', next: status.next })
  if (status.too_big) list.push({ kind: 'too_big', count: status.too_big })
  if (here.length) list.push({ kind: 'here', discs: here })
  if (age > plan.rescan_days * DAY) list.push({ kind: 'scan', days: Math.floor(age / DAY) })
  return list
}

// `plan` is what it was worked out for: an older object than the plan's own means it's out of date.
export type LoadedStatus = { plan: PlanSummary; data: PlanStatus | null; error: string | null }

// Without the plans that are gone: a new plan can get the id of a deleted one, or of one in a catalog
// that was replaced (`plans` is null then).
export function keepStatuses(old: Map<number, LoadedStatus>, plans: PlanSummary[] | null): Map<number, LoadedStatus> {
  const ids = new Set(plans?.map((p) => p.id))
  const kept = [...old].filter(([id]) => ids.has(id))
  return kept.length === old.size ? old : new Map(kept)
}
