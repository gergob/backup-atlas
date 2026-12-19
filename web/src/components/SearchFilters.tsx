import { useMemo, useState } from 'react'
import { Bookmark, Check, ListFilter, Plus, X } from 'lucide-react'
import { DiscGlyph } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Disc, Facets } from '@/lib/api'
import {
  KINDS,
  KIND_LABELS,
  SIZE_PRESETS,
  dayFromInput,
  dayToInput,
  endOfDay,
  facetCameraLabel,
  parseSize,
  sizeLabel,
  startOfDay,
  takenLabel,
  yearRange,
  type Filters,
  type Kind,
} from '@/lib/filters'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

type Key = 'kind' | 'camera' | 'taken' | 'size' | 'disc'
const ORDER: Key[] = ['kind', 'camera', 'taken', 'size', 'disc']
const LABELS: Record<Key, string> = { kind: 'Kind', camera: 'Camera', taken: 'Taken', size: 'Size', disc: 'Disc' }

// The row above search results: active filters as chips, the rest as dashed "+" chips, each
// opening a small menu; Clear all and Save search on the right. On a phone the chips scroll
// sideways and open a sheet (Save search is next to the search field there).
export function SearchFilters({
  filters,
  onChange,
  facets,
  cameraLabels,
  discs,
  onSave,
  phone,
}: {
  filters: Filters
  onChange: (f: Filters) => void
  facets: Facets | null
  cameraLabels: Map<string, string>
  discs: Disc[]
  onSave: () => void
  phone?: { found: string; hidden: boolean } // what the sheet's button shows ("128 photos"), and whether to leave out the chips
}) {
  const [open, setOpen] = useState<Key | null>(null)
  const [typed, setTyped] = useState(false) // a size in the sheet that isn't applied yet
  const [cleared, setCleared] = useState(0) // empties the sheet's fields
  const closeSheet = () => {
    setOpen(null)
    setTyped(false)
  }
  const active = (key: Key) => value(key) !== ''
  function value(key: Key): string {
    switch (key) {
      case 'kind':
        return filters.kind.map((k) => KIND_LABELS[k]).join(', ')
      case 'camera':
        return filters.camera.map((c) => cameraLabels.get(c) ?? c).join(', ')
      case 'taken':
        return takenLabel(filters.taken_from, filters.taken_to)
      case 'size':
        return sizeLabel(filters.size_min, filters.size_max)
      case 'disc':
        return filters.disc.join(', ')
    }
  }
  const clear = (key: Key): Filters => {
    switch (key) {
      case 'kind':
        return { ...filters, kind: [] }
      case 'camera':
        return { ...filters, camera: [] }
      case 'taken':
        return { ...filters, taken_from: null, taken_to: null }
      case 'size':
        return { ...filters, size_min: null, size_max: null }
      case 'disc':
        return { ...filters, disc: [] }
    }
  }
  const any = ORDER.some(active)
  const keys = [...ORDER.filter(active), ...ORDER.filter((k) => !active(k))]

  if (phone) {
    return (
      <>
        {!phone.hidden && (
          <div className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto border-b bg-card px-4 pt-1.5 pb-3">
            {keys.map((key) => (
              <div
                key={key}
                className={cn(
                  'flex h-9 shrink-0 items-center rounded-full border text-[13px]',
                  active(key) ? 'border-primary/40 bg-selected text-selected-foreground' : 'border-dashed border-input text-foreground/80',
                )}
              >
                <button
                  type="button"
                  className={cn('flex h-full items-center gap-1.5 rounded-full pl-3', active(key) ? 'pr-1' : 'pr-3.5')}
                  onClick={() => setOpen(key)}
                >
                  {!active(key) && <Plus className="size-3.5" />}
                  {LABELS[key]}
                  {active(key) && <span className="max-w-48 truncate font-semibold">{value(key)}</span>}
                </button>
                {active(key) && (
                  <button
                    type="button"
                    aria-label={`Remove the ${LABELS[key].toLowerCase()} filter`}
                    className="flex h-full w-9 items-center justify-center rounded-full"
                    onClick={() => onChange(clear(key))}
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {open && (
          <Dialog open onOpenChange={(o) => !o && closeSheet()}>
            <DialogContent aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
              <DialogTitle>{LABELS[open]}</DialogTitle>
              {open === 'kind' && <KindMenu filters={filters} onChange={onChange} facets={facets} />}
              {open === 'camera' && <CameraMenu filters={filters} onChange={onChange} facets={facets} />}
              {open === 'taken' && <TakenMenu key={cleared} filters={filters} onChange={onChange} />}
              {open === 'size' && <SizeMenu key={cleared} filters={filters} onChange={onChange} close={closeSheet} onTyped={setTyped} />}
              {open === 'disc' && <DiscMenu filters={filters} onChange={onChange} facets={facets} discs={discs} />}
              <div className="grid grid-cols-2 gap-2.5">
                <Button variant="outline" className="h-12 rounded-[10px] text-[15px]" disabled={!active(open) && !typed}
                  onClick={() => {
                    onChange(clear(open))
                    setTyped(false)
                    setCleared((n) => n + 1)
                  }}
                >
                  Clear
                </Button>
                {typed ? (
                  <Button key="apply" type="submit" form="size-form" className="h-12 rounded-[10px] text-[15px] font-semibold">
                    Show matches
                  </Button>
                ) : (
                  <Button key="show" className="h-12 rounded-[10px] text-[15px] font-semibold" onClick={closeSheet}>
                    {phone.found ? `Show ${phone.found}` : 'Done'}
                  </Button>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ListFilter className="mr-1 size-4 text-muted-foreground" aria-hidden="true" />
      {keys.map((key) => (
        <Popover key={key} open={open === key} onOpenChange={(o) => setOpen(o ? key : null)}>
          <div
            className={cn(
              'flex h-8 items-center rounded-full border text-[13px]',
              active(key)
                ? 'border-primary/30 bg-selected text-selected-foreground'
                : 'border-dashed border-input text-foreground/80 hover:bg-card',
              open === key && 'ring-3 ring-primary/15',
            )}
          >
            <PopoverTrigger asChild>
              <button type="button" className="flex h-full items-center gap-1.5 rounded-full pr-1.5 pl-3 outline-none">
                {active(key) ? (
                  <>
                    <span className="opacity-80">{LABELS[key]}</span>
                    <span className="max-w-60 truncate font-semibold">{value(key)}</span>
                  </>
                ) : (
                  <>
                    <Plus className="size-3.5" /> {LABELS[key]}
                  </>
                )}
              </button>
            </PopoverTrigger>
            {active(key) ? (
              <button
                type="button"
                aria-label={`Remove the ${LABELS[key].toLowerCase()} filter`}
                className="mr-1.5 flex size-5 items-center justify-center rounded-full hover:bg-primary/15"
                onClick={() => onChange(clear(key))}
              >
                <X className="size-3.5" />
              </button>
            ) : (
              <span className="w-1.5" />
            )}
          </div>
          <PopoverContent align="start" className="w-[300px] rounded-[14px] p-3.5">
            <div className="mb-2.5 text-sm font-semibold">{LABELS[key]}</div>
            {key === 'kind' && <KindMenu filters={filters} onChange={onChange} facets={facets} />}
            {key === 'camera' && <CameraMenu filters={filters} onChange={onChange} facets={facets} />}
            {key === 'taken' && <TakenMenu filters={filters} onChange={onChange} close={() => setOpen(null)} />}
            {key === 'size' && <SizeMenu filters={filters} onChange={onChange} close={() => setOpen(null)} />}
            {key === 'disc' && <DiscMenu filters={filters} onChange={onChange} facets={facets} discs={discs} />}
          </PopoverContent>
        </Popover>
      ))}
      <div className="ml-auto flex items-center gap-2">
        {any && (
          <Button
            variant="ghost"
            className="h-9 px-2.5 text-muted-foreground"
            onClick={() => onChange({ ...filters, kind: [], camera: [], disc: [], taken_from: null, taken_to: null, size_min: null, size_max: null })}
          >
            Clear all
          </Button>
        )}
        <Button variant="outline" className="h-9 rounded-[10px] bg-card" onClick={onSave}>
          <Bookmark /> Save search
        </Button>
      </div>
    </div>
  )
}

type MenuProps = { filters: Filters; onChange: (f: Filters) => void }

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item]
}

function Row({ checked, label, count, onClick, icon }: { checked: boolean; label: string; count?: string; onClick: () => void; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-accent max-sm:min-h-11 max-sm:text-[15px]', checked && 'bg-accent')}
      onClick={onClick}
    >
      <Check className={cn('size-4 shrink-0 text-primary', !checked && 'invisible')} />
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
    </button>
  )
}

function KindMenu({ filters, onChange, facets }: MenuProps & { facets: Facets | null }) {
  const counts = new Map(facets?.kinds.map((k) => [k.kind, k.count]))
  return (
    <div className="flex flex-col" role="menu">
      {KINDS.map((kind: Kind) => (
        <Row
          key={kind}
          checked={filters.kind.includes(kind)}
          label={KIND_LABELS[kind]}
          count={counts.has(kind) ? counts.get(kind)!.toLocaleString() : facets ? '0' : ''}
          onClick={() => onChange({ ...filters, kind: toggle(filters.kind, kind) })}
        />
      ))}
    </div>
  )
}

function CameraMenu({ filters, onChange, facets }: MenuProps & { facets: Facets | null }) {
  const [find, setFind] = useState('')
  const rows = useMemo(() => {
    const list = (facets?.cameras ?? []).map((c) => ({ camera: c.camera, label: facetCameraLabel(c), count: c.count }))
    for (const picked of filters.camera) if (!list.some((c) => c.camera === picked)) list.push({ camera: picked, label: picked, count: 0 })
    const q = find.trim().toLowerCase()
    return q ? list.filter((c) => c.label.toLowerCase().includes(q)) : list
  }, [facets, filters.camera, find])
  return (
    <div className="flex flex-col gap-2">
      <input
        className="h-9 rounded-[10px] border bg-card px-3 text-sm outline-none focus:border-primary focus:ring-3 focus:ring-primary/15"
        placeholder="Find a camera"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        autoFocus={!window.matchMedia('(width < 40rem)').matches}
      />
      <div className="flex max-h-64 flex-col overflow-y-auto" role="menu">
        {rows.length === 0 && <p className="px-2.5 py-2 text-sm text-muted-foreground">{facets ? 'No cameras' : 'Loading…'}</p>}
        {rows.map((c) => (
          <Row
            key={c.camera}
            checked={filters.camera.includes(c.camera)}
            label={c.label}
            count={c.count.toLocaleString()}
            onClick={() => onChange({ ...filters, camera: toggle(filters.camera, c.camera) })}
          />
        ))}
      </div>
    </div>
  )
}

function DiscMenu({ filters, onChange, facets, discs }: MenuProps & { facets: Facets | null; discs: Disc[] }) {
  const counts = new Map(facets?.discs.map((d) => [d.disc, d.count]))
  return (
    <div className="flex max-h-72 flex-col overflow-y-auto" role="menu">
      {discs.map((d) => (
        <Row
          key={d.id}
          checked={filters.disc.includes(d.name)}
          icon={<DiscGlyph id={d.id} size={18} />}
          label={d.name}
          count={facets ? `${(counts.get(d.name) ?? 0).toLocaleString()}` : ''}
          onClick={() => onChange({ ...filters, disc: toggle(filters.disc, d.name) })}
        />
      ))}
    </div>
  )
}

const Preset = ({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) => (
  <button
    type="button"
    aria-pressed={on}
    className={cn(
      'h-8 rounded-lg border px-2.5 text-[13px] hover:bg-accent max-sm:h-11 max-sm:rounded-[10px] max-sm:px-3.5 max-sm:text-[15px]',
      on && 'border-primary/40 bg-selected font-semibold text-selected-foreground hover:bg-selected',
    )}
    onClick={onClick}
  >
    {children}
  </button>
)

function TakenMenu({ filters, onChange, close }: MenuProps & { close?: () => void }) {
  const [from, setFrom] = useState(dayToInput(filters.taken_from))
  const [to, setTo] = useState(dayToInput(filters.taken_to))
  const [now] = useState(() => new Date())
  const year = now.getFullYear()
  const lastYear: [number, number] = [startOfDay(new Date(year - 1, now.getMonth(), now.getDate() + 1)), endOfDay(now)]
  const set = (range: readonly [number, number] | null) => {
    onChange({ ...filters, taken_from: range?.[0] ?? null, taken_to: range?.[1] ?? null })
    setFrom(dayToInput(range?.[0] ?? null))
    setTo(dayToInput(range?.[1] ?? null))
    close?.()
  }
  const is = (range: readonly [number, number]) => filters.taken_from === range[0] && filters.taken_to === range[1]
  const apply = (a: string, b: string) => {
    const [first, last] = [dayFromInput(a), dayFromInput(b)]
    onChange({ ...filters, taken_from: first && startOfDay(first), taken_to: last && endOfDay(last) })
    close?.()
  }
  // Without an Apply button, a date counts as soon as it's a whole one (or emptied).
  const type = (a: string, b: string) => {
    setFrom(a)
    setTo(b)
    if (!close && [a, b].every((v) => !v || dayFromInput(v))) apply(a, b)
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        <Preset on={filters.taken_from === null && filters.taken_to === null} onClick={() => set(null)}>Any time</Preset>
        <Preset on={is(lastYear)} onClick={() => set(lastYear)}>Last 12 months</Preset>
        {[year, year - 1, year - 2, year - 3].map((y) => (
          <Preset key={y} on={is(yearRange(y))} onClick={() => set(yearRange(y))}>{y}</Preset>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        {([['From', from, (v: string) => type(v, to)], ['To', to, (v: string) => type(from, v)]] as const).map(([label, value, change]) => (
          <label key={label} className="grid gap-1">
            {label}
            <input type="date" className="h-9 w-full min-w-0 rounded-[10px] border bg-card px-2 text-sm text-foreground max-sm:h-12" value={value} onChange={(e) => change(e.target.value)} />
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Uses the date taken, or the modified date for files without one.</p>
      {close && (
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => set(null)}>Clear</Button>
          <Button size="sm" onClick={() => apply(from, to)}>Apply</Button>
        </div>
      )}
    </div>
  )
}

// On a phone (`onTyped`) the sheet's own button applies what was typed, by submitting the form.
function SizeMenu({ filters, onChange, close, onTyped }: MenuProps & { close: () => void; onTyped?: (typed: boolean) => void }) {
  const [min, setMin] = useState(filters.size_min === null ? '' : formatBytes(filters.size_min))
  const [max, setMax] = useState(filters.size_max === null ? '' : formatBytes(filters.size_max))
  const apply = () => {
    onChange({ ...filters, size_min: min.trim() ? parseSize(min) : null, size_max: max.trim() ? parseSize(max) : null })
    close()
  }
  const bad = (min.trim() && parseSize(min) === null) || (max.trim() && parseSize(max) === null)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {SIZE_PRESETS.map((p) => (
          <Preset
            key={p.label}
            on={filters.size_min === p.min && filters.size_max === p.max}
            onClick={() => {
              onChange({ ...filters, size_min: p.min, size_max: p.max })
              setMin(p.min === null ? '' : formatBytes(p.min))
              setMax(p.max === null ? '' : formatBytes(p.max))
              if (onTyped) onTyped(false)
              else close()
            }}
          >
            {p.label}
          </Preset>
        ))}
      </div>
      <form
        id="size-form"
        className="flex items-center gap-2 text-sm"
        onChange={() => onTyped?.(true)}
        onSubmit={(e) => {
          e.preventDefault()
          if (!bad) apply()
        }}
      >
        <input className="h-9 w-24 max-sm:min-w-0 max-sm:flex-1 rounded-[10px] border bg-card px-2.5 max-sm:h-12" placeholder="any" value={min} onChange={(e) => setMin(e.target.value)} aria-label="At least" />
        <span className="text-muted-foreground">to</span>
        <input className="h-9 w-24 max-sm:min-w-0 max-sm:flex-1 rounded-[10px] border bg-card px-2.5 max-sm:h-12" placeholder="any" value={max} onChange={(e) => setMax(e.target.value)} aria-label="At most" />
        {!onTyped && <Button size="sm" type="submit" disabled={!!bad} className="ml-auto">Apply</Button>}
      </form>
      <p className={cn('text-xs text-muted-foreground', onTyped && bad && 'text-destructive')}>Sizes like 500 KB, 1.5 GB or 2g.</p>
    </div>
  )
}
