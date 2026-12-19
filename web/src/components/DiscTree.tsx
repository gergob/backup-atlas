import { useEffect, useRef } from 'react'
import { ChevronRight, Loader2, Pencil } from 'lucide-react'
import { DiscGlyph, FolderIcon, Meter } from '@/components/Glyphs'
import type { Disc, Entry } from '@/lib/api'
import { countSources, discHue, discMedia, isFolderSource } from '@/lib/discs'
import { formatBytes, plural } from '@/lib/format'
import type { Location } from '@/lib/route'
import { discNodeKey, folderKey, folderNodeKey } from '@/lib/useFolderCache'
import { cn } from '@/lib/utils'

type TreeProps = {
  folders: Record<string, Entry[]>
  ensure: (discId: number, parentId: number | null) => void
  expanded: Set<string>
  toggle: (nodeKey: string) => void
  location: Location | null
  onNavigate: (location: Location) => void
}

// The Library sidebar: one card per disc, holding its folder tree when expanded.
export function DiscTree({
  discs,
  onEdit,
  ...tree
}: TreeProps & { discs: Disc[]; onEdit: (disc: Disc) => void }) {
  const total = discs.reduce((n, d) => n + d.total_bytes, 0)
  return (
    <div className="flex flex-col gap-1.5 px-3 py-4">
      <div className="flex items-baseline justify-between px-2 pb-2">
        <span className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Library</span>
        <span className="text-xs text-muted-foreground">
          {discs.length ? `${libraryCount(discs)} · ${formatBytes(total)}` : 'No discs yet'}
        </span>
      </div>
      <ul className="flex flex-col gap-1.5" role="tree" aria-label="Discs">
        {discs.map((disc) => (
          <DiscCard key={disc.id} disc={disc} onEdit={onEdit} {...tree} />
        ))}
      </ul>
    </div>
  )
}

// "8 discs", "2 folders", or "5 sources" when there are both.
function libraryCount(discs: Disc[]) {
  const folders = discs.filter(isFolderSource).length
  return folders && folders < discs.length ? plural(discs.length, 'source') : countSources(discs)
}

function DiscCard({ disc, onEdit, ...tree }: TreeProps & { disc: Disc; onEdit: (disc: Disc) => void }) {
  const open = tree.expanded.has(discNodeKey(disc.id))
  const current = tree.location?.disc.id === disc.id
  const atRoot = current && tree.location!.path.length === 0
  const media = discMedia(disc)
  const select = () => {
    tree.onNavigate({ disc, path: [] })
    if (!open) tree.toggle(discNodeKey(disc.id))
  }

  return (
    <li
      role="treeitem"
      aria-expanded={open}
      aria-selected={atRoot}
      className={cn(
        'group rounded-xl border px-2.5 pt-2.5 pb-3 transition-colors',
        current ? 'border-input bg-card shadow-[0_1px_3px_rgba(24,24,27,0.06)]' : 'border-transparent hover:bg-card/60',
      )}
    >
      <div className="flex cursor-default items-center gap-2.5" onClick={select} title={disc.notes || undefined}>
        <DiscGlyph id={disc.id} />
        <div className="min-w-0 flex-1">
          <div className={cn('truncate font-semibold', atRoot && 'text-selected-foreground')}>{disc.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {plural(disc.file_count, 'file')} · {formatBytes(disc.total_bytes)}
          </div>
        </div>
        <IconButton
          label={`Edit ${disc.name}`}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => onEdit(disc)}
        >
          <Pencil className="size-3.5" />
        </IconButton>
        {disc.dir_count > 0 && (
          <IconButton label={open ? 'Collapse' : 'Expand'} onClick={() => tree.toggle(discNodeKey(disc.id))}>
            <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
          </IconButton>
        )}
      </div>
      {media && (
        <div className="mt-2.5 ml-11">
          <Meter percent={media.percent} color={discHue(disc.id)} />
          <div className="mt-1 text-[11px] text-muted-foreground">{media.caption}</div>
        </div>
      )}
      {open && (
        <div className="mt-2.5 ml-[30px]">
          <Children {...tree} disc={disc} parent={[]} depth={0} />
        </div>
      )}
    </li>
  )
}

function IconButton({
  label,
  className,
  onClick,
  children,
}: {
  label: string
  className?: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground',
        className,
      )}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      {children}
    </button>
  )
}

function Children({
  disc,
  parent,
  depth,
  ...tree
}: TreeProps & { disc: Disc; parent: Entry[]; depth: number }) {
  const parentId = parent.at(-1)?.id ?? null
  const { ensure } = tree
  useEffect(() => ensure(disc.id, parentId), [ensure, disc.id, parentId])
  const entries = tree.folders[folderKey(disc.id, parentId)]

  if (!entries) {
    return (
      <div className="py-1.5 text-muted-foreground" style={{ paddingLeft: 8 + depth * 22 }}>
        <Loader2 className="size-3.5 animate-spin" />
      </div>
    )
  }
  return (
    <ul role="group" className="flex flex-col gap-0.5">
      {entries
        .filter((e) => e.is_dir)
        .map((folder) => {
          const path = [...parent, folder]
          const open = tree.expanded.has(folderNodeKey(folder.id))
          const current = tree.location?.path.at(-1)?.id === folder.id
          return (
            <li key={folder.id} role="treeitem" aria-expanded={open} aria-selected={current}>
              <TreeRow
                active={current}
                depth={depth}
                expandable={folder.has_subdirs}
                open={open}
                onToggle={() => tree.toggle(folderNodeKey(folder.id))}
                onSelect={() => tree.onNavigate({ disc, path })}
              >
                <FolderIcon />
                <span className="truncate">{folder.name}</span>
              </TreeRow>
              {open && folder.has_subdirs && (
                <Children {...tree} disc={disc} parent={path} depth={depth + 1} />
              )}
            </li>
          )
        })}
    </ul>
  )
}

function TreeRow({
  active,
  depth,
  expandable,
  open,
  onToggle,
  onSelect,
  children,
}: {
  active: boolean
  depth: number
  expandable: boolean
  open: boolean
  onToggle: () => void
  onSelect: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Keep the current folder visible, e.g. after jumping to it from a search result.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  return (
    <div
      ref={ref}
      className={cn(
        'flex cursor-default items-center gap-1.5 rounded-lg py-1.5 pr-2 select-none',
        active ? 'bg-selected font-semibold text-selected-foreground' : 'text-foreground/85 hover:bg-accent',
      )}
      style={{ paddingLeft: depth * 22 }}
      onClick={onSelect}
      onDoubleClick={() => expandable && onToggle()}
    >
      <button
        type="button"
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground',
          !expandable && 'invisible',
        )}
        aria-label={open ? 'Collapse' : 'Expand'}
        tabIndex={-1}
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
      >
        <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
      </button>
      {children}
    </div>
  )
}
