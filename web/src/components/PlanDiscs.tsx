import { useEffect, useState } from 'react'
import { Building2, ChevronDown, ClipboardList, Loader2, MapPin, MoreHorizontal, Plus, X } from 'lucide-react'
import { DiscGlyph } from '@/components/Glyphs'
import { Card, Chip } from '@/components/PlanParts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { api, type Disc, type PlanCoverage, type PlanDisc, type PlanSummary } from '@/lib/api'
import { formatBytes, plural } from '@/lib/format'
import { dayLabel, percentOf } from '@/lib/plans'
import { cn } from '@/lib/utils'

// What can be done with a disc in a plan. `act` reports errors and fetches the plans again.
export type DiscActions = {
  onOffsite: (plan: PlanSummary, discs: PlanDisc[]) => void // asks since when and where
  act: (action: () => Promise<unknown>) => Promise<void>
}

const PAGE = 100

// On a plan's page: how much of the source its discs cover, and the discs.
export function PlanDiscs({
  plan,
  discs,
  onAdd,
  onOpenDisc,
  onOffsite,
  act,
}: {
  plan: PlanSummary // a new object after every change to the catalog or the plans
  discs: Map<number, Disc>
  onAdd: () => void
  onOpenDisc: (disc: Disc) => void
} & DiscActions) {
  const [result, setResult] = useState<{ plan: PlanSummary; coverage: PlanCoverage } | null>(null)
  const [failed, setFailed] = useState<{ plan: PlanSummary; message: string } | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => {
    const controller = new AbortController()
    api.planCoverage(plan.id, controller.signal).then(
      (coverage) => setResult({ plan, coverage }),
      (e: Error) => !controller.signal.aborted && setFailed({ plan, message: e.message }),
    )
    return () => controller.abort()
  }, [plan])

  const error = failed?.plan === plan ? failed.message : null
  const stale = result?.plan !== plan // of before the last change
  const chosen = plan.discs.filter((d) => picked.has(d.disc_id)) // what was removed meanwhile drops out
  const toggle = (id: number) =>
    setPicked((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <Card>
      <div className="grid gap-4 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-semibold">Discs in the plan</h2>
          {chosen.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={() => onOffsite(plan, chosen)}>
              <Building2 /> Mark {plural(chosen.length, 'disc')} as offsite
            </Button>
          )}
          <Button type="button" size="sm" onClick={onAdd}>
            <Plus /> Add discs to plan
          </Button>
        </div>
        {result && (
          <div className={cn(stale && 'opacity-50')}>
            <CoverageBar coverage={result.coverage} />
          </div>
        )}
        {stale && (error ? (
          <p className="text-sm text-destructive">Couldn’t work out what the discs cover: {error}</p>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Comparing the discs with the last scan…
          </p>
        ))}
      </div>
      {!plan.discs.length && (
        <p className="border-t border-divider px-5 py-4 text-[13px] text-muted-foreground">
          No discs yet. Burn one with your own tool, scan it with Add disc, then add it here. A scanned disc doesn’t count until it’s added.
        </p>
      )}
      <ul>
        {plan.discs.slice(0, limit).map((d) => {
          const disc = discs.get(d.disc_id)
          if (!disc) return null
          return (
            <li key={d.disc_id} className="flex items-center gap-3 border-t border-divider px-5 py-2.5">
              <Checkbox aria-label={`Select ${disc.name}`} checked={picked.has(d.disc_id)} onCheckedChange={() => toggle(d.disc_id)} />
              <DiscGlyph id={disc.id} size={26} />
              <button type="button" className="min-w-0 flex-1 text-left hover:underline" onClick={() => onOpenDisc(disc)}>
                <span className="block truncate font-medium">{disc.name}</span>
              </button>
              <OffsiteLabel disc={d} />
              <span className="w-16 text-right text-xs text-muted-foreground tabular-nums">{formatBytes(disc.total_bytes)}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`More for ${disc.name}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DiscItems plan={plan} disc={d} onOffsite={onOffsite} act={act} />
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          )
        })}
      </ul>
      {plan.discs.length > limit && (
        <div className="border-t border-divider p-2 text-center">
          <Button type="button" variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE)}>
            Show more ({(plan.discs.length - limit).toLocaleString()} left)
          </Button>
        </div>
      )}
    </Card>
  )
}

function CoverageBar({ coverage: c }: { coverage: PlanCoverage }) {
  const left = c.bytes - c.offsite.bytes - c.here.bytes
  const part = (label: string, bytes: number, color: string) => (
    <div className="flex items-baseline gap-2">
      <span className="size-2.5 rounded-[3px]" style={{ background: color }} />
      <span className="text-[13px]">{label}</span>
      <span className="font-semibold tabular-nums">{percentOf(bytes, c.bytes)}</span>
      <span className="text-xs text-muted-foreground tabular-nums">{formatBytes(bytes)}</span>
    </div>
  )
  return (
    <div className="grid gap-2.5">
      <div className="flex h-2 gap-px overflow-hidden rounded-full bg-bar">
        <div style={{ width: `${(c.offsite.bytes / (c.bytes || 1)) * 100}%`, background: 'var(--primary)' }} />
        <div style={{ width: `${(c.here.bytes / (c.bytes || 1)) * 100}%`, background: 'var(--highlight)' }} />
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5">
        {part('Protected offsite', c.offsite.bytes, 'var(--primary)')}
        {part('Burned, still here', c.here.bytes, 'var(--highlight)')}
        {part('Not backed up', left, 'var(--bar)')}
      </div>
    </div>
  )
}

export const OffsiteLabel = ({ disc }: { disc: PlanDisc }) =>
  disc.offsite_at ? (
    <span title={`Offsite since ${dayLabel(disc.offsite_at)}`}>
      <Chip className="bg-selected text-selected-foreground">{disc.location ? `Offsite · ${disc.location}` : 'Offsite'}</Chip>
    </span>
  ) : (
    <Chip>Still here</Chip>
  )

function DiscItems({ plan, disc, onOffsite, act }: { plan: PlanSummary; disc: PlanDisc } & DiscActions) {
  return (
    <>
      <DropdownMenuItem onSelect={() => onOffsite(plan, [disc])}>
        <MapPin /> {disc.offsite_at ? 'Change date or place' : 'Mark as offsite'}
      </DropdownMenuItem>
      {disc.offsite_at && (
        <DropdownMenuItem onSelect={() => act(() => api.setOffsite(plan.id, [disc.disc_id], null))}>
          <Building2 /> It’s back here
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => act(() => api.removeDisc(plan.id, disc.disc_id))}>
        <X /> Remove from plan
      </DropdownMenuItem>
    </>
  )
}

// On a disc's own page: the plan it's in, or a way into one.
export function DiscPlanButton({
  disc,
  plans,
  onOpenPlan,
  onAdd,
  onOffsite,
  act,
}: {
  disc: Disc
  plans: PlanSummary[]
  onOpenPlan: (plan: PlanSummary) => void
  onAdd: (plan: PlanSummary) => void
} & DiscActions) {
  const plan = plans.find((p) => p.discs.some((d) => d.disc_id === disc.id))
  const entry = plan?.discs.find((d) => d.disc_id === disc.id)
  if (plan && entry) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-9 max-w-72 rounded-[10px] px-3.5">
            <ClipboardList /> <span className="truncate">{plan.name}</span> <OffsiteLabel disc={entry} />
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onOpenPlan(plan)}>
            <ClipboardList /> Open the plan
          </DropdownMenuItem>
          <DiscItems plan={plan} disc={entry} onOffsite={onOffsite} act={act} />
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  if (!plans.length || disc.kind === 'folder') return null
  const button = (props: React.ComponentProps<typeof Button>) => (
    <Button variant="outline" className="h-9 rounded-[10px] px-3.5" {...props}>
      <ClipboardList /> Add to plan
    </Button>
  )
  if (plans.length === 1) return button({ onClick: () => onAdd(plans[0]) })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button({})}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {plans.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => onAdd(p)}>
            {p.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
