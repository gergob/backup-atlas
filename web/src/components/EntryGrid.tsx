import { useEffect, useRef } from 'react'
import { Play } from 'lucide-react'
import { KindBadge, Thumb } from '@/components/Glyphs'
import type { Entry } from '@/lib/api'
import { formatBytes, formatDuration, tileDate } from '@/lib/format'
import { kindGroup } from '@/lib/kinds'
import { cn } from '@/lib/utils'

// The folder as tiles: the saved preview (or the kind badge on a gray tile), name, date and size.
// Same selection and keys as the table: click, Cmd/Ctrl-click, Shift-click, arrows, Enter.
export function EntryGrid({
  rows,
  selected,
  onSelectedChange,
  onActivate,
  revealId,
}: {
  rows: Entry[]
  selected: Set<number>
  onSelectedChange: (next: Set<number>) => void
  onActivate: (entry: Entry) => void
  revealId: number | null
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)

  useEffect(() => {
    if (revealId === null) return
    gridRef.current?.querySelector(`[data-id="${revealId}"]`)?.scrollIntoView({ block: 'center' })
  }, [revealId])

  function click(e: React.MouseEvent, index: number) {
    const id = rows[index].id
    if (e.shiftKey && anchor.current !== null) {
      const from = rows.findIndex((r) => r.id === anchor.current)
      const [a, b] = from < index ? [from, index] : [index, from]
      onSelectedChange(new Set(rows.slice(a, b + 1).map((r) => r.id)))
      return
    }
    anchor.current = id
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(selected)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      onSelectedChange(next)
    } else onSelectedChange(new Set([id]))
  }

  function columns() {
    const grid = gridRef.current
    if (!grid) return 1
    return getComputedStyle(grid).gridTemplateColumns.split(' ').length
  }

  function keyDown(e: React.KeyboardEvent) {
    const current = rows.findIndex((r) => r.id === anchor.current && selected.has(r.id))
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }[e.key]
    if (step !== undefined) {
      e.preventDefault()
      const next = current < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, current + step))
      anchor.current = rows[next].id
      onSelectedChange(new Set([rows[next].id]))
      gridRef.current?.querySelector(`[data-id="${rows[next].id}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && current >= 0) {
      onActivate(rows[current])
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto rounded-[14px] border bg-card">
      <div
        ref={gridRef}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Files"
        tabIndex={0}
        onKeyDown={keyDown}
        className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-4 gap-y-3 p-5 outline-none"
      >
        {rows.map((e, i) => {
          const on = selected.has(e.id)
          const video = kindGroup(e) === 'video'
          return (
            <div
              key={e.id}
              data-id={e.id}
              role="option"
              aria-selected={on}
              className={cn(
                'flex cursor-default flex-col gap-1.5 rounded-xl border-2 p-1.5 select-none',
                on ? 'border-primary bg-selected' : 'border-transparent hover:bg-background',
              )}
              onClick={(ev) => click(ev, i)}
              onDoubleClick={() => onActivate(e)}
              title={e.name}
            >
              <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                {e.thumb ? (
                  <Thumb entry={e} className="size-full rounded-none" />
                ) : (
                  <div className="flex size-full items-center justify-center">
                    <KindBadge entry={e} size={44} />
                  </div>
                )}
                {video && (e.thumb || e.meta?.duration) && (
                  <span className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                    <Play className="size-2.5 fill-white" />
                    {e.meta?.duration ? formatDuration(e.meta.duration) : ''}
                  </span>
                )}
              </div>
              <div className="min-w-0 px-0.5">
                <div className={cn('truncate text-[13px]', on && 'font-semibold text-selected-foreground')}>{e.name}</div>
                <div className="truncate text-xs text-muted-foreground tabular-nums">
                  {[tileDate(e.taken ?? e.modified), e.is_dir ? '' : formatBytes(e.size)].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
