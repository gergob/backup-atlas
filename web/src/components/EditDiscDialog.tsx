import { useRef, useState } from 'react'
import { ImagePlus, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { SourceKindPicker } from '@/components/SourceKindPicker'
import { api, type Disc, type DiscKind } from '@/lib/api'
import { isFolderSource, sourceLabel } from '@/lib/discs'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { makePreviews, previewJobs, revokeRecent, uploadPreviews } from '@/lib/previews'
import {
  canPickDirectory,
  isAbortError,
  pickDirectory,
  readDetails,
  scanDirectory,
  scanFileList,
  type ScanResult,
} from '@/lib/scan'
import type { Thumb } from '@/lib/thumbs'
import { usePhone } from '@/lib/usePhone'

type PreviewStep =
  | { kind: 'idle' }
  | { kind: 'running'; label: string; done: number; total: number }
  | { kind: 'failed'; message: string }

// Rename a disc, edit its notes, rescan it, add photo previews, or remove it from the catalog.
// Render with key={disc.id} so the form resets for each disc.
export function EditDiscDialog({
  disc,
  plans,
  onClose,
  onSaved,
  onDeleted,
  onPreviewsAdded,
  onRescan,
}: {
  disc: Disc
  plans: string[] | null // names of the backup plans over this source, null when not known
  onClose: () => void
  onSaved: (disc: Disc) => void
  onDeleted: (id: number) => void
  onPreviewsAdded: (count: number) => void
  onRescan: () => void
}) {
  const phone = usePhone()
  const [name, setName] = useState(disc.name)
  const [notes, setNotes] = useState(disc.notes)
  const [sourceKind, setSourceKind] = useState<DiscKind>(isFolderSource(disc) ? 'folder' : 'disc')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<PreviewStep>({ kind: 'idle' })
  const abort = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const working = step.kind === 'running'
  const edited = name !== disc.name || notes !== disc.notes || sourceKind !== (isFolderSource(disc) ? 'folder' : 'disc')

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const save = () =>
    run(async () => onSaved(await api.updateDisc(disc.id, { name: name.trim(), notes, kind: sourceKind })))

  const remove = () =>
    run(async () => {
      await api.deleteDisc(disc.id)
      onDeleted(disc.id)
    })

  // "Add previews" for a disc scanned before previews existed: read the disc's folder again,
  // make previews for its photos and videos, and send them; the server matches them by path.
  async function addPreviews(get: (signal: AbortSignal) => Promise<ScanResult>) {
    const controller = new AbortController()
    abort.current = controller
    const { signal } = controller
    try {
      setStep({ kind: 'running', label: 'Reading the folder…', done: 0, total: 0 })
      const scan = await get(signal)
      setStep({ kind: 'running', label: 'Listing ZIP archives…', done: 0, total: 0 })
      await readDetails(scan, () => {}, signal, { metadata: false })
      signal.throwIfAborted()
      const made = new Map<string, Thumb>()
      const recent = await makePreviews(
        previewJobs(scan, { videos: true, zips: true, covers: true }),
        made,
        (p) => setStep({ kind: 'running', label: 'Making previews…', done: p.done, total: p.total }),
        signal,
      )
      revokeRecent(recent)
      signal.throwIfAborted()
      const saved = made.size
        ? await uploadPreviews(disc.id, [...made], (done, total) => setStep({ kind: 'running', label: 'Saving previews…', done, total }))
        : 0
      if (!saved) {
        setStep({
          kind: 'failed',
          message: made.size
            ? "None of the previews matched this disc's files. Pick the same folder or drive the disc was scanned from."
            : 'No photos or videos there could be previewed.',
        })
        return
      }
      onPreviewsAdded(saved)
      onClose()
    } catch (e) {
      setStep(isAbortError(e) || signal.aborted ? { kind: 'idle' } : { kind: 'failed', message: (e as Error).message })
    } finally {
      abort.current = null
    }
  }

  async function pickFolder() {
    let root: Awaited<ReturnType<typeof pickDirectory>>
    try {
      root = await pickDirectory()
    } catch (e) {
      if (!isAbortError(e)) setStep({ kind: 'failed', message: (e as Error).message })
      return
    }
    addPreviews((signal) => scanDirectory(root, () => {}, signal))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && !working && onClose()}>
      <DialogContent className="sm:max-w-lg" onOpenAutoFocus={(e) => phone && e.preventDefault() /* or the keyboard covers the sheet */}>
        <DialogHeader>
          <DialogTitle>{isFolderSource(disc) ? 'Edit folder' : 'Edit disc'}</DialogTitle>
          <DialogDescription className="max-sm:hidden">
            {disc.file_count.toLocaleString()} files · {formatBytes(disc.total_bytes)} · scanned{' '}
            {formatDay(scannedAt(disc))}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="edit-name">Name</Label>
          <Input autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore id="edit-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="edit-notes">Notes</Label>
          <Textarea id="edit-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
        </div>
        <p className="text-[13px] text-muted-foreground sm:hidden">
          {[plural(disc.file_count, 'file'), formatBytes(disc.total_bytes), sourceLabel(disc), `scanned ${formatDay(scannedAt(disc))}`].filter(Boolean).join(' · ')}.
          Rescanning and adding previews need a computer{isFolderSource(disc) ? '' : ' with the disc in the drive'}.
        </p>
        <div className="contents max-sm:hidden">
          <SourceKindPicker value={sourceKind} onChange={setSourceKind} disabled={busy} />
        </div>
        <div className="flex items-center gap-3 rounded-xl border p-3.5 max-sm:hidden">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Files</div>
            <div className="text-[13px] text-muted-foreground">
              {edited ? 'Save your changes first, then rescan.' : 'Scan it again to pick up new, changed and removed files.'}
            </div>
          </div>
          <Button variant="outline" size="sm" disabled={busy || working || edited} onClick={onRescan}>
            <RefreshCw /> Rescan
          </Button>
        </div>
        <div className="grid gap-2 rounded-xl border p-3.5 max-sm:hidden">
          {/* The basic picker, for browsers without the folder picker. */}
          <input
            ref={(el) => {
              fileInput.current = el
              el?.setAttribute('webkitdirectory', '')
            }}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              const files = e.target.files
              e.target.value = ''
              if (files?.length) addPreviews(async () => scanFileList(files))
            }}
          />
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Previews</div>
              <div className="text-[13px] text-muted-foreground">
                {isFolderSource(disc) ? 'Pick the folder' : 'Insert the disc and pick it'} again to add previews for its photos, videos and album covers. Nothing else changes.
              </div>
            </div>
            {working ? (
              <Button variant="outline" size="sm" onClick={() => abort.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => (canPickDirectory ? pickFolder() : fileInput.current?.click())}
              >
                <ImagePlus /> Add previews
              </Button>
            )}
          </div>
          {step.kind === 'running' && (
            <div className="grid gap-1.5 text-[13px]">
              <span>
                {step.label} {step.total ? `${step.done.toLocaleString()} of ${plural(step.total, 'file')}` : ''}
              </span>
              <Progress value={step.total ? (step.done / step.total) * 100 : 0} className="h-1.5" />
            </div>
          )}
          {step.kind === 'failed' && <p className="text-[13px] text-destructive">{step.message}</p>}
        </div>
        {confirmDelete && isFolderSource(disc) && plans?.length !== 0 && (
          <p className="text-sm text-destructive">
            {plans
              ? `This also deletes ${plans.length === 1 ? 'the backup plan' : 'the backup plans'} ${plans.join(', ')}.`
              : 'This also deletes any backup plans made for this folder. They couldn’t be loaded to list them here.'}
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="sm:justify-between">
          <Button
            variant={confirmDelete ? 'destructive' : 'ghost'}
            className={confirmDelete ? '' : 'text-destructive max-sm:border max-sm:border-destructive/40'}
            disabled={busy || working}
            onClick={() => (confirmDelete ? remove() : setConfirmDelete(true))}
          >
            <Trash2 /> {confirmDelete ? (phone ? 'Tap again to delete' : 'Click again to delete') : isFolderSource(disc) ? 'Delete folder' : 'Delete disc'}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" className="max-sm:hidden" onClick={onClose} disabled={busy || working}>
              Cancel
            </Button>
            <Button className="max-sm:flex-1" onClick={save} disabled={busy || working || !name.trim()}>
              {busy && <Loader2 className="animate-spin" />} Save
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
