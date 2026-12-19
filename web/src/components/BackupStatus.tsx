import { useState } from 'react'
import { CalendarClock, Disc3, FileWarning, FolderPlus, Loader2, RefreshCw, Truck, type LucideIcon } from 'lucide-react'
import { Card, PageHeader } from '@/components/PlanParts'
import { Button } from '@/components/ui/button'
import type { Disc, PlanDisc, PlanStatus, PlanSummary, StatusSet } from '@/lib/api'
import { textHue } from '@/lib/discs'
import { formatBytes, formatDate, formatDay, formatDayRange, plural, scannedAt } from '@/lib/format'
import { percentOf, reminderLabel, setPath } from '@/lib/plans'
import { attention, leastProtectedFirst, listNames, notBackedUp, setShare, setStatus, type Attention, type LoadedStatus } from '@/lib/planStatus'
import { useMedia } from '@/lib/useMedia'
import { cn } from '@/lib/utils'

const PAGE = 100
const WARN = 'text-amber-700 dark:text-amber-400'

// How a plan is doing: what is safe, what isn't yet, and what to do next.
export function BackupStatus({
  plan,
  plans,
  source,
  discs,
  status,
  onPlan,
  onOpenPlan,
  onShowNext,
  onDisc,
  onSets,
  onOffsite,
  onRescan,
  onRetry,
  onLibrary,
}: {
  plan: PlanSummary
  plans: PlanSummary[]
  source: Disc
  discs: Map<number, Disc>
  status: LoadedStatus | undefined
  onPlan: (id: number) => void
  onOpenPlan: () => void
  onShowNext: () => void // the plan's suggested discs
  onDisc: (number: number) => void
  onSets: () => void
  onOffsite: (plan: PlanSummary, discs: PlanDisc[]) => void
  onRescan: () => void
  onRetry: () => void
  onLibrary: () => void
}) {
  const data = status?.data
  const stale = status?.plan !== plan // of before the last change
  const failed = !stale && status?.error
  const actions = { new: onSets, next: onDisc, too_big: onShowNext, here: (list: PlanDisc[]) => onOffsite(plan, list), scan: onRescan }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-6 pt-5 pb-8">
        <PageHeader
          page="Backup status"
          title="Backup status"
          text={
            <>
              {plans.length === 1 && `${plan.name} · `}
              {source.name}, scanned {formatDate(scannedAt(source))}
              {data && ` · ${formatBytes(data.bytes)} in ${plural(plan.set_count, 'backup set')}`}
              {data && plan.waiting_count > 0 && ` and ${plural(plan.waiting_count, 'new folder')}`}
            </>
          }
          onLibrary={onLibrary}
        >
          {plans.length > 1 && (
            <select
              aria-label="Plan"
              className="h-9 max-w-60 rounded-md border border-input bg-card px-2.5 text-sm font-medium"
              value={plan.id}
              onChange={(e) => onPlan(Number(e.target.value))}
            >
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <Button type="button" variant="outline" onClick={onRescan}>
            <RefreshCw /> Rescan folder
          </Button>
          <Button type="button" onClick={onOpenPlan}>
            Open plan
          </Button>
        </PageHeader>
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[10px] border border-destructive/40 px-3.5 py-2.5 text-sm">
            <span className="flex-1">
              Couldn’t work out the status: {failed}
              {data && '. Below is what it was before.'}
            </span>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : (
          !data && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Comparing the discs with the last scan…
            </p>
          )
        )}
        {data && (
          <div className={cn('grid gap-4', (stale || failed) && 'opacity-50')}>
            <Tiles plan={plan} status={data} />
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
              <SetsTable sets={data.sets} next={data.next?.number ?? null} />
              <NeedsAttention items={attention(plan, data, source)} plan={plan} discs={discs} actions={actions} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Tiles({ plan, status }: { plan: PlanSummary; status: PlanStatus }) {
  const { media } = useMedia()
  const left = notBackedUp(status)
  const here = plan.discs.filter((d) => !d.offsite_at).length
  const inSets = [
    left.sets > 0 && `${left.sets.toLocaleString()} of ${plural(plan.set_count, 'set')}`,
    left.newFolders > 0 && plural(left.newFolders, 'new folder'),
  ].filter(Boolean)
  const tile = (label: string, value: string, text: string, more?: { warn?: boolean; bar?: number }) => (
    <Card className="flex flex-col gap-1 px-4 py-3.5">
      <h2 className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">{label}</h2>
      <p className={cn('text-2xl font-bold tracking-[-0.02em] tabular-nums', more?.warn && WARN)}>{value}</p>
      <p className="text-xs text-muted-foreground">{text}</p>
      {more?.bar !== undefined && <Bar share={more.bar} className="mt-1" />}
    </Card>
  )
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {tile(
        'Protected offsite',
        percentOf(status.offsite.bytes, status.bytes),
        `${formatBytes(status.offsite.bytes)} of ${formatBytes(status.bytes)}, on discs kept somewhere else`,
        { bar: status.offsite.bytes / (status.bytes || 1) },
      )}
      {tile(
        'Burned, still here',
        formatBytes(status.here.bytes),
        here ? `${plural(here, 'disc')} in the plan, not moved offsite yet` : 'No disc is waiting to be moved',
      )}
      {tile(
        'Not backed up',
        formatBytes(left.bytes),
        left.files
          ? `in ${inSets.join(' and ')}${status.oldest === null ? '' : ` · oldest change waiting since ${formatDay(status.oldest)}`}`
          : 'Every file is on a disc',
        { warn: left.files > 0 },
      )}
      {tile(
        'Discs in the plan',
        plan.discs.length.toLocaleString(),
        [media?.find((m) => m.id === plan.media_id)?.label, status.to_go ? `about ${status.to_go.toLocaleString()} more to finish` : 'no more to burn now']
          .filter(Boolean)
          .join(' · '),
      )}
    </div>
  )
}

const Bar = ({ share, className }: { share: number; className?: string }) => (
  <div className={cn('h-1.5 flex-1 overflow-hidden rounded-full bg-bar', className)}>
    <div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
  </div>
)

function SetsTable({ sets, next }: { sets: StatusSet[]; next: number | null }) {
  const [limit, setLimit] = useState(PAGE)
  const columns = 'grid grid-cols-[minmax(0,1fr)_56px_120px] items-center gap-3 px-4 sm:grid-cols-[minmax(0,1.3fr)_72px_minmax(0,1fr)_44px_150px]'
  return (
    <Card className="overflow-hidden">
      <div className="flex items-baseline gap-2 px-4 py-3">
        <h2 className="font-semibold">Backup sets</h2>
        <span className="text-[13px] text-muted-foreground">least protected first</span>
      </div>
      <div role="table" aria-label="Backup sets">
        <div role="row" className={cn(columns, 'border-y border-divider py-2 text-xs font-medium text-muted-foreground')}>
          <span role="columnheader">Set</span>
          <span role="columnheader" className="hidden text-right sm:block">Size</span>
          <span role="columnheader" className="text-right sm:text-left">
            <span className="hidden sm:inline">Protected </span>offsite
          </span>
          <span role="columnheader" className="hidden text-right sm:block">Discs</span>
          <span role="columnheader">Status</span>
        </div>
        {leastProtectedFirst(sets)
          .slice(0, limit)
          .map((s) => {
            const share = setShare(s)
            const { text, waiting } = setStatus(s, next)
            return (
              <div key={s.path} role="row" className={cn(columns, 'min-h-12 border-b border-row-line py-1.5 text-sm last:border-b-0')}>
                <span role="cell" className="flex min-w-0 items-center gap-2.5" title={setPath(s)}>
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: textHue(s.path) }} />
                  <span className="truncate font-medium">{s.name}</span>
                </span>
                <span role="cell" className="hidden text-right tabular-nums sm:block">{formatBytes(s.bytes)}</span>
                <span role="cell" className="flex items-center gap-2">
                  <Bar share={share} className="hidden sm:block" />
                  <span className="w-10 flex-1 text-right text-[13px] tabular-nums sm:flex-none">{percentOf(share, 1)}</span>
                </span>
                <span role="cell" className="hidden text-right tabular-nums sm:block">{s.discs.toLocaleString()}</span>
                <span role="cell" className={cn('text-[13px]', waiting ? WARN : 'text-muted-foreground')}>{text}</span>
              </div>
            )
          })}
      </div>
      {!sets.length && <p className="px-4 py-4 text-[13px] text-muted-foreground">No sets yet. Add a rule on the Backup sets page.</p>}
      {sets.length > limit && (
        <div className="border-t border-divider p-2 text-center">
          <Button type="button" variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE)}>
            Show more ({(sets.length - limit).toLocaleString()} left)
          </Button>
        </div>
      )}
    </Card>
  )
}

const NAMES = 3

function NeedsAttention({ items, plan, discs, actions }: {
  items: Attention[]
  plan: PlanSummary
  discs: Map<number, Disc>
  actions: { new: () => void; next: (number: number) => void; too_big: () => void; here: (discs: PlanDisc[]) => void; scan: () => void }
}) {
  const row = (item: Attention) => {
    switch (item.kind) {
      case 'new':
        return (
          <Item
            key="new" Icon={FolderPlus} tint="amber" action="Review" onAction={actions.new}
            title={`${plural(item.folders.length, 'new folder is', 'new folders are')} not in any backup set`}
            text={<span className="font-mono break-all">{listNames(item.folders.slice(0, NAMES).map(setPath), item.folders.length)}</span>}
          />
        )
      case 'next':
        return (
          <Item
            key="next" Icon={Disc3} tint="teal" action="Show disc" primary onAction={() => actions.next(item.next.number)}
            title={`Disc ${item.next.number} is the next suggested disc`}
            text={`${listNames(item.next.parts.slice(0, NAMES).map((p) => p.name), item.next.set_count)} · ${formatBytes(item.next.bytes)} of ${formatBytes(item.next.capacity)}`}
          />
        )
      case 'too_big':
        return (
          <Item
            key="too_big" Icon={FileWarning} tint="amber" action="Show" onAction={actions.too_big}
            title={`${plural(item.count, 'file is', 'files are')} too big for the plan’s media`}
            text="Pick bigger media on the plan’s page, or keep them somewhere else."
          />
        )
      case 'here': {
        const added = item.discs.map((d) => new Date(`${d.added_at.replace(' ', 'T')}Z`).getTime())
        const names = item.discs.slice(0, NAMES).map((d) => discs.get(d.disc_id)?.name ?? '')
        return (
          <Item
            key="here" Icon={Truck} tint="blue" action="Mark as offsite" onAction={() => actions.here(item.discs)}
            title={`${plural(item.discs.length, 'disc is', 'discs are')} burned but not offsite yet`}
            text={`${listNames(names, item.discs.length)} · added ${formatDayRange(added[0], added.at(-1)!)}`}
          />
        )
      }
      case 'scan':
        return (
          <Item
            key="scan" Icon={CalendarClock} tint="amber" action="Rescan" onAction={actions.scan}
            title={`The last scan is ${plural(item.days, 'day')} old`}
            text={`Changes since then aren’t counted. Reminder: ${reminderLabel(plan.rescan_days).toLowerCase()}.`}
          />
        )
    }
  }
  return (
    <Card className="overflow-hidden">
      <h2 className="px-4 py-3 font-semibold">Needs attention</h2>
      {items.length ? (
        <ul>{items.map(row)}</ul>
      ) : (
        <p className="border-t border-divider px-4 py-4 text-[13px] text-muted-foreground">Nothing to do right now.</p>
      )}
    </Card>
  )
}

const TINTS = {
  amber: 'bg-highlight text-highlight-foreground',
  teal: 'bg-selected text-selected-foreground',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
}

function Item({ Icon, tint, title, text, action, primary = false, onAction }: {
  Icon: LucideIcon
  tint: keyof typeof TINTS
  title: string
  text: React.ReactNode
  action: string
  primary?: boolean
  onAction: () => void
}) {
  return (
    <li className="flex items-center gap-3 border-t border-divider px-4 py-3">
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', TINTS[tint])}>
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{text}</p>
      </div>
      <Button type="button" size="sm" variant={primary ? 'default' : 'outline'} onClick={onAction}>
        {action}
      </Button>
    </li>
  )
}
