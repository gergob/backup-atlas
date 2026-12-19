import { useEffect, useState } from 'react'
import { Loader2, TriangleAlert } from 'lucide-react'
import { DiscGlyph, Meter } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api, type AddPreview, type Disc, type PlanSummary } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { percentOf, setPath } from '@/lib/plans'
import { cn } from '@/lib/utils'

// Adds scanned discs to a plan, after showing what each of them covers. Nothing counts until then.
export function AddDiscsDialog({
  plan,
  discs,
  first,
  onAdded,
  onClose,
}: {
  plan: PlanSummary
  discs: Disc[] // the ones that can be added
  first?: number // checked to start with
  onAdded: (count: number) => void
  onClose: () => void
}) {
  const [checked, setChecked] = useState<number[]>(first ? [first] : [])
  const [shown, setShown] = useState<number | null>(first ?? discs[0]?.id ?? null)
  const [preview, setPreview] = useState<{ key: string; data: AddPreview } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const key = JSON.stringify([checked, shown])
  useEffect(() => {
    if (shown === null) return
    const controller = new AbortController()
    api.previewDiscs(plan.id, checked, shown, controller.signal).then(
      (data) => {
        setPreview({ key, data })
        setError(null)
      },
      (e: Error) => !controller.signal.aborted && setError(`Couldn't compare the disc with the source: ${e.message}`),
    )
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for checked and shown
  }, [plan.id, key])

  function toggle(id: number) {
    setShown(id)
    setChecked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
  }

  async function add() {
    setBusy(true)
    setError(null)
    try {
      await api.addDiscs(plan.id, checked)
      onAdded(checked.length)
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const disc = discs.find((d) => d.id === shown)
  const data = preview?.data.disc.disc_id === shown ? preview.data : null
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-[860px]">
        <DialogHeader className="border-b border-divider px-6 py-4">
          <DialogTitle>Add discs to “{plan.name}”</DialogTitle>
          <DialogDescription>Pick scanned discs that are not in a plan yet. Nothing changes until you confirm.</DialogDescription>
        </DialogHeader>
        {!discs.length ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Every scanned disc is in a plan already. Scan a new one with Add disc first.</p>
        ) : (
          <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[300px_minmax(0,1fr)] md:overflow-hidden">
            <ul className="min-h-0 border-divider p-2.5 md:max-h-[440px] md:overflow-y-auto md:border-r">
              <li className="px-2.5 pb-1.5 text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Not in a plan · {plural(discs.length, 'disc')}
              </li>
              {discs.map((d) => (
                <li key={d.id} className={cn('flex items-center gap-2.5 rounded-[10px] px-2.5 py-2', d.id === shown ? 'bg-selected' : 'hover:bg-accent')}>
                  <Checkbox aria-label={`Add ${d.name}`} checked={checked.includes(d.id)} disabled={busy} onCheckedChange={() => toggle(d.id)} />
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-pressed={d.id === shown} onClick={() => setShown(d.id)}>
                    <DiscGlyph id={d.id} size={24} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{d.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        scanned {formatDay(scannedAt(d))} · {formatBytes(d.total_bytes)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="min-h-0 p-5 md:max-h-[440px] md:overflow-y-auto">
              {disc && <h3 className="font-semibold">What {disc.name} covers</h3>}
              <p className="text-[13px] text-muted-foreground">Matched with the last scan of the source by path, name and size.</p>
              {data ? (
                <div className={cn('mt-4 grid gap-4', preview?.key !== key && 'opacity-60')}>
                  <Covers data={data} />
                  {checked.length > 0 && preview?.key === key && <Totals data={data} count={checked.length} />}
                </div>
              ) : (
                !error && (
                  <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" /> Comparing the files…
                  </p>
                )
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-divider px-6 py-3.5">
          {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !checked.length} onClick={add}>
            {busy && <Loader2 className="animate-spin" />} {checked.length ? `Add ${plural(checked.length, 'disc')} to plan` : 'Add to plan'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

const MAX_SETS = 50

function Covers({ data }: { data: AddPreview }) {
  const { sets, differs, differs_count, nothing } = data.disc
  const [listed, setListed] = useState(false)
  return (
    <>
      {sets.length ? (
        <ul className="grid gap-2.5 text-sm">
          {sets.slice(0, MAX_SETS).map((s) => {
            const gained = s.after.bytes - s.before.bytes
            return (
              <li key={s.path} className="grid grid-cols-[minmax(0,1fr)_90px_44px_minmax(0,1fr)] items-center gap-3">
                <span className="truncate font-medium" title={setPath(s)}>
                  {s.name}
                </span>
                <Meter percent={s.files ? (s.after.files / s.files) * 100 : 0} color="var(--primary)" />
                <span className="font-semibold tabular-nums">{percentOf(s.after.files, s.files)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {s.after.files === s.before.files
                    ? 'nothing new, already on other discs'
                    : `${formatBytes(gained)} more${s.before.files ? `, was ${percentOf(s.before.files, s.files)}` : ''}`}
                </span>
              </li>
            )
          })}
          {sets.length > MAX_SETS && <li className="text-xs text-muted-foreground">and {plural(sets.length - MAX_SETS, 'more set', 'more sets')}</li>}
        </ul>
      ) : (
        <p className="text-sm">Nothing on this disc matches the source.</p>
      )}
      {differs_count > 0 && (
        <div className="rounded-[10px] bg-highlight/35 px-3.5 py-2.5 text-[13px] dark:bg-highlight/15">
          <div className="flex gap-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <p>
              <span className="font-semibold">
                {plural(differs_count, 'file')} on the disc {differs_count === 1 ? 'differs' : 'differ'} from the source.
              </span>{' '}
              Same path and name, other size: changed since the disc was burned. {differs_count === 1 ? 'It stays' : 'They stay'} not backed up.{' '}
              <button type="button" className="underline" aria-expanded={listed} onClick={() => setListed(!listed)}>
                {listed ? 'Hide files' : 'Show files'}
              </button>
            </p>
          </div>
          {listed && (
            <ul className="mt-2 max-h-40 overflow-y-auto font-mono text-xs">
              {differs.map((d) => (
                <li key={d.path} className="truncate py-0.5" title={`/${d.source_path}`}>
                  /{d.source_path} · {formatBytes(d.size)} on the disc, {formatBytes(d.source_size)} now
                </li>
              ))}
              {differs_count > differs.length && <li className="py-0.5">and {(differs_count - differs.length).toLocaleString()} more</li>}
            </ul>
          )}
        </div>
      )}
      {nothing.files > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {plural(nothing.files, 'file')} on the disc ({formatBytes(nothing.bytes)}) {nothing.files === 1 ? 'matches' : 'match'} nothing in the source.
        </p>
      )}
    </>
  )
}

function Totals({ data: { before, after }, count }: { data: AddPreview; count: number }) {
  const left = (c: AddPreview['before']) => c.bytes - c.offsite.bytes - c.here.bytes
  return (
    <p className="rounded-[10px] bg-muted px-3.5 py-2.5 text-[13px]">
      After adding: burned, still here {formatBytes(before.here.bytes)} → {formatBytes(after.here.bytes)}. Not backed up{' '}
      {formatBytes(left(before))} → {formatBytes(left(after))}. Protected offsite stays at {percentOf(after.offsite.bytes, after.bytes)} until you
      mark {count === 1 ? 'the disc' : 'the discs'} as offsite.
    </p>
  )
}
