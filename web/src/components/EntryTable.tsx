import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { KindBadge, Meter } from '@/components/Glyphs'
import type { Entry } from '@/lib/api'
import { defaultSort, sortEntries, tag, type Sort, type SortKey, type TableMode } from '@/lib/folder'
import { cameraName, formatBytes, formatDate, formatDuration, pixelsOrLength } from '@/lib/format'
import { kindLabel } from '@/lib/kinds'
import { audioFormat, audioQuality, isAudio, trackTitle } from '@/lib/music'
import { cn } from '@/lib/utils'

type Column = {
  key: SortKey
  label: string
  className?: string // width and alignment
  narrow?: boolean // hidden when the table is narrow
  cell: (entry: Entry, maxSize: number) => React.ReactNode
}

const muted = 'text-muted-foreground tabular-nums'

const SIZE_WITH_BAR: Column = {
  key: 'size',
  label: 'Size',
  className: 'w-[190px] text-right',
  cell: (e, max) => (
    <div className="flex items-center justify-end gap-2.5">
      <Meter percent={max ? (e.size / max) * 100 : 0} className="w-[72px]" />
      <span className="w-16 text-right tabular-nums">{formatBytes(e.size)}</span>
    </div>
  ),
}

const COLUMNS: Record<TableMode, Column[]> = {
  files: [
    { key: 'kind', label: 'Kind', className: 'w-[150px]', narrow: true, cell: (e) => <span className="text-muted-foreground">{e.is_archive ? 'ZIP archive' : kindLabel(e)}</span> },
    SIZE_WITH_BAR,
    { key: 'modified', label: 'Modified', className: 'w-[200px]', narrow: true, cell: (e) => <span className={muted}>{formatDate(e.modified)}</span> },
  ],
  media: [
    { key: 'taken', label: 'Taken', className: 'w-[190px]', narrow: true, cell: (e) => <span className="text-foreground/80 tabular-nums">{formatDate(e.taken)}</span> },
    { key: 'camera', label: 'Camera', className: 'w-[160px]', narrow: true, cell: (e) => <span className="text-muted-foreground">{e.meta ? cameraName(e.meta) : ''}</span> },
    { key: 'pixels', label: 'Size in px · Length', className: 'w-[160px]', narrow: true, cell: (e) => <span className={muted}>{pixelsOrLength(e.meta)}</span> },
    { key: 'size', label: 'Size', className: 'w-[100px] text-right', cell: (e) => <span className="tabular-nums">{formatBytes(e.size)}</span> },
  ],
  music: [
    { key: 'length', label: 'Length', className: 'w-[80px] text-right', cell: (e) => <span className="tabular-nums">{length(e)}</span> },
    { key: 'artist', label: 'Artist', className: 'w-[180px]', narrow: true, cell: (e) => <span className="text-foreground/80">{tag(e, 'artist')}</span> },
    { key: 'album', label: 'Album', className: 'w-[180px]', narrow: true, cell: (e) => <span className="text-foreground/80">{tag(e, 'album')}</span> },
    { key: 'size', label: 'Size', className: 'w-[100px] text-right', cell: (e) => <span className="tabular-nums">{formatBytes(e.size)}</span> },
  ],
  album: [
    { key: 'artist', label: 'Artist', className: 'w-[200px]', narrow: true, cell: (e) => <span className="text-foreground/80">{tag(e, 'artist')}</span> },
    { key: 'length', label: 'Length', className: 'w-[80px] text-right', cell: (e) => <span className="tabular-nums">{length(e)}</span> },
    { key: 'quality', label: 'Quality', className: 'w-[170px]', narrow: true, cell: (e) => <span className="text-muted-foreground">{isAudio(e) ? [audioFormat(e), audioQuality(e)].filter(Boolean).join(' · ') : ''}</span> },
    { key: 'size', label: 'Size', className: 'w-[100px] text-right', cell: (e) => <span className="tabular-nums">{formatBytes(e.size)}</span> },
  ],
}

function length(e: Entry) {
  return e.meta?.duration && !e.is_dir ? formatDuration(e.meta.duration) : ''
}

// The first columns: the file's name, or in an album the track number and title.
const LEAD: Record<'name' | 'album', Column[]> = {
  name: [
    {
      key: 'name',
      label: 'Name',
      cell: (e) => (
        <div className="flex items-center gap-3" title={e.name}>
          <KindBadge entry={e} />
          <span className="truncate font-medium">{e.name}</span>
        </div>
      ),
    },
  ],
  album: [
    {
      key: 'track',
      label: '#',
      className: 'w-[56px] text-right',
      cell: (e) => <span className="text-[15px] text-muted-foreground tabular-nums">{isAudio(e) ? (e.meta?.track ?? '') : ''}</span>,
    },
    {
      key: 'title',
      label: 'Title',
      cell: (e) =>
        isAudio(e) ? (
          <div className="min-w-0 leading-tight" title={e.name}>
            <div className="truncate font-medium">{trackTitle(e)}</div>
            {e.meta?.title?.trim() && <div className="truncate font-mono text-[11px] text-muted-foreground">{e.name}</div>}
          </div>
        ) : (
          <div className="flex items-center gap-3" title={e.name}>
            <KindBadge entry={e} />
            <span className="truncate font-medium">{e.name}</span>
          </div>
        ),
    },
  ],
}

// A sortable list of files and folders in a rounded card. Folders come first.
// Selection: click, Ctrl/Cmd-click to toggle, Shift-click for a range; Ctrl/Cmd-A, Enter, Esc.
export function EntryTable({
  rows,
  mode = 'files',
  selected,
  onSelectedChange,
  onActivate,
  revealId,
}: {
  rows: Entry[]
  mode?: TableMode
  selected: Set<number>
  onSelectedChange: (next: Set<number>) => void
  onActivate: (entry: Entry) => void // double-click, or Enter
  revealId?: number | null // scroll this row into view
}) {
  const [sort, setSort] = useState<Sort | null>(null) // null until a header is clicked
  const anchor = useRef<number | null>(null)
  const body = useRef<HTMLTableSectionElement>(null)
  const lead = LEAD[mode === 'album' ? 'album' : 'name']
  const columns = COLUMNS[mode]
  // Photo folders start sorted by date taken, albums by track. A sort column this mode lacks
  // falls back too.
  const valid = sort && [...lead, ...columns].some((c) => c.key === sort.key)
  const { key: sortKey, desc } = valid ? sort : defaultSort(mode)

  const sorted = useMemo(() => sortEntries(rows, { key: sortKey, desc }), [rows, desc, sortKey])
  const maxSize = useMemo(() => rows.reduce((m, r) => Math.max(m, r.size), 0), [rows])

  useEffect(() => {
    if (revealId == null) return
    body.current?.querySelector(`[data-id="${revealId}"]`)?.scrollIntoView({ block: 'center' })
  }, [revealId, sorted])

  function click(e: React.MouseEvent, entry: Entry, index: number) {
    if (e.shiftKey && anchor.current !== null) {
      const from = sorted.findIndex((r) => r.id === anchor.current)
      const [lo, hi] = from < 0 ? [index, index] : [Math.min(from, index), Math.max(from, index)]
      const range = sorted.slice(lo, hi + 1).map((r) => r.id)
      onSelectedChange(new Set(e.metaKey || e.ctrlKey ? [...selected, ...range] : range))
      return
    }
    anchor.current = entry.id
    if (e.metaKey || e.ctrlKey) {
      const next = new Set(selected)
      if (next.has(entry.id)) next.delete(entry.id)
      else next.add(entry.id)
      onSelectedChange(next)
    } else {
      onSelectedChange(new Set([entry.id]))
    }
  }

  function keyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
      e.preventDefault()
      onSelectedChange(new Set(sorted.map((r) => r.id)))
    } else if (e.key === 'Enter' && selected.size === 1) {
      const entry = sorted.find((r) => selected.has(r.id))
      if (entry) onActivate(entry)
    } else if (e.key === 'Escape') {
      onSelectedChange(new Set())
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const current = sorted.findIndex((r) => r.id === anchor.current)
      const next = Math.min(sorted.length - 1, Math.max(0, current + (e.key === 'ArrowDown' ? 1 : -1)))
      const entry = sorted[current < 0 ? 0 : next]
      if (!entry) return
      anchor.current = entry.id
      onSelectedChange(new Set([entry.id]))
      body.current?.querySelector(`[data-id="${entry.id}"]`)?.scrollIntoView({ block: 'nearest' })
    }
  }

  const header = (key: SortKey, label: string, className?: string, narrow?: boolean) => (
    <th
      key={key}
      className={cn('h-11 border-b border-divider px-4 text-left text-xs font-medium', className, narrow && 'hidden @2xl:table-cell')}
      aria-sort={sortKey === key ? (desc ? 'descending' : 'ascending') : undefined}
    >
      <button
        type="button"
        className={cn(
          'inline-flex items-center gap-1 text-muted-foreground hover:text-foreground',
          sortKey === key && 'text-foreground',
        )}
        onClick={() => setSort({ key, desc: sortKey === key ? !desc : false })}
      >
        {label}
        {sortKey === key && (desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
      </button>
    </th>
  )

  return (
    <div className="@container min-h-0 flex-1 overflow-auto rounded-[14px] border bg-card">
      <table className="w-full table-fixed border-collapse text-sm outline-none" tabIndex={0} onKeyDown={keyDown}>
        <thead className="sticky top-0 z-10 bg-card">
          <tr>
            {[...lead, ...columns].map((c) => header(c.key, c.label, c.className, c.narrow))}
          </tr>
        </thead>
        <tbody ref={body}>
          {sorted.map((entry, index) => {
            const isSelected = selected.has(entry.id)
            return (
              <tr
                key={entry.id}
                data-id={entry.id}
                aria-selected={isSelected}
                className={cn('cursor-default select-none', isSelected ? 'bg-selected' : 'hover:bg-background')}
                onClick={(e) => click(e, entry, index)}
                onDoubleClick={() => onActivate(entry)}
              >
                {[...lead, ...columns].map((c) => (
                  <td
                    key={c.key}
                    className={cn('truncate border-b border-row-line px-4 py-[9px]', c.className, c.narrow && 'hidden @2xl:table-cell')}
                  >
                    {c.cell(entry, maxSize)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
