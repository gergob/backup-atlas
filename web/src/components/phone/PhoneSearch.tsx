import { useMemo, useState } from 'react'
import { Bookmark, ChevronDown, ChevronRight, Loader2, SearchX, X } from 'lucide-react'
import { DiscGlyph, KindBadge, Thumb } from '@/components/Glyphs'
import { FindOnDiscIcon } from '@/components/icons'
import { PhoneDetails } from '@/components/phone/PhoneDetails'
import { BarButton, Card, Label, LinkRow, rowClass } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Disc, Facets, SavedSearch, SearchResult } from '@/lib/api'
import { EMPTY_FILTERS, hasFilters, KIND_LABELS, KINDS, SORT_LABELS, type Filters, type Kind, type Sort } from '@/lib/filters'
import { cameraName, displayFolder, formatBytes, formatDay, plural } from '@/lib/format'
import { groupByDisc, highlighter, resultsTitle, type SearchState } from '@/lib/results'
import { useKeptList } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

// The Search tab: the field stays at the top, over the start screen or the results.
export function PhoneSearch({ inputRef, text, placeholder, searching, onText, onEnter, onClear, onSave, filterBar, children }: {
  inputRef: React.Ref<HTMLInputElement>
  text: string
  placeholder: string
  searching: boolean
  onText: (text: string) => void
  onEnter: () => void
  onClear: () => void
  onSave: () => void
  filterBar: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className={cn('flex shrink-0 items-center gap-1 bg-card py-1.5 pl-4', searching ? 'pr-1.5' : 'border-b pr-4')}>
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border-2 border-input pl-3 text-muted-foreground focus-within:border-primary">
          <FindOnDiscIcon className="size-[18px] shrink-0" />
          <input
            ref={inputRef}
            aria-label="Search all discs"
            type="text"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-ellipsis text-foreground outline-none placeholder:text-muted-foreground"
            placeholder={placeholder}
            value={text}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              onEnter()
              e.currentTarget.blur() // puts the keyboard away
            }}
          />
          {searching && (
            <button type="button" aria-label="Clear search" className="flex size-10 shrink-0 items-center justify-center" onClick={onClear}>
              <X className="size-[18px]" />
            </button>
          )}
        </label>
        {searching && (
          <BarButton label="Save search" onClick={onSave}>
            <Bookmark className="size-5" />
          </BarButton>
        )}
      </header>
      {filterBar}
      {children}
    </div>
  )
}

const KIND_FILES: Record<Kind, string> = {
  photo: 'a.jpg', video: 'a.mov', audio: 'a.flac', document: 'a.pdf', archive: 'a.zip', folder: 'a',
}

// Before typing: the saved searches, and a tile per kind that runs that filter.
export function SearchStart({ saved, facets, onRun, onFilters }: {
  saved: SavedSearch[]
  facets: Facets | null // of the whole catalog
  onRun: (s: SavedSearch) => void
  onFilters: (f: Filters) => void
}) {
  const counts = new Map(facets?.kinds.map((k) => [k.kind, k.count]))
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-4">
      {saved.length > 0 && (
        <>
          <Label>Saved searches</Label>
          <SavedList saved={saved} onRun={onRun} />
        </>
      )}
      <div className={cn(saved.length > 0 && 'pt-2')}>
        <Label>Browse by kind</Label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="flex h-14 items-center gap-2.5 rounded-[14px] border bg-card px-2.5 text-left active:bg-accent"
            onClick={() => onFilters({ ...EMPTY_FILTERS, kind: [kind] })}
          >
            <KindBadge entry={{ name: KIND_FILES[kind], is_dir: kind === 'folder' }} size={32} />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium">{KIND_LABELS[kind]}</span>
              <span className="block text-[13px] text-muted-foreground tabular-nums">
                {facets ? (counts.get(kind) ?? 0).toLocaleString() : ' '}
              </span>
            </span>
          </button>
        ))}
      </div>
      <p className="px-1.5 pt-2 text-[13px] text-muted-foreground">
        You can type filters too: <span className="font-mono text-foreground/80">{'kind:video size:>1gb taken:2024'}</span>
      </p>
    </div>
  )
}

export const SavedList = ({ saved, onRun }: { saved: SavedSearch[]; onRun: (s: SavedSearch) => void }) => (
  <Card>
    {saved.map((s) => (
      <LinkRow key={s.id} icon={<Bookmark className="size-[18px]" />} label={s.name} side={s.count.toLocaleString()} onClick={() => onRun(s)} />
    ))}
  </Card>
)

// One card per disc, which can be collapsed. Tapping a result opens its details. Render with a key per search.
export function PhoneResults({ id, search, discs, onSort, onMore, onReveal }: {
  id: string // of the search, to come back to where the list was
  search: SearchState
  discs: Map<number, Disc>
  onSort: (sort: Sort) => void
  onMore: () => void
  onReveal: (result: SearchResult) => void // shows it in its folder
}) {
  const groups = useMemo(() => groupByDisc(search.items), [search.items])
  const highlight = useMemo(() => highlighter(search.filters.q.trim()), [search.filters.q])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const [details, setDetails] = useState<SearchResult | null>(null)
  const detailsDisc = details && discs.get(details.disc_id)
  const list = useKeptList(`search:${id}`, search.items.length)
  const empty = !search.items.length

  return (
    <div ref={list.ref} onScroll={list.onScroll} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3.5">
      <div className="flex shrink-0 items-end gap-2 px-1">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl leading-tight font-bold tracking-[-0.02em] [overflow-wrap:anywhere]">
            {!empty || (!search.loading && !search.error) ? resultsTitle(search) : ' '}
          </h1>
          {!empty && (
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              on {groups.length.toLocaleString()}
              {search.hasMore ? '+' : ''} {groups.length === 1 && !search.hasMore ? 'disc' : 'discs'}
            </p>
          )}
        </div>
        {!empty && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-11 rounded-[10px] border-input bg-card px-3 text-[13px]" aria-label={`Sorted by ${SORT_LABELS[search.filters.sort]}`}>
                {SORT_LABELS[search.filters.sort]} <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              <DropdownMenuRadioGroup value={search.filters.sort} onValueChange={(v) => onSort(v as Sort)}>
                {(Object.keys(SORT_LABELS) as Sort[]).map((sort) => (
                  <DropdownMenuRadioItem key={sort} value={sort} className="h-11 text-[15px]">
                    {SORT_LABELS[sort]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {groups.map((g) => {
        const open = !collapsed.has(g.discId)
        return (
          <Card key={g.discId}>
            <h2>
              <button
                type="button"
                aria-expanded={open}
                className={cn('flex h-12 w-full items-center gap-2.5 bg-background/50 px-3 text-left', open && 'border-b border-divider')}
                onClick={() => {
                  const next = new Set(collapsed)
                  if (!next.delete(g.discId)) next.add(g.discId)
                  setCollapsed(next)
                }}
              >
                <DiscGlyph id={g.discId} size={22} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{g.discName}</span>
                <span className="text-[13px] font-normal text-muted-foreground">{plural(g.items.length, 'match', 'matches')}</span>
                <ChevronRight className={cn('size-[18px] text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden="true" />
              </button>
            </h2>
            {open && (
              <ul>
                {g.items.map((r) => (
                  <li key={r.id} className="border-b border-row-line last:border-b-0">
                    <button type="button" className={cn(rowClass, 'min-h-[68px] py-2')} onClick={() => (r.is_dir ? onReveal(r) : setDetails(r))}>
                      {r.thumb ? <Thumb entry={r} width={44} height={44} className="rounded-lg" /> : <KindBadge entry={r} size={44} />}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{highlight(r.name)}</span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">{displayFolder(r)}</span>
                        <span className="block truncate text-xs text-muted-foreground tabular-nums">
                          {[
                            (r.taken ?? r.modified) === null ? '' : formatDay((r.taken ?? r.modified)!),
                            r.meta ? cameraName(r.meta) : '',
                            formatBytes(r.size),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )
      })}

      <div className="flex shrink-0 justify-center text-center text-sm text-muted-foreground">
        {search.error ? (
          <div className="w-full">
            <p className="text-destructive">{search.error}</p>
            {search.hasMore && (
              <Button variant="outline" className="mt-2 h-11 w-full rounded-[10px]" onClick={onMore}>
                Try again
              </Button>
            )}
          </div>
        ) : search.loading ? (
          <Loader2 className="size-5 animate-spin" />
        ) : search.hasMore ? (
          <Button variant="outline" className="h-11 w-full rounded-[10px]" onClick={onMore}>
            Load more
          </Button>
        ) : empty ? (
          <div className="flex flex-col items-center gap-2 py-10">
            <SearchX className="size-8 text-muted-foreground/60" />
            {hasFilters(search.filters) ? 'Nothing found. Try removing a filter.' : 'Nothing found. Try part of the name, at least 3 letters.'}
          </div>
        ) : null}
      </div>

      {details && detailsDisc && (
        <PhoneDetails
          entry={details}
          disc={detailsDisc}
          onClose={() => setDetails(null)}
          onOpenFolder={() => onReveal(details)}
          onOpenCopy={onReveal}
        />
      )}
    </div>
  )
}
