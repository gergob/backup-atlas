import { Fragment, useState } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Download, Loader2, Pencil, Printer } from 'lucide-react'
import { CaseInsert } from '@/components/CaseInsert'
import { AllFilesDialog, CopyButton, DiscNotes, FileBadge, LayoutNotes, SetDot } from '@/components/DiscParts'
import { FolderIcon } from '@/components/Glyphs'
import { Card, PageHeader } from '@/components/PlanParts'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { api, type Disc, type DiscPage, type DiscRow, type PlanSummary } from '@/lib/api'
import { formatBytes, formatDate, plural, scannedAt } from '@/lib/format'
import { percentOf } from '@/lib/plans'
import { CASES, type CaseKind, discTitle, fileDate, firstFiles, fullPath, pathsToCopy, rowNote } from '@/lib/suggestedDisc'
import { useMedia } from '@/lib/useMedia'
import { useSuggestedDisc } from '@/lib/useSuggested'
import { cn } from '@/lib/utils'

const PAGE = 200

// One suggested disc: what to put on it in the burning tool, its label, and what to do after.
// Render with key={plan.id}.
export function SuggestedDisc({ plan, source, number, act, onNumber, onPlan, onAddDisc, onAddToPlan, onLibrary }: {
  plan: PlanSummary // a new object after every change to the catalog or the plans
  source: Disc
  number: number
  act: (action: () => Promise<unknown>) => Promise<void> // reports errors and fetches the plans again
  onNumber: (number: number) => void
  onPlan: () => void
  onAddDisc: () => void
  onAddToPlan: () => void
  onLibrary: () => void
}) {
  const { data, stale, error, retry } = useSuggestedDisc(plan, number)
  const { media } = useMedia()
  const [insert, setInsert] = useState<CaseKind>('cd')
  // After the menu has closed, with the inserts of that case in the page.
  const print = (kind: CaseKind) =>
    setTimeout(() => {
      flushSync(() => setInsert(kind))
      window.print()
    })

  const step = (to: number, label: string, Icon: typeof ChevronLeft, on: boolean) => (
    <Button type="button" variant="outline" size="icon" aria-label={label} title={label} disabled={!on} onClick={() => onNumber(to)}>
      <Icon />
    </Button>
  )
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-4 px-6 pt-5 pb-8">
        <PageHeader
          page={`Disc ${number}`}
          title={data ? discTitle(number, data.parts) : `Disc ${number}`}
          text={[
            'Suggested disc',
            media?.find((m) => m.id === plan.media_id)?.label,
            data && `${formatBytes(data.bytes)}, ${percentOf(data.bytes, data.capacity)} full`,
            'only a suggestion: burn it as it is, change it, or burn something else',
          ].filter(Boolean).join(' · ')}
          parent={{ label: plan.name, onOpen: onPlan }}
          onLibrary={onLibrary}
        >
          {data && step(number - 1, 'Previous suggested disc', ChevronLeft, number > data.first)}
          {data && step(number + 1, 'Next suggested disc', ChevronRight, number < data.last)}
        </PageHeader>
        {error ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[10px] border px-3.5 py-2.5 text-sm">
            <span className="flex-1">{error.message}</span>
            <Button type="button" variant="outline" size="sm" onClick={error.gone ? onPlan : retry}>
              {error.gone ? 'Open the plan' : 'Try again'}
            </Button>
          </div>
        ) : !data ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Packing what isn’t backed up yet…
          </p>
        ) : (
          <div className={cn('grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]', stale && 'opacity-50')}>
            <Contents key={number} plan={plan} source={source} data={data} act={act} />
            <Steps label={data.label} onPrint={print} onAddDisc={onAddDisc} onAddToPlan={onAddToPlan} />
            <CaseInsert kind={insert} plan={plan} source={source} data={data} />
          </div>
        )}
      </div>
    </div>
  )
}

function Contents({ plan, source, data, act }: {
  plan: PlanSummary
  source: Disc
  data: DiscPage
  act: (action: () => Promise<unknown>) => Promise<void>
}) {
  const [limit, setLimit] = useState(PAGE)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set()) // folders whose files aren't listed
  const [listing, setListing] = useState<DiscRow | null>(null) // in the dialog
  const nameOf = new Map(data.parts.map((p) => [p.path, p.name]))
  // A narrow card has no room for the set, files and date: they go under the name.
  const columns = 'grid grid-cols-[16px_16px_minmax(0,1fr)_68px] items-center gap-x-2.5 px-4 @lg:grid-cols-[16px_16px_minmax(0,1fr)_130px_56px_68px]'
  return (
    <Card className="@container overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="min-w-48 flex-1">
          <h2 className="font-semibold">What goes on this disc</h2>
          <p className="text-[13px] text-muted-foreground">
            {plural(data.parts.length, 'set')} · {plural(data.files, 'file')} · from the scan of {formatDate(scannedAt(source))}
          </p>
        </div>
        <CopyButton size="sm" label="Copy folder paths" text={() => pathsToCopy(data)} />
        <Button asChild variant="outline" size="sm">
          <a href={api.suggestedDiscCsvUrl(plan.id, data.number)} download>
            <Download /> Export list (CSV)
          </a>
        </Button>
      </div>
      <RootField plan={plan} prefix={data.prefix} act={act} />
      <LayoutNotes data={data} className="border-t border-divider" />
      <div role="table" aria-label="What goes on this disc">
        <div role="row" className={cn(columns, 'border-y border-divider py-2 text-xs font-medium text-muted-foreground')}>
          <span role="columnheader" className="col-span-3 pl-[52px]">Folder</span>
          <span role="columnheader" className="hidden @lg:block">Set</span>
          <span role="columnheader" className="hidden text-right @lg:block">Files</span>
          <span role="columnheader" className="text-right">Size</span>
        </div>
        {data.rows.slice(0, limit).map((r) => {
          const key = `${r.set}\n${r.path}`
          const note = rowNote(r)
          const path = fullPath(data.prefix, r.path)
          const open = r.list && !closed.has(key)
          const toggle = () => setClosed((old) => (old.has(key) ? new Set([...old].filter((k) => k !== key)) : new Set([...old, key])))
          const first = r.list ? firstFiles(r.list) : []
          return (
            <Fragment key={key}>
              <div role="row" className={cn(columns, 'min-h-11 border-b border-row-line py-1.5 text-sm')}>
                {r.list ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`Files of ${path}`}
                    className="-m-1.5 flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
                    onClick={toggle}
                  >
                    <ChevronRight className={cn('size-4', open && 'rotate-90')} />
                  </button>
                ) : (
                  <span />
                )}
                <FolderIcon />
                <span role="cell" className="min-w-0">
                  <span className="block truncate font-mono text-[13px]" title={path}>{path}</span>
                  {note && <span className="block text-xs break-words text-amber-700 dark:text-amber-400">{note}</span>}
                  <span className="block truncate text-xs text-muted-foreground @lg:hidden">{nameOf.get(r.set)} · {plural(r.files, 'file')}</span>
                </span>
                <span role="cell" className="hidden min-w-0 items-center gap-2 text-[13px] @lg:flex">
                  <SetDot path={r.set} />
                  <span className="truncate" title={nameOf.get(r.set)}>{nameOf.get(r.set)}</span>
                </span>
                <span role="cell" className="hidden text-right tabular-nums @lg:block">{r.files.toLocaleString()}</span>
                <span role="cell" className="text-right tabular-nums">{formatBytes(r.bytes)}</span>
              </div>
              {open &&
                first.map((f) => (
                  <div key={f.name} role="row" className={cn(columns, 'min-h-9 border-b border-row-line bg-muted/50 py-1')}>
                    <span role="cell" className="col-span-3 flex min-w-0 items-center gap-2.5 pl-[52px]">
                      <FileBadge file={f} size={22} />
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-xs" title={f.name}>{f.name}</span>
                        <span className="block text-xs text-muted-foreground @lg:hidden">{fileDate(f)}</span>
                      </span>
                    </span>
                    <span role="cell" className="hidden text-xs text-muted-foreground @lg:block">{fileDate(f)}</span>
                    <span role="cell" className="hidden @lg:block" />
                    <span role="cell" className="text-right text-[13px] tabular-nums">{formatBytes(f.size)}</span>
                  </div>
                ))}
              {open && r.list!.length > first.length && (
                <div role="row" className="flex min-h-9 items-center gap-2.5 border-b border-row-line bg-muted/50 py-1 pr-4 pl-[68px] text-[13px]">
                  <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setListing(r)}>
                    Show all {plural(r.files, 'file')}
                  </button>
                  <span className="text-muted-foreground">{(r.list!.length - first.length).toLocaleString()} more, by name</span>
                </div>
              )}
            </Fragment>
          )
        })}
      </div>
      {data.rows.length > limit && (
        <div className="border-b border-row-line p-2 text-center">
          <Button type="button" variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE * 5)}>
            Show more ({(data.rows.length - limit).toLocaleString()} left)
          </Button>
        </div>
      )}
      <div className="grid gap-1 px-4 py-3 text-xs text-muted-foreground">
        <DiscNotes data={data} plan={plan} />
      </div>
      {listing && <AllFilesDialog row={listing} number={data.number} prefix={data.prefix} onClose={() => setListing(null)} />}
    </Card>
  )
}

// Where the source is on the computer that burns: a browser never tells, so it has to be typed once.
function RootField({ plan, prefix, act }: { plan: PlanSummary; prefix: string; act: (action: () => Promise<unknown>) => Promise<void> }) {
  const [typed, setTyped] = useState<string | null>(null) // null while it isn't being changed
  const [busy, setBusy] = useState(false)
  if (typed === null) {
    return (
      <p className="flex flex-wrap items-center gap-x-1.5 border-t border-divider px-4 py-2 text-[13px] text-muted-foreground">
        {plan.source_root ? (
          <>Paths start with <span className="font-mono text-foreground">{prefix}</span></>
        ) : (
          'Where is this folder on the computer that burns? Say it once to get paths such as Z:\\Users.'
        )}
        <Button type="button" variant="ghost" size="xs" onClick={() => setTyped(plan.source_root)}>
          <Pencil /> {plan.source_root ? 'Change' : 'Set it'}
        </Button>
      </p>
    )
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-divider px-4 py-2"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        await act(() => api.updatePlan(plan.id, { source_root: typed.trim() }))
        setBusy(false)
        setTyped(null)
      }}
    >
      <Input
        className="h-8 max-w-72 font-mono text-[13px]"
        autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
        aria-label="Where the folder is on the computer that burns"
        placeholder="Z:\ or \\nas\office or /mnt/office"
        autoFocus
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setTyped(null)}
      />
      <Button type="submit" size="sm" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Save
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setTyped(null)}>
        Cancel
      </Button>
    </form>
  )
}

function Steps({ label, onPrint, onAddDisc, onAddToPlan }: {
  label: string
  onPrint: (kind: CaseKind) => void
  onAddDisc: () => void
  onAddToPlan: () => void
}) {
  const step = (n: number, title: string, text: React.ReactNode, button: React.ReactNode) => (
    <li className="flex gap-3 border-t border-divider px-4 py-3.5">
      <span className="flex size-6.5 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold text-muted-foreground">{n}</span>
      <div className="grid justify-items-start gap-1">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-[13px] text-muted-foreground">{text}</p>
        <div className="mt-1">{button}</div>
      </div>
    </li>
  )
  return (
    <Card className="overflow-hidden">
      <h2 className="px-4 py-3 font-semibold">What to do with it</h2>
      <ol>
        {step(
          1,
          'Burn it with your own tool',
          <>
            In Nero, drag the folders and files listed here into a new data disc. Name it <b className="font-mono text-foreground">{label}</b>.
          </>,
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Printer /> Print case inserts <ChevronDown className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(Object.keys(CASES) as CaseKind[]).map((kind) => (
                <DropdownMenuItem key={kind} className="grid gap-0" onSelect={() => onPrint(kind)}>
                  <span>{CASES[kind].title}</span>
                  <span className="text-xs text-muted-foreground">{CASES[kind].text}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>,
        )}
        {step(2, 'Scan the burned disc', `Add it to the catalog as ${label}, like any other disc.`, (
          <Button type="button" variant="outline" size="sm" onClick={onAddDisc}>
            Add disc
          </Button>
        ))}
        {step(3, 'Add it to the plan', 'The plan checks what the disc really holds and works out the next ones again.', (
          <Button type="button" size="sm" onClick={onAddToPlan}>
            Add discs to plan
          </Button>
        ))}
      </ol>
    </Card>
  )
}
