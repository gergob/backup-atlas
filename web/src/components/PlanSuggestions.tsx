import { useEffect, useRef, useState } from 'react'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { DiscBar, SetDot } from '@/components/DiscParts'
import { MediaDialog } from '@/components/MediaDialog'
import { Card } from '@/components/PlanParts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Media, type PlanSummary } from '@/lib/api'
import { formatBytes, plural } from '@/lib/format'
import { costLabel, groupDiscs, percentOf, setPath } from '@/lib/plans'
import { groupNotes } from '@/lib/suggestedDisc'
import { useMedia } from '@/lib/useMedia'
import { useSuggestions } from '@/lib/useSuggested'
import { cn } from '@/lib/utils'

const PAGE = 20

// On a plan's page: how many discs or drives the rest would take, and what to put on each. Both are
// worked out again after every change; nothing here is saved but the choice of media.
export function PlanSuggestions({ plan, act, onSets, onDisc, scrollTo, onScrolled }: {
  plan: PlanSummary // a new object after every change to the catalog or the plans
  act: (action: () => Promise<unknown>) => Promise<void> // reports errors and fetches the plans again
  onSets: () => void
  onDisc: (number: number) => void
  scrollTo: boolean // bring the suggested discs into view once they're there
  onScrolled: () => void
}) {
  const { media, error: mediaError, reload } = useMedia()
  const { data, stale, error: failed } = useSuggestions(plan)
  const [editing, setEditing] = useState<Media | 'new' | null>(null)
  const [switching, setSwitching] = useState<Media | null>(null) // asked about first
  const [picking, setPicking] = useState<number | null>(null)
  const [limit, setLimit] = useState(PAGE)

  const suggested = useRef<HTMLElement>(null)
  const ready = !!data && !!media
  useEffect(() => {
    if (!scrollTo || !ready) return
    suggested.current?.scrollIntoView({ block: 'start' })
    onScrolled()
  }, [scrollTo, ready, onScrolled])

  const error = failed ?? mediaError
  const current = picking ?? plan.media_id

  async function pick(m: Media) {
    setSwitching(null)
    setPicking(m.id)
    await act(() => api.updatePlan(plan.id, { media_id: m.id }))
    setPicking(null)
  }

  const status = error ? (
    <p className="px-5 py-4 text-sm text-destructive">Couldn’t work out the discs: {error}</p>
  ) : (
    (!data || !media) && (
      <p className="flex items-center gap-2 px-5 py-4 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Packing what isn’t backed up yet…
      </p>
    )
  )
  const rows = data ? groupDiscs(data.discs, data.first_number) : []
  const columns = 'grid grid-cols-[20px_minmax(0,1fr)_72px_64px_32px] items-center gap-3 px-5 md:grid-cols-[20px_minmax(0,1fr)_80px_90px_90px_100px_90px_32px]'
  const wide = 'hidden text-right tabular-nums md:block'

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3.5">
          <h2 className="font-semibold">Simulate media</h2>
          <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
            {data && `For the ${formatBytes(data.to_burn.bytes)} not on a disc yet. Picking another one changes the plan’s media.`}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing('new')}>
            <Plus /> Add media
          </Button>
        </div>
        {status}
        {data && media && (
          <div className={cn('text-sm', stale && 'opacity-50')}>
            <div className={cn(columns, 'border-y border-divider py-2 text-xs font-medium text-muted-foreground')}>
              <span />
              <span>Media</span>
              <span className="text-right">Usable</span>
              <span className="text-right">Needed</span>
              <span className={wide}>Average fill</span>
              <span className={wide}>With 2nd copy</span>
              <span className={wide}>Cost</span>
              <span />
            </div>
            <RadioGroup
              aria-label="Media"
              className="gap-0"
              value={String(current)}
              disabled={picking !== null}
              onValueChange={(v) => {
                const m = media.find((x) => x.id === Number(v))!
                if (plan.discs.length) setSwitching(m)
                else pick(m)
              }}
            >
              {media.map((m) => {
                const s = data.media.find((x) => x.media_id === m.id)
                const cost = costLabel(m, s?.discs ?? 0)
                return (
                  <div key={m.id} className={cn(columns, 'min-h-12 border-b border-divider py-2 last:border-b-0', m.id === current && 'bg-selected/60')}>
                    <RadioGroupItem value={String(m.id)} id={`simulate-${m.id}`} />
                    <label htmlFor={`simulate-${m.id}`} className="min-w-0 cursor-pointer">
                      <span className={cn('block truncate', m.id === current ? 'font-semibold' : 'font-medium')}>{m.label}</span>
                      {(m.id === plan.media_id || !!s?.too_big) && (
                        <span className="block text-xs text-muted-foreground">
                          {[m.id === plan.media_id && 'this plan’s media', s?.too_big && `${plural(s.too_big, 'file')} too big for it`].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </label>
                    <span className="text-right tabular-nums">{formatBytes(m.usable_bytes)}</span>
                    <span className="text-right font-semibold tabular-nums">{s?.discs.toLocaleString() ?? '…'}</span>
                    <span className={wide}>{s?.discs ? percentOf(s.fill, 1) : '–'}</span>
                    <span className={wide}>{s ? (s.discs * 2).toLocaleString() : '…'}</span>
                    <span className={wide}>
                      {cost ?? (
                        <button type="button" className="text-[13px] text-muted-foreground hover:underline" onClick={() => setEditing(m)}>
                          add price
                        </button>
                      )}
                    </span>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${m.label}`} onClick={() => setEditing(m)}>
                      <Pencil />
                    </Button>
                  </div>
                )
              })}
            </RadioGroup>
          </div>
        )}
      </Card>

      {data && (
        <Card ref={suggested} className={cn('scroll-mt-5 overflow-hidden', stale && 'opacity-50')}>
          <div className="px-5 py-3.5">
            <h2 className="font-semibold">Suggested next discs</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {data.discs.length
                ? `${plural(data.discs.length, 'disc')}. Only a suggestion: burn what you like, then add the scanned discs.`
                : data.too_big_count || data.later.files || data.waiting.files
                  ? 'Nothing to burn now.'
                  : 'Everything in the plan is on a disc.'}
            </p>
            {data.waiting.files > 0 && (
              <p className="mt-1 text-[13px]">
                {formatBytes(data.waiting.bytes)} in new folders isn’t planned until you{' '}
                <button type="button" className="underline" onClick={onSets}>
                  confirm or skip them
                </button>
                .
              </p>
            )}
            {data.later.files > 0 && (
              <p className="mt-1 text-[13px] text-muted-foreground">{formatBytes(data.later.bytes)} is in sets that are planned once you close them.</p>
            )}
          </div>
          <ul>
            {rows.slice(0, limit).map((row) => (
              <SuggestedRow key={row.label} row={row} capacity={data.capacity} plan={plan} media={media?.find((m) => m.id === plan.media_id)?.label} onShow={() => onDisc(row.number)} />
            ))}
          </ul>
          {rows.length > limit && (
            <div className="border-t border-divider p-2 text-center">
              <Button type="button" variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE * 5)}>
                Show more ({(rows.length - limit).toLocaleString()} left)
              </Button>
            </div>
          )}
          {data.too_big_count > 0 && (
            <div className="border-t border-divider bg-highlight/35 px-5 py-3.5 text-[13px] dark:bg-highlight/15">
              <p className="font-semibold">{plural(data.too_big_count, 'file is', 'files are')} too big for this media</p>
              <ul className="mt-1.5 max-h-48 overflow-y-auto">
                {data.too_big.map((f) => (
                  <li key={f.path} className="flex flex-wrap gap-x-3 py-0.5">
                    <span className="min-w-0 truncate font-mono text-xs leading-5">/{f.path}</span>
                    <span className="text-muted-foreground">
                      {formatBytes(f.size)}, {f.fits ? `fits on ${f.fits}` : 'fits on none of the media'}
                    </span>
                  </li>
                ))}
                {data.too_big_count > data.too_big.length && <li>and {(data.too_big_count - data.too_big.length).toLocaleString()} more</li>}
              </ul>
            </div>
          )}
        </Card>
      )}

      {editing && (
        <MediaDialog
          media={editing === 'new' ? null : editing}
          inUse={editing !== 'new' && editing.id === plan.media_id}
          onSaved={() => {
            reload()
            act(async () => {}) // the plans are worked out again, also for the sidebar
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {switching && (
        <Dialog open onOpenChange={(o) => !o && setSwitching(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Plan the next discs for {switching.label}?</DialogTitle>
              <DialogDescription>
                {plural(plan.discs.length, 'disc is', 'discs are')} already in this plan. They stay in it and keep counting, whatever they are.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSwitching(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => pick(switching)}>
                Change media
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

function SuggestedRow({ row, capacity, plan, media, onShow }: {
  row: ReturnType<typeof groupDiscs>[number]
  capacity: number
  plan: PlanSummary
  media?: string
  onShow: () => void
}) {
  const [first] = row.discs
  const many = row.discs.length > 1
  const bytes = row.discs.reduce((t, d) => t + d.bytes, 0) / row.discs.length
  const hidden = first.set_count - first.parts.length
  const notes = groupNotes(row, capacity)
  return (
    <li className="grid gap-2 border-t border-divider px-5 py-3.5">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <span className="font-semibold">{row.label}</span>
        <span className="min-w-0 truncate text-[13px] text-muted-foreground">
          {many ? `${first.parts[0].name}, ${plural(row.discs.length, 'disc')}` : plural(first.set_count, 'set')}
        </span>
        <span className="ml-auto text-[13px] tabular-nums">
          {many && 'about '}
          {formatBytes(bytes)} of {formatBytes(capacity)} · {percentOf(bytes, capacity)}
        </span>
        <Button type="button" variant="outline" size="sm" aria-label={`Show ${row.label}`} onClick={onShow}>
          {many ? 'Show discs' : 'Show disc'}
        </Button>
      </div>
      <DiscBar group={row} capacity={capacity} plan={plan} media={media} />
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs">
        {!many &&
          first.parts.map((p) => (
            <span key={p.path} className="inline-flex min-w-0 items-center gap-1.5" title={setPath(p)}>
              <SetDot path={p.path} />
              <span className="truncate">
                {p.name}
                {!p.whole && ', part'} · {formatBytes(p.bytes)}
              </span>
            </span>
          ))}
        {hidden > 0 && <span>and {plural(hidden, 'smaller set')}</span>}
        {notes.length > 0 && <span className="text-muted-foreground">{notes.join(' · ')}</span>}
      </div>
    </li>
  )
}
