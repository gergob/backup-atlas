import { useEffect, useState } from 'react'
import { Check, Copy, Search } from 'lucide-react'
import { Tooltip } from 'radix-ui'
import { KindBadge } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { DiscPage, DiscRow, ListedFile, PlanSummary } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { textHue } from '@/lib/discs'
import { formatBytes, plural } from '@/lib/format'
import { percentOf, type groupDiscs } from '@/lib/plans'
import { clashOf, discCard, fileDate, fullPath, looseFolder, matching, pathsToCopy, rowNote } from '@/lib/suggestedDisc'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

// The pieces of the suggested discs that a computer and a phone share.

type Group = ReturnType<typeof groupDiscs>[number]

export const SetDot = ({ path }: { path: string }) => (
  <span className="size-2 shrink-0 rounded-[2px]" style={{ background: textHue(path) }} />
)

// How full a disc is, in the colors of its sets. Pointing at it shows the disc at a glance; on a phone
// a tap does, in a sheet.
export function DiscBar({ group, capacity, plan, media }: { group: Group; capacity: number; plan: PlanSummary; media?: string }) {
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const card = discCard(group, capacity)
  const [first] = group.discs
  const bar = (
    <span className="flex h-3 w-full gap-0.5 overflow-hidden rounded bg-bar">
      {first.parts.map((p) => (
        <span key={p.path} style={{ width: `${((card.several ? card.used : p.bytes) / capacity) * 100}%`, background: textHue(p.path) }} />
      ))}
    </span>
  )
  const label = `What’s on ${group.label}`
  if (phone) {
    return (
      <>
        <button type="button" aria-label={label} aria-haspopup="dialog" className="flex h-11 w-full items-center" onClick={() => setOpen(true)}>
          {bar}
        </button>
        {open && (
          <Dialog open onOpenChange={setOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{card.title}</DialogTitle>
                <DialogDescription>{media ?? 'Suggested disc'}</DialogDescription>
              </DialogHeader>
              <CardLines card={card} capacity={capacity} margin={plan.margin_pct} className="gap-3 text-[15px]" />
            </DialogContent>
          </Dialog>
        )}
      </>
    )
  }
  return (
    <Tooltip.Provider delayDuration={150}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button type="button" aria-label={label} className="block w-full cursor-default rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {bar}
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="top"
            sideOffset={4}
            collisionPadding={12}
            className="z-50 grid w-[340px] grid-cols-[minmax(0,1fr)] gap-2 rounded-xl border bg-popover px-3.5 py-3 text-[13px] text-popover-foreground shadow-lg"
          >
            <span className="flex items-baseline justify-between gap-3">
              <b className="font-semibold">{card.title}</b>
              <span className="text-muted-foreground">{media}</span>
            </span>
            <CardLines card={card} capacity={capacity} margin={plan.margin_pct} className="gap-2" />
            <Tooltip.Arrow className="fill-popover" width={12} height={6} />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}

function CardLines({ card, capacity, margin, className }: { card: ReturnType<typeof discCard>; capacity: number; margin: number; className: string }) {
  const line = (dot: React.ReactNode, name: string, files: number | null, bytes: number) => (
    <>
      {dot}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {files !== null && <span className="shrink-0 text-muted-foreground tabular-nums">{plural(files, 'file')}</span>}
      <span className="w-16 shrink-0 text-right tabular-nums">{formatBytes(bytes)}</span>
    </>
  )
  const free = <span className="size-2 shrink-0 rounded-[2px] bg-bar" />
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)]', className)}>
      {card.sets.map((s) => (
        <div key={s.path} className="flex items-center gap-2">{line(<SetDot path={s.path} />, s.name, s.files, s.bytes)}</div>
      ))}
      {card.smaller && (
        <div className="flex items-center gap-2">
          {line(<span className="size-2 shrink-0" />, `and ${plural(card.smaller.count, 'smaller set')}`, card.smaller.files, card.smaller.bytes)}
        </div>
      )}
      <div className="flex items-center gap-2 text-muted-foreground">{line(free, card.several ? 'Free on each, about' : 'Free', null, card.free)}</div>
      <div className="flex flex-wrap justify-between gap-x-3 border-t border-divider pt-2 text-muted-foreground">
        <span>
          Used {card.several && 'about '}
          {formatBytes(card.used)} of {formatBytes(capacity)} · {percentOf(card.used, capacity)}
        </span>
        {margin > 0 && <span>{margin}% safety margin kept</span>}
      </div>
    </div>
  )
}

// What to watch out for when putting the folders on the disc.
export function LayoutNotes({ data, className }: { data: DiscPage; className?: string }) {
  const clash = clashOf(data.rows)
  const loose = looseFolder(data.rows)
  if (!clash && !loose) return null
  const onDisc = (path: string) => <span className="font-mono break-all">{fullPath(data.prefix, path).slice(data.prefix.length)}</span>
  return (
    <div className={cn('grid gap-1 bg-highlight/35 px-4 py-2.5 text-[13px] dark:bg-highlight/15', className)}>
      {clash && (
        <p>
          More than one of these is called <span className="font-mono">{clash.name}</span>. Make the folders they’re in on the disc first, such as{' '}
          {onDisc(clash.folder)}, so they don’t mix.
        </p>
      )}
      {loose && (
        <p>
          Where only files of a folder go along, make that folder on the disc and put them in it, such as {onDisc(loose)}. Otherwise the plan
          may not recognise them.
        </p>
      )}
    </div>
  )
}

export function DiscNotes({ data, plan }: { data: DiscPage; plan: PlanSummary }) {
  return (
    <>
      <p>
        {formatBytes(data.capacity - data.bytes)} stays free{data.left_for && ` so ${data.left_for} is not split`}, besides the{' '}
        {plan.margin_pct}% safety margin.
      </p>
      {data.rows.some((r) => r.list) && <p>Where only some of a folder goes on this disc, the copied list has those files one by one.</p>}
      {plan.skip.some((s) => !s.startsWith('/')) && (
        <p>Sizes don’t count what the plan always skips by name, such as Thumbs.db. Dragging a whole folder takes those files along.</p>
      )}
    </>
  )
}

export function CopyButton({ text, label, ...props }: { text: () => string; label: string } & React.ComponentProps<typeof Button>) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 2500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button type="button" variant="outline" {...props} onClick={async () => setCopied((await copyText(text())) ? 'yes' : 'failed')}>
      {copied === 'yes' ? <Check /> : <Copy />}
      <span role="status">{copied === 'yes' ? 'Copied' : copied === 'failed' ? 'Couldn’t copy' : label}</span>
    </Button>
  )
}

export const FileBadge = ({ file, size = 24 }: { file: ListedFile; size?: number }) => <KindBadge entry={{ name: file.name, is_dir: false }} size={size} />

const PAGE = 200

// Every file that goes on the disc from a folder of which only some do.
export function AllFilesDialog({ row, number, prefix, onClose }: { row: DiscRow; number: number; prefix: string; onClose: () => void }) {
  const phone = usePhone()
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const list = row.list!
  const found = matching(list, text)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="grid-cols-[minmax(0,1fr)] sm:max-w-2xl"
        // On a phone the keyboard would cover the list.
        onOpenAutoFocus={(e) => phone && e.preventDefault()}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="leading-snug">
            Files from <span className="font-mono text-[0.9em] break-all">{fullPath(prefix, row.path)}</span> on Disc {number}
          </DialogTitle>
          <DialogDescription>
            {rowNote(row)} · {formatBytes(row.bytes)}
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Filter these files by name"
            placeholder="Filter by name"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setLimit(PAGE)
            }}
          />
        </div>
        <div
          key={text} // a new filter starts at the top
          role="table"
          aria-label="Files"
          className="-mx-6 h-[46dvh] max-h-[470px] overflow-y-auto border-y border-divider max-sm:-mx-4"
          onScroll={({ currentTarget: el }) => limit < found.length && el.scrollHeight - el.scrollTop - el.clientHeight < 800 && setLimit(limit + PAGE)}
        >
          {found.slice(0, limit).map((f) => (
            <div key={f.name} role="row" className="flex min-h-11 items-center gap-2.5 border-b border-row-line px-6 py-1.5 last:border-b-0 max-sm:px-4">
              <FileBadge file={f} />
              <span className="flex min-w-0 flex-1 sm:items-center sm:gap-3 max-sm:flex-col">
                <span role="cell" className="min-w-0 truncate font-mono text-[13px] sm:flex-1" title={f.name}>{f.name}</span>
                <span role="cell" className="shrink-0 text-[13px] text-muted-foreground sm:w-28">{fileDate(f)}</span>
              </span>
              <span role="cell" className="w-18 shrink-0 text-right text-[13px] tabular-nums">{formatBytes(f.size)}</span>
            </div>
          ))}
          {!found.length && <p className="px-6 py-4 text-sm text-muted-foreground max-sm:px-4">No file here has “{text.trim()}” in its name.</p>}
        </div>
        <DialogFooter className="items-center">
          <span role="status" className="text-[13px] text-muted-foreground sm:mr-auto">
            {text.trim() ? `${found.length.toLocaleString()} of ${plural(list.length, 'file')}` : 'Sorted by name, as in the copied list.'}
          </span>
          <CopyButton
            className="max-sm:w-full"
            label={text.trim() ? `Copy ${plural(found.length, 'path')}` : 'Copy these paths'}
            disabled={!found.length}
            text={() => pathsToCopy({ prefix, rows: [{ ...row, list: found }] })}
          />
          <Button type="button" className="max-sm:hidden" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
