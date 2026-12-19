import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, ChevronRight, Loader2, SearchX } from 'lucide-react'
import { DiscGlyph, KindBadge, Thumb } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { SearchResult } from '@/lib/api'
import { SORT_LABELS, hasFilters, type Sort } from '@/lib/filters'
import { cameraName, displayFolder, formatBytes, formatDate, plural } from '@/lib/format'
import { groupByDisc, highlighter, resultsTitle, type SearchState } from '@/lib/results'
import { cn } from '@/lib/utils'

// Search results: one card per disc, in the order results arrive; each disc can be collapsed.
// Click selects, arrows move (skipping collapsed discs), Enter or double-click opens the folder.
// Render with a key per search so a new search starts with every disc expanded.
export function SearchResults({
  search,
  discCount,
  selectedId,
  onSelect,
  onOpen,
  onLoadMore,
  onSortChange,
  filterBar,
}: {
  search: SearchState
  discCount: number
  selectedId: number | null
  onSelect: (id: number | null) => void
  onOpen: (result: SearchResult) => void
  onLoadMore: () => void
  onSortChange: (sort: Sort) => void
  filterBar: React.ReactNode
}) {
  const q = search.filters.q.trim()
  const groups = useMemo(() => groupByDisc(search.items), [search.items])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  // Keyboard order follows the open groups, not the raw result order.
  const ordered = useMemo(
    () => groups.filter((g) => !collapsed.has(g.discId)).flatMap((g) => g.items),
    [groups, collapsed],
  )

  function toggleGroup(discId: number) {
    const next = new Set(collapsed)
    if (next.has(discId)) next.delete(discId)
    else {
      next.add(discId)
      // A hidden result can't stay selected.
      if (search.items.some((r) => r.id === selectedId && r.disc_id === discId)) onSelect(null)
    }
    setCollapsed(next)
  }
  const highlight = useMemo(() => highlighter(q), [q])
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (selectedId == null) return
    listRef.current?.querySelector(`[data-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  function keyDown(e: React.KeyboardEvent) {
    const index = ordered.findIndex((r) => r.id === selectedId)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = index < 0 ? 0 : Math.min(ordered.length - 1, Math.max(0, index + (e.key === 'ArrowDown' ? 1 : -1)))
      onSelect(ordered[next]?.id ?? null)
    } else if (e.key === 'Enter' && index >= 0) {
      onOpen(ordered[index])
    }
  }

  const title = resultsTitle(search)
  return (
    <div
      className="min-h-0 flex-1 overflow-auto outline-none"
      tabIndex={-1}
      onKeyDown={keyDown}
      onFocus={(e) => {
        // Taking the keyboard from the search box: select the first visible match.
        if (e.target === e.currentTarget && !ordered.some((r) => r.id === selectedId)) onSelect(ordered[0]?.id ?? null)
      }}
      ref={listRef}
      data-search-results
    >
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-6 pt-5 pb-7">
        {filterBar}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[22px] font-bold tracking-[-0.02em]">
            {search.items.length > 0 || (!search.loading && !search.error) ? title : '\u00a0'}
          </h1>
          {search.items.length > 0 && (
            <span className="text-[13px] text-muted-foreground">
              on {groups.length}
              {search.hasMore ? '+' : ''} of {plural(discCount, 'disc')} · press Enter to open the selected folder
            </span>
          )}
          <div className="ml-auto flex items-center gap-2 text-[13px] text-muted-foreground">
            Sorted by
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 rounded-[10px] bg-card text-foreground">
                  {SORT_LABELS[search.filters.sort]} <ChevronDown className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuRadioGroup value={search.filters.sort} onValueChange={(v) => onSortChange(v as Sort)}>
                  {(Object.keys(SORT_LABELS) as Sort[]).map((sort) => (
                    <DropdownMenuRadioItem key={sort} value={sort}>
                      {SORT_LABELS[sort]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {groups.map((group) => {
          const open = !collapsed.has(group.discId)
          return (
            <section key={group.discId} className="overflow-hidden rounded-[14px] border bg-card">
              <h2>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`results-${group.discId}`}
                  className={cn(
                    'flex w-full items-center gap-2.5 bg-background/50 px-4 py-3 text-left hover:bg-background',
                    open && 'border-b border-divider',
                  )}
                  onClick={() => toggleGroup(group.discId)}
                >
                  <DiscGlyph id={group.discId} size={20} />
                  <span className="font-semibold">{group.discName}</span>
                  <span className="text-[13px] font-normal text-muted-foreground">
                    {plural(group.items.length, 'match', 'matches')}
                  </span>
                  <ChevronRight
                    className={cn('ml-auto size-4 text-muted-foreground transition-transform', open && 'rotate-90')}
                    aria-hidden="true"
                  />
                </button>
              </h2>
              {open && (
                <ul id={`results-${group.discId}`}>
                  {group.items.map((r) => (
                    <li
                      key={r.id}
                      data-id={r.id}
                      aria-selected={r.id === selectedId}
                      className={cn(
                        'flex cursor-default items-center gap-3 border-b border-row-line px-4 py-2.5 select-none last:border-b-0',
                        r.id === selectedId ? 'bg-selected' : 'hover:bg-background',
                      )}
                      onClick={() => onSelect(r.id)}
                      onDoubleClick={() => onOpen(r)}
                    >
                      {r.thumb ? <Thumb entry={r} width={44} height={33} /> : <KindBadge entry={r} />}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium" title={r.name}>
                          {highlight(r.name)}
                        </div>
                        <div className="truncate font-mono text-xs text-muted-foreground" title={displayFolder(r)}>
                          {displayFolder(r)}
                        </div>
                      </div>
                      <span className="hidden w-[170px] shrink-0 text-muted-foreground tabular-nums md:block" title={r.taken ? 'Taken' : 'Modified'}>
                        {formatDate(r.taken ?? r.modified)}
                      </span>
                      <span className="hidden w-[120px] shrink-0 truncate text-muted-foreground lg:block">
                        {r.meta ? cameraName(r.meta) : ''}
                      </span>
                      <span className="w-20 shrink-0 text-right tabular-nums">{r.is_dir ? '' : formatBytes(r.size)}</span>
                      <button
                        type="button"
                        className="flex shrink-0 items-center gap-1 rounded-md px-1 text-[13px] font-medium text-primary hover:text-primary-hover hover:underline"
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpen(r)
                        }}
                      >
                        Open folder <ArrowRight className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        })}

        <div className="flex justify-center text-sm text-muted-foreground">
          {search.error ? (
            <div className="flex flex-col items-center gap-2">
              <span className="text-destructive">{search.error}</span>
              {search.hasMore && (
                <Button variant="outline" onClick={onLoadMore}>
                  Try again
                </Button>
              )}
            </div>
          ) : search.loading ? (
            <Loader2 className="size-5 animate-spin" />
          ) : search.hasMore ? (
            <Button variant="outline" onClick={onLoadMore}>
              Load more
            </Button>
          ) : search.items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10">
              <SearchX className="size-8 text-muted-foreground/60" />
              <span>
                {hasFilters(search.filters) ? 'Nothing found. Try removing a filter.' : 'Nothing found. Try part of the name, at least 3 letters.'}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
