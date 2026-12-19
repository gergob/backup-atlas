import { useEffect, useState } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { FolderIcon } from '@/components/Glyphs'
import { Option } from '@/components/ScanParts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Entry, type RuleInput } from '@/lib/api'
import { ruleTitle } from '@/lib/plans'
import { cn } from '@/lib/utils'

// Adds or edits one rule: which folder, one set per folder inside it or one set, and how its sets
// may be packed.
export function RuleDialog({
  sourceId,
  rule,
  isNew,
  onSave,
  onClose,
}: {
  sourceId: number
  rule: RuleInput
  isNew: boolean
  onSave: (rule: RuleInput) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<RuleInput>({ ...rule })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (more: Partial<RuleInput>) => setDraft((d) => ({ ...d, ...more }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await onSave({ ...draft, name: draft.name.trim() })
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={save} className="grid min-w-0 gap-4">
          <DialogHeader>
            <DialogTitle>{isNew ? 'Add rule' : 'Edit rule'}</DialogTitle>
            <DialogDescription>
              A folder joins the first rule that matches it.
              {isNew && ' The new rule goes before any broader ones.'}
            </DialogDescription>
          </DialogHeader>
          <FolderPicker sourceId={sourceId} path={draft.path} onChange={(path) => set({ path })} />
          <Choice
            label="Makes"
            value={draft.mode}
            onChange={(mode) => set({ mode })}
            options={[
              ['each', 'One set per folder', 'Every folder directly inside is its own set'],
              ['one', 'One set', 'Everything in the folder together'],
            ]}
          />
          <Choice
            label="On discs"
            value={draft.split}
            onChange={(split) => set({ split })}
            options={[
              ['whole', 'Keep whole', 'Split only when a set is bigger than a disc'],
              ['may_split', 'May split to fill gaps', 'For big, loose collections'],
            ]}
          />
          <Option
            checked={draft.when_closed}
            onChange={(when_closed) => set({ when_closed })}
            title="Plan when closed"
            text="Leave a set out of the suggested discs until you mark it closed, so unfinished work isn't burned."
          />
          <div className="grid gap-2">
            <Label htmlFor="rule-name">{draft.mode === 'one' ? 'Set name' : 'Rule name'}</Label>
            <Input
              id="rule-name"
              autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder={ruleTitle({ ...draft, name: '' })}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} {isNew ? 'Add rule' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string, string][]
  onChange: (value: T) => void
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      <RadioGroup aria-label={label} value={value} onValueChange={(v) => onChange(v as T)} className="grid grid-cols-2 gap-2">
        {options.map(([key, title, text]) => (
          <label
            key={key}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5',
              value === key && 'border-primary bg-selected/50 ring-1 ring-primary/40',
            )}
          >
            <RadioGroupItem value={key} className="mt-0.5" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{title}</span>
              <span className="block text-xs text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </div>
  )
}

const foldersIn = (sourceId: number, parentId: number | null) =>
  api.listEntries(sourceId, parentId).then((list) => list.filter((e) => e.is_dir))

// Walks through the scanned folders of a source; the folder that's open is the chosen one.
function FolderPicker({ sourceId, path, onChange }: { sourceId: number; path: string; onChange: (path: string) => void }) {
  const [initial] = useState(path)
  const [stack, setStack] = useState<Entry[]>([]) // open folders, top first
  const [folders, setFolders] = useState<Entry[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  // Start in the rule's own folder.
  useEffect(() => {
    let stale = false
    async function walk() {
      const open: Entry[] = []
      let inside = await foldersIn(sourceId, null)
      for (const name of initial ? initial.split('/') : []) {
        const next = inside.find((f) => f.name === name)
        if (!next) {
          if (!stale) setProblem('This folder isn’t in the last scan. The rule applies if it comes back.')
          open.length = 0
          inside = await foldersIn(sourceId, null)
          break
        }
        open.push(next)
        inside = await foldersIn(sourceId, next.id)
      }
      if (stale) return
      setStack(open)
      setFolders(inside)
    }
    walk().catch((e: Error) => !stale && setProblem(`Couldn't list the folders: ${e.message}`))
    return () => {
      stale = true
    }
  }, [sourceId, initial])

  async function open(next: Entry[]) {
    setFolders(null)
    setProblem(null)
    setStack(next)
    onChange(next.at(-1)?.path ?? '')
    try {
      setFolders(await foldersIn(sourceId, next.at(-1)?.id ?? null))
    } catch (e) {
      setProblem(`Couldn't list the folders: ${(e as Error).message}`)
    }
  }

  return (
    <div className="grid min-w-0 gap-2">
      <Label>Folder</Label>
      <div className="min-w-0 rounded-[10px] border">
        <nav aria-label="Chosen folder" className="flex flex-wrap items-center gap-1 border-b px-3 py-2 font-mono text-[13px]">
          <button type="button" className="rounded px-1 hover:bg-accent" onClick={() => open([])} disabled={!folders && !problem} aria-label="Root of the source">
            /
          </button>
          {stack.map((f, i) => (
            <span key={f.id} className="flex min-w-0 items-center gap-1">
              <button type="button" className="truncate rounded px-1 hover:bg-accent" disabled={!folders && !problem} onClick={() => open(stack.slice(0, i + 1))}>
                {f.name}
              </button>
              {i < stack.length - 1 && <span className="text-muted-foreground">/</span>}
            </span>
          ))}
          {problem && path && !stack.length && <span>{path}</span>}
        </nav>
        <div className="h-36 overflow-y-auto p-1">
          {problem && <p className="px-2 py-1.5 text-[13px] text-muted-foreground">{problem}</p>}
          {!folders && !problem && <Loader2 className="m-2 size-4 animate-spin text-muted-foreground" />}
          {folders?.length === 0 && <p className="px-2 py-1.5 text-[13px] text-muted-foreground">No folders inside.</p>}
          {folders?.map((f) => (
            <button
              key={f.id}
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] hover:bg-accent"
              onClick={() => open([...stack, f])}
            >
              <FolderIcon />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <ChevronRight className="size-3.5 text-muted-foreground" />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
