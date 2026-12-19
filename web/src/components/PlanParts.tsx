import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Layers, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { BackupSet, Rule, SetsReport } from '@/lib/api'
import { formatBytes, plural } from '@/lib/format'
import { groupSets, rulePattern, ruleTitle, setPath, skipProblem } from '@/lib/plans'
import { cn } from '@/lib/utils'

// The rules and Always skip cards, shared by the Backup sets page and the New plan wizard.

export function PageHeader({ page, parent, title, text, onLibrary, children }: {
  page: string
  parent?: { label: string; onOpen: () => void } // the page above it
  title: string
  text: React.ReactNode
  onLibrary: () => void
  children?: React.ReactNode
}) {
  return (
    <>
      <nav aria-label="Path" className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
        <button type="button" className="hover:text-foreground hover:underline" onClick={onLibrary}>
          Library
        </button>
        <span aria-hidden="true">/</span>
        {parent && (
          <>
            <button type="button" className="hover:text-foreground hover:underline" onClick={parent.onOpen}>
              {parent.label}
            </button>
            <span aria-hidden="true">/</span>
          </>
        )}
        <span className="font-medium text-foreground" aria-current="page">
          {page}
        </span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[760px]">
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">{title}</h1>
          <p className="mt-1.5 text-muted-foreground">{text}</p>
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </>
  )
}

export const Card = ({ className, ...props }: React.ComponentProps<'section'>) => (
  <section className={cn('rounded-[14px] border bg-card', className)} {...props} />
)

export const Chip = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span className={cn('rounded-md bg-muted px-2 py-0.5 text-xs whitespace-nowrap', className)}>{children}</span>
)

export type SetChange = { name?: string; state?: 'active' | 'closed' | 'skipped' }

export function RulesCard({
  rules,
  report,
  busy,
  onAdd,
  onEdit,
  onDelete,
  onMove,
  onSet,
}: {
  rules: Rule[]
  report: SetsReport | null // null while the sets are being worked out
  busy: boolean
  onAdd: () => void
  onEdit: (rule: Rule) => void
  onDelete: (rule: Rule) => void
  onMove: (from: number, to: number) => void
  onSet?: (set: BackupSet, change: SetChange) => void // leave out to only list the sets
}) {
  const [open, setOpen] = useState<Set<number>>(new Set()) // rules whose sets are listed, 0 for the ones made by hand
  const toggle = (id: number) =>
    setOpen((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const { byRule, byHand } = groupSets(rules, report?.sets ?? [])

  const row = (id: number, title: string, sets: BackupSet[], body: React.ReactNode, actions?: React.ReactNode) => (
    <li key={id} className="border-t border-divider">
      <div className="flex items-start gap-3 px-4 py-3.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-selected text-selected-foreground">
          <Layers className="size-4" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{title}</span>
            {report && (
              <button
                type="button"
                className="flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs font-medium hover:bg-accent disabled:opacity-70"
                aria-expanded={open.has(id)}
                disabled={!sets.length}
                onClick={() => toggle(id)}
              >
                {plural(sets.length, 'set')}
                {sets.length > 0 && <ChevronDown className={cn('size-3 transition-transform', open.has(id) && 'rotate-180')} />}
              </button>
            )}
          </div>
          {body}
        </div>
        {actions}
      </div>
      {open.has(id) && <SetList sets={sets} busy={busy} onSet={onSet} />}
    </li>
  )

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-4 py-3">
        <h2 className="font-semibold">Rules</h2>
        <span className="flex-1 text-[13px] text-muted-foreground">applied in order, a folder joins the first rule that matches</span>
        <Button variant="outline" size="sm" disabled={busy} onClick={onAdd}>
          <Plus /> Add rule
        </Button>
      </div>
      <ul>
        {rules.map((rule, i) =>
          row(
            rule.id,
            ruleTitle(rule),
            byRule.get(rule.id) ?? [],
            <>
              <div className="mt-0.5 text-[13px] text-muted-foreground">
                <span className="font-mono text-foreground">{rulePattern(rule)}</span> ·{' '}
                {rule.mode === 'each' ? 'each folder directly inside is its own set' : 'one set'}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Chip>{rule.split === 'whole' ? 'Keep whole' : 'May split to fill gaps'}</Chip>
                {rule.when_closed && <Chip>Plan when closed</Chip>}
              </div>
            </>,
            <div className="flex gap-1">
              <Button variant="outline" size="sm" disabled={busy} onClick={() => onEdit(rule)}>
                Edit
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={`More for ${ruleTitle(rule)}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={i === 0} onSelect={() => onMove(i, i - 1)}>
                    <ArrowUp /> Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={i === rules.length - 1} onSelect={() => onMove(i, i + 1)}>
                    <ArrowDown /> Move down
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => onDelete(rule)}>
                    <Trash2 /> Delete rule
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>,
          ),
        )}
        {byHand.length > 0 &&
          row(
            0,
            'Added by hand',
            byHand,
            <div className="mt-0.5 text-[13px] text-muted-foreground">folders no rule covers that you made a set</div>,
          )}
      </ul>
      {!rules.length && (
        <p className="border-t border-divider px-4 py-5 text-[13px] text-muted-foreground">
          No rules yet. Add one to turn folders into sets.
        </p>
      )}
    </Card>
  )
}

const PAGE = 100

function SetList({ sets, busy, onSet }: { sets: BackupSet[]; busy: boolean; onSet?: (set: BackupSet, change: SetChange) => void }) {
  const [limit, setLimit] = useState(PAGE)
  const [renaming, setRenaming] = useState<string | null>(null)
  const renameNext = useRef<string | null>(null) // chosen in the menu, which holds the focus until it's closed
  return (
    <ul className="max-h-[420px] overflow-y-auto border-t border-row-line bg-background/60 text-[13px]">
      {sets.slice(0, limit).map((s) => (
        <li key={s.path} className="flex min-h-10 items-center gap-3 border-b border-row-line py-1 pr-4 pl-[60px] last:border-b-0">
          <div className="min-w-0 flex-1">
            {renaming === s.path ? (
              <Input
                className="h-7 text-[13px]"
                autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
                aria-label="Set name"
                defaultValue={s.name}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') {
                    e.currentTarget.value = s.name
                    e.currentTarget.blur()
                  }
                }}
                onBlur={(e) => {
                  setRenaming(null)
                  const name = e.currentTarget.value.trim()
                  if (name !== s.name) onSet?.(s, { name }) // an empty name brings the folder's name back
                }}
              />
            ) : (
              <div className="truncate font-medium">{s.name}</div>
            )}
            <div className="truncate font-mono text-xs text-muted-foreground" title={setPath(s)}>
              {setPath(s)}
              {s.loose && ' · only the files directly in it'}
            </div>
          </div>
          {s.state === 'closed' ? <Chip>Closed</Chip> : !s.planned && <Chip>In progress</Chip>}
          <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            {plural(s.files, 'file')} · {formatBytes(s.bytes)}
          </span>
          {onSet && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-xs" disabled={busy} aria-label={`More for ${s.name}`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                onCloseAutoFocus={(e) => {
                  if (renameNext.current === null) return
                  e.preventDefault()
                  setRenaming(renameNext.current)
                  renameNext.current = null
                }}
              >
                <DropdownMenuItem onSelect={() => (renameNext.current = s.path)}>
                  <Pencil /> Rename
                </DropdownMenuItem>
                {(s.state === 'closed' || !s.planned) && (
                  <DropdownMenuItem onSelect={() => onSet(s, { state: s.state === 'closed' ? 'active' : 'closed' })}>
                    <Layers /> {s.state === 'closed' ? 'Reopen' : 'Mark as closed'}
                  </DropdownMenuItem>
                )}
                {(s.path || s.loose) && (
                  <DropdownMenuItem onSelect={() => onSet(s, { state: 'skipped' })}>
                    <X /> {s.loose ? 'Skip these files' : 'Skip folder'}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </li>
      ))}
      {sets.length > limit && (
        <li className="p-2 text-center">
          <Button variant="ghost" size="sm" onClick={() => setLimit(limit + PAGE)}>
            Show more ({(sets.length - limit).toLocaleString()} left)
          </Button>
        </li>
      )}
    </ul>
  )
}

export function SkipCard({
  skip,
  loose = [],
  busy,
  onAdd,
  onRemove,
  onRestore,
}: {
  skip: string[]
  loose?: SetsReport['skipped'] // files skipped on their own, next to sets
  busy: boolean
  onAdd: (pattern: string) => void
  onRemove: (pattern: string) => void
  onRestore?: (path: string) => void
}) {
  const [text, setText] = useState('')
  const problem = skipProblem(text)
  const chip = (key: string, label: string, remove: () => void) => (
    <li key={key} className="flex max-w-full items-center gap-1 rounded-md bg-muted py-0.5 pr-1 pl-2 font-mono text-xs">
      <span className="truncate">{label}</span>
      <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground" aria-label={`Stop skipping ${label}`} disabled={busy} onClick={remove}>
        <X className="size-3" />
      </button>
    </li>
  )
  return (
    <Card className="px-4 py-3.5">
      <h2 className="font-semibold">Always skip</h2>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Left out of every set and every count.</p>
      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {skip.map((s) => chip(s, s, () => onRemove(s)))}
        {loose.map((s) => chip(`loose ${s.path}`, `files in ${setPath(s)}`, () => onRestore?.(s.path)))}
      </ul>
      <form
        className="mt-2.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim() || problem) return
          onAdd(text)
          setText('')
        }}
      >
        <Input
          className="h-8 max-w-60 font-mono text-[13px]"
          autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
          aria-label="Name or path to skip"
          placeholder="*.bak or /Scratch"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy || !text.trim() || !!problem}>
          Skip
        </Button>
      </form>
      {problem && <p className="mt-1.5 text-[13px] text-destructive">{problem}</p>}
    </Card>
  )
}
