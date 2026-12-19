import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react'
import { AllFilesDialog, CopyButton, DiscBar, DiscNotes, FileBadge, LayoutNotes, SetDot } from '@/components/DiscParts'
import { FolderIcon, Meter } from '@/components/Glyphs'
import { BarButton, Card, Chevron, Label, rowClass, TopBar } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import { api, type Disc, type DiscPage, type DiscRow, type PlanStatus, type PlanSummary } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { groupDiscs, percentOf } from '@/lib/plans'
import { discTitle, fileDate, firstFiles, fullPath, groupNotes, pathsToCopy, rowNote } from '@/lib/suggestedDisc'
import { useMedia } from '@/lib/useMedia'
import { useKeptList } from '@/lib/usePhone'
import { useSuggestedDisc, useSuggestions } from '@/lib/useSuggested'
import { cn } from '@/lib/utils'

const page = 'flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-4'
const Packing = () => (
  <p className="flex items-center gap-2 px-1.5 text-sm text-muted-foreground">
    <Loader2 className="size-4 animate-spin" /> Packing what isn’t backed up yet…
  </p>
)

// A backup plan on a phone: how far it is, and what to burn next. Everything that changes the plan's
// rules, sets or media is on the computer. Render with key={plan.id}.
export function PhonePlan({ plan, source, status, onBack, onDisc }: {
  plan: PlanSummary
  source: Disc
  status: PlanStatus | null
  onBack: () => void
  onDisc: (number: number) => void
}) {
  const { media } = useMedia()
  const { data, stale, error } = useSuggestions(plan)
  const rows = data ? groupDiscs(data.discs, data.first_number) : []
  const list = useKeptList(`plan:${plan.id}`, rows.length)
  const mediaLabel = media?.find((m) => m.id === plan.media_id)?.label
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar title={<h1 className="truncate">{plan.name}</h1>} onBack={onBack} />
      <div ref={list.ref} onScroll={list.onScroll} className={page}>
        <Card className="grid gap-2 px-3.5 py-3">
          <p className="text-[15px] font-semibold">
            {status ? `${percentOf(status.offsite.bytes, status.bytes)} of ${source.name} is offsite` : source.name}
          </p>
          {status && <Meter percent={status.bytes ? (status.offsite.bytes / status.bytes) * 100 : 0} />}
          <p className="text-[13px] text-muted-foreground">
            {[mediaLabel, plan.discs.length ? `${plural(plan.discs.length, 'disc')} in the plan` : 'no discs in the plan yet', data && `${formatBytes(data.to_burn.bytes)} to burn`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </Card>
        <div className="pt-2">
          <Label side={data && data.discs.length > 0 && plural(data.discs.length, 'disc')}>Suggested next discs</Label>
        </div>
        {error ? (
          <p className="px-1.5 text-sm text-destructive">Couldn’t work out the discs: {error}</p>
        ) : !data ? (
          <Packing />
        ) : (
          <>
            {!rows.length && (
              <p className="px-1.5 text-sm text-muted-foreground">
                {data.too_big_count || data.later.files || data.waiting.files ? 'Nothing to burn now.' : 'Everything in the plan is on a disc.'}
              </p>
            )}
            {rows.slice(0, list.shown).map((row) => {
              const [first] = row.discs
              const many = row.discs.length > 1
              const bytes = row.discs.reduce((t, d) => t + d.bytes, 0) / row.discs.length
              const notes = groupNotes(row, data.capacity)
              const more = first.set_count - Math.min(first.parts.length, 3)
              return (
                <Card key={row.label} className={cn(stale && 'opacity-50')}>
                  <button type="button" className="flex w-full items-center gap-3 px-3.5 pt-3 pb-1 text-left active:bg-accent" onClick={() => onDisc(row.number)}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{row.label}</span>
                      <span className="block text-[13px] text-muted-foreground tabular-nums">
                        {many && 'about '}
                        {formatBytes(bytes)} of {formatBytes(data.capacity)} · {percentOf(bytes, data.capacity)}
                      </span>
                    </span>
                    {many && <span className="shrink-0 text-[13px] text-muted-foreground">Show discs</span>}
                    <Chevron />
                  </button>
                  <div className="px-3.5">
                    <DiscBar group={row} capacity={data.capacity} plan={plan} media={mediaLabel} />
                  </div>
                  <div className="grid gap-1 px-3.5 pb-3 text-[13px]">
                    {first.parts.slice(0, 3).map((p) => (
                      <span key={p.path} className="flex min-w-0 items-center gap-2">
                        <SetDot path={p.path} />
                        <span className="min-w-0 flex-1 truncate">
                          {p.name}
                          {many ? `, ${plural(row.discs.length, 'disc')}` : !p.whole && ', part'}
                        </span>
                        {!many && <span className="shrink-0 tabular-nums">{formatBytes(p.bytes)}</span>}
                      </span>
                    ))}
                    {more > 0 && <span className="text-muted-foreground">and {plural(more, 'smaller set')}</span>}
                    {notes.length > 0 && <span className="text-muted-foreground">{notes.join(' · ')}</span>}
                  </div>
                </Card>
              )
            })}
            <div className="grid gap-1.5 px-1.5 pt-1 text-[13px] text-muted-foreground">
              {data.too_big_count > 0 && (
                <p className="text-amber-700 dark:text-amber-400">{plural(data.too_big_count, 'file is', 'files are')} too big for this media.</p>
              )}
              {data.waiting.files > 0 && <p>{formatBytes(data.waiting.bytes)} in new folders isn’t planned until you confirm or skip them, on a computer.</p>}
              {data.later.files > 0 && <p>{formatBytes(data.later.bytes)} is in sets that are planned once you close them.</p>}
              <p>Only a suggestion: burn what you like. The plan’s sets, rules and media are changed on a computer.</p>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// One suggested disc on a phone, to check at the burner or the shelf what goes on it. Render with a key per disc.
export function PhoneDisc({ plan, source, number, onNumber, onBack, onAddToPlan }: {
  plan: PlanSummary
  source: Disc
  number: number
  onNumber: (number: number) => void
  onBack: () => void
  onAddToPlan: () => void
}) {
  const { data, stale, error, retry } = useSuggestedDisc(plan, number)
  const { media } = useMedia()
  const list = useKeptList(`disc:${plan.id}:${number}`, data?.rows.length ?? 0)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set()) // folders whose files aren't listed
  const [listing, setListing] = useState<DiscRow | null>(null) // in the sheet
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar title={`Disc ${number}`} onBack={onBack}>
        <BarButton label="Previous suggested disc" disabled={!data || number <= data.first} onClick={() => onNumber(number - 1)}>
          <ChevronLeft className="size-5" />
        </BarButton>
        <BarButton label="Next suggested disc" disabled={!data || number >= data.last} onClick={() => onNumber(number + 1)}>
          <ChevronRight className="size-5" />
        </BarButton>
      </TopBar>
      <div ref={list.ref} onScroll={list.onScroll} className={cn(page, stale && data && 'opacity-50')}>
        {error ? (
          <div role="alert" className="grid gap-3 px-1.5 text-sm">
            <p>{error.message}</p>
            <Button type="button" variant="outline" className="h-12 rounded-[10px] bg-card text-[15px]" onClick={error.gone ? onBack : retry}>
              {error.gone ? 'Open the plan' : 'Try again'}
            </Button>
          </div>
        ) : !data ? (
          <Packing />
        ) : (
          <>
            <div className="grid gap-1 px-1.5 pb-1">
              <h1 className="text-xl leading-snug font-bold tracking-[-0.01em] break-words">{discTitle(number, data.parts)}</h1>
              <p className="text-[13px] text-muted-foreground">
                {[media?.find((m) => m.id === plan.media_id)?.label, `${formatBytes(data.bytes)}, ${percentOf(data.bytes, data.capacity)} full`, plural(data.files, 'file')]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p className="text-[13px] text-muted-foreground">
                From the scan of {formatDay(scannedAt(source))}. Name the disc <b className="font-mono text-foreground">{data.label}</b>.
              </p>
            </div>
            <LayoutNotes data={data} className="shrink-0 rounded-[14px] border" />
            <Label>What goes on this disc</Label>
            <Card>
              {data.rows.slice(0, list.shown).map((r) => {
                const key = `${r.set}\n${r.path}`
                return (
                  <Folder
                    key={key}
                    row={r}
                    data={data}
                    open={!closed.has(key)}
                    onToggle={() => setClosed((old) => (old.has(key) ? new Set([...old].filter((k) => k !== key)) : new Set([...old, key])))}
                    onAll={() => setListing(r)}
                  />
                )
              })}
            </Card>
            <div className="grid shrink-0 gap-1 px-1.5 text-xs text-muted-foreground">
              <DiscNotes data={data} plan={plan} />
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-2.5 pt-1">
              <CopyButton className="h-12 rounded-[10px] bg-card" label="Copy paths" text={() => pathsToCopy(data)} />
              <Button asChild variant="outline" className="h-12 rounded-[10px] bg-card">
                <a href={api.suggestedDiscCsvUrl(plan.id, data.number)} download>
                  <Download /> List (CSV)
                </a>
              </Button>
            </div>
            <div className="pt-2">
              <Label>After burning it</Label>
            </div>
            <Card className="grid gap-3 px-3.5 py-3 text-sm">
              <p>
                Scan the burned disc on a computer as <b className="font-mono">{data.label}</b>, then add it to the plan.
              </p>
              <Button type="button" className="h-12 rounded-[10px] text-[15px]" onClick={onAddToPlan}>
                Add discs to plan
              </Button>
            </Card>
          </>
        )}
      </div>
      {listing && data && <AllFilesDialog row={listing} number={number} prefix={data.prefix} onClose={() => setListing(null)} />}
    </div>
  )
}

// A folder that goes on the disc; with its files under it when only some of them do.
function Folder({ row, data, open, onToggle, onAll }: { row: DiscRow; data: DiscPage; open: boolean; onToggle: () => void; onAll: () => void }) {
  const note = rowNote(row)
  const first = row.list ? firstFiles(row.list) : []
  const set = data.parts.find((p) => p.path === row.set)?.name
  const content = (
    <>
      <FolderIcon className="mt-0.5 self-start" />
      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[13px] leading-5 break-all">{fullPath(data.prefix, row.path)}</span>
        {note && <span className="block text-[13px] text-amber-700 dark:text-amber-400">{note}</span>}
        <span className="mt-0.5 flex items-center gap-2 text-[13px] text-muted-foreground">
          <SetDot path={row.set} />
          <span className="truncate">{set}</span>
          <span className="shrink-0">· {plural(row.files, 'file')}</span>
        </span>
      </span>
      <span className="shrink-0 text-[13px] tabular-nums">{formatBytes(row.bytes)}</span>
    </>
  )
  if (!row.list) return <div className={cn(rowClass, 'min-h-[60px] py-2.5 active:bg-transparent')}>{content}</div>
  return (
    <div className="border-b border-row-line last:border-b-0">
      <button type="button" aria-expanded={open} className={cn(rowClass, 'min-h-[60px] py-2.5')} onClick={onToggle}>
        {content}
        <ChevronDown className={cn('-ml-1 size-[18px] shrink-0 text-muted-foreground', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <ul className="border-t border-row-line bg-muted/50">
          {first.map((f) => (
            <li key={f.name} className="flex min-h-12 items-center gap-3 border-b border-row-line py-1.5 pr-3 pl-10 last:border-b-0">
              <FileBadge file={f} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[13px]">{f.name}</span>
                <span className="block text-xs text-muted-foreground">{fileDate(f)}</span>
              </span>
              <span className="shrink-0 text-[13px] tabular-nums">{formatBytes(f.size)}</span>
            </li>
          ))}
          {row.list.length > first.length && (
            <li>
              <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 pr-3 pl-10 text-left text-[13px] active:bg-accent" onClick={onAll}>
                <span className="text-sm font-semibold text-primary">Show all {plural(row.files, 'file')}</span>
                <span className="text-muted-foreground">{(row.list.length - first.length).toLocaleString()} more</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
