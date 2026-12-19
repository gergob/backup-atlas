import { useState } from 'react'
import { Bookmark, ClipboardList, Layers, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { BackupCopiesIcon, CatalogBackupIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { BackupInfo, PlanSummary, SavedSearch } from '@/lib/api'
import { formatBytes, plural } from '@/lib/format'
import { percentOf } from '@/lib/plans'
import type { LoadedStatus } from '@/lib/planStatus'
import { cn } from '@/lib/utils'

const Heading = ({ children }: { children: React.ReactNode }) => (
  <div className="px-2 pb-2 text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">{children}</div>
)

const itemClass = (active: boolean) =>
  cn(
    'flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[15px]',
    active ? 'bg-selected font-semibold text-selected-foreground' : 'hover:bg-accent',
  )

// Backup planning: the status, the sets, one item per plan, and New plan. Shown once there's a folder source.
export function BackupSection({
  plans,
  statuses,
  active,
  planId,
  onOpen,
}: {
  plans: PlanSummary[]
  statuses: Map<number, LoadedStatus> // by plan id
  active: 'status' | 'sets' | 'plan' | 'new-plan' | null
  planId: number | null // the plan on screen
  onOpen: (view: 'status' | 'sets' | 'plan' | 'new-plan', planId: number | null) => void
}) {
  const shown = plans.find((p) => p.id === planId) ?? plans[0]
  const item = (key: string, on: boolean, Icon: typeof Layers, label: string, side: React.ReactNode, open: () => void) => (
    <button key={key} type="button" className={itemClass(on)} onClick={open} aria-current={on ? 'page' : undefined}>
      <Icon className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate" title={label}>
        {label}
      </span>
      {side && <span className={cn('shrink-0 text-xs tabular-nums', on ? 'font-semibold' : 'text-muted-foreground')}>{side}</span>}
    </button>
  )
  const status = shown && statuses.get(shown.id)?.data
  const toGo = (p: PlanSummary) => {
    const n = statuses.get(p.id)?.data?.to_go
    return n ? `${n.toLocaleString()} to go` : null
  }
  return (
    <section className="border-t border-divider px-3 pt-4 pb-3">
      <Heading>Backup</Heading>
      {shown &&
        item('status', active === 'status', ShieldCheck, 'Backup status', status && `${percentOf(status.offsite.bytes, status.bytes)} offsite`, () =>
          onOpen('status', shown.id),
        )}
      {shown &&
        item(
          'sets',
          active === 'sets',
          Layers,
          'Backup sets',
          shown.waiting_count ? (
            <span className="font-semibold text-amber-700 dark:text-amber-400">{shown.waiting_count.toLocaleString()} new</span>
          ) : (
            plural(shown.set_count, 'set')
          ),
          () => onOpen('sets', shown.id),
        )}
      {plans.map((p) =>
        item(`plan-${p.id}`, active === 'plan' && shown?.id === p.id, ClipboardList, `Plan: ${p.name}`, toGo(p), () => onOpen('plan', p.id)),
      )}
      {item('new', active === 'new-plan', Plus, 'New plan', null, () => onOpen('new-plan', null))}
    </section>
  )
}

export function ToolsSection({ copies, active, onOpen }: { copies: number | null; active: boolean; onOpen: () => void }) {
  return (
    <section className="border-t border-divider px-3 pt-4 pb-3">
      <Heading>Tools</Heading>
      <button type="button" className={itemClass(active)} onClick={onOpen} aria-current={active ? 'page' : undefined}>
        <BackupCopiesIcon className="size-4 shrink-0" />
        <span className="flex-1">Backup copies</span>
        {copies !== null && (
          <span className={cn('text-xs tabular-nums', active ? 'font-semibold' : 'text-muted-foreground')}>
            {copies.toLocaleString()} on 2+ discs
          </span>
        )}
      </button>
    </section>
  )
}

export function SavedSearches({
  saved,
  activeId,
  onRun,
  onRename,
  onDelete,
}: {
  saved: SavedSearch[]
  activeId: number | null
  onRun: (s: SavedSearch) => void
  onRename: (s: SavedSearch, name: string) => Promise<void>
  onDelete: (s: SavedSearch) => Promise<void>
}) {
  const [menu, setMenu] = useState<number | null>(null)
  const [renaming, setRenaming] = useState<number | null>(null)
  if (!saved.length) return null
  return (
    <section className="border-t border-divider px-3 pt-4 pb-3">
      <Heading>Saved searches</Heading>
      <ul className="flex flex-col gap-0.5">
        {saved.map((s) => (
          <li
            key={s.id}
            className="group relative"
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu(s.id)
            }}
          >
            {renaming === s.id ? (
              <RenameField
                initial={s.name}
                onDone={async (name) => {
                  setRenaming(null)
                  if (name && name !== s.name) await onRename(s, name)
                }}
              />
            ) : (
              <button type="button" className={cn(itemClass(activeId === s.id), 'pr-9')} onClick={() => onRun(s)}>
                <Bookmark className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate" title={s.name}>{s.name}</span>
                <span className={cn('text-xs tabular-nums group-hover:invisible', activeId === s.id ? 'font-semibold' : 'text-muted-foreground')}>
                  {s.count.toLocaleString()}
                </span>
              </button>
            )}
            {renaming !== s.id && (
              <DropdownMenu open={menu === s.id} onOpenChange={(o) => setMenu(o ? s.id : null)}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`More for ${s.name}`}
                    className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-card hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100"
                  >
                    <MoreHorizontal className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setRenaming(s.id)}>
                    <Pencil /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => onDelete(s)}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </li>
        ))}
      </ul>
      <p className="px-2 pt-2 text-xs text-muted-foreground">Right-click or ⋯ to rename or delete</p>
    </section>
  )
}

function RenameField({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(initial)
  return (
    <input
      className="h-9 w-full rounded-[10px] border border-primary bg-card px-2.5 text-[15px] ring-3 ring-primary/15 outline-none"
      value={name}
      autoComplete="off"
      data-1p-ignore
      data-lpignore="true"
      data-protonpass-ignore="true"
      data-bwignore
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => onDone(name.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') onDone(initial)
      }}
      aria-label="Saved search name"
    />
  )
}

// "Backed up 23 days ago"; amber when it's been over 30 days or a disc was added since.
function backupStatus(info: BackupInfo | null): { text: string; stale: boolean } {
  if (!info) return { text: '', stale: false }
  if (!info.last_backup) return { text: 'Never backed up', stale: info.discs > 0 }
  const at = new Date(info.last_backup.replace(' ', 'T') + 'Z')
  const days = Math.floor((Date.now() - at.getTime()) / 86_400_000)
  const ago = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
  return { text: `Backed up ${ago}`, stale: days > 30 || info.disc_added_since }
}

export function CatalogCard({ info, onBackup }: { info: BackupInfo | null; onBackup: () => void }) {
  const status = backupStatus(info)
  return (
    <>
      <div className="m-3 flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 max-sm:m-0 max-sm:rounded-[14px]">
        <CatalogBackupIcon className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-sm font-semibold">Catalog{info ? ` · ${formatBytes(info.size)}` : ''}</div>
          <div
            className={cn('truncate text-xs', status.stale ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}
            title={info?.disc_added_since ? 'A disc was added after the last backup' : undefined}
          >
            {status.text}
          </div>
        </div>
        <Button variant="outline" size="sm" className="h-8 rounded-lg max-sm:h-11 max-sm:rounded-[10px] max-sm:px-3.5" onClick={onBackup}>
          Back up
        </Button>
      </div>
      {info && <p className="pb-3 text-center text-xs text-muted-foreground max-sm:pb-0">Backup Atlas {info.version}</p>}
    </>
  )
}
