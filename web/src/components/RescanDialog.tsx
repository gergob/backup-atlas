import { useEffect, useRef, useState } from 'react'
import { ChevronRight, FolderOpen, Loader2, TriangleAlert } from 'lucide-react'
import {
  DetailsProgress,
  Option,
  PreviewsProgress,
  SavingPreviews,
  ScanningProgress,
  SendingScan,
  type PreviewState,
} from '@/components/ScanParts'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api, type Disc } from '@/lib/api'
import { isFolderSource } from '@/lib/discs'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { makePreviews, previewJobs, revokeRecent, uploadPreviews, type PreviewJob } from '@/lib/previews'
import {
  compareScan,
  looksLikeAnotherFolder,
  lostZipContents,
  rescanPreviews,
  reuseDetails,
  type FileChanges,
  type ScanChanges,
} from '@/lib/rescan'
import {
  canPickDirectory,
  isAbortError,
  pickDirectory,
  readDetails,
  scanDirectory,
  scanFileList,
  type ScanResult,
} from '@/lib/scan'
import { sendScan } from '@/lib/sendScan'
import type { Thumb } from '@/lib/thumbs'

type Review = {
  scan: ScanResult
  changes: ScanChanges
  wrongFolder: boolean
  lost: { zips: number; files: number } // ZIP contents that saving would drop
  jobs: PreviewJob[]
}

type Stage =
  | { kind: 'pick' }
  | { kind: 'scanning'; count: number }
  | { kind: 'comparing' }
  | { kind: 'details'; done: number; total: number }
  | ({ kind: 'review' } & Review)
  | ({ kind: 'saving'; sent?: [number, number]; previewsSent?: [number, number] } & Review)

// Scan a source again and show what changed before saving. The source keeps its name, notes and
// the previews of unchanged files. Render with key={disc.id}; closing it stops everything.
export function RescanDialog({
  disc,
  onClose,
  onRescanned,
}: {
  disc: Disc
  onClose: () => void
  onRescanned: (disc: Disc, message: string) => void
}) {
  const [stage, setStage] = useState<Stage>({ kind: 'pick' })
  const [error, setError] = useState<string | null>(null)
  const [wantPreviews, setWantPreviews] = useState(true)
  const [previews, setPreviews] = useState<PreviewState>({ kind: 'idle' })
  const scanRun = useRef<AbortController | null>(null) // the whole scan
  const skipRef = useRef<AbortController | null>(null) // ends the details step early
  const previewRun = useRef<AbortController | null>(null)
  const made = useRef(new Map<string, Thumb>())
  const recent = useRef<string[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const what = isFolderSource(disc) ? 'folder' : 'disc'

  function setRecent(urls: string[]) {
    revokeRecent(recent.current.filter((u) => !urls.includes(u)))
    recent.current = urls
  }

  function stopPreviews() {
    previewRun.current?.abort()
    previewRun.current = null
  }

  useEffect(
    () => () => {
      scanRun.current?.abort()
      stopPreviews()
      setRecent([])
    },
    [],
  )

  function startPreviews(jobs: PreviewJob[]) {
    stopPreviews()
    if (!jobs.length) return setPreviews({ kind: 'idle' })
    const run = new AbortController()
    previewRun.current = run
    makePreviews(
      jobs,
      made.current,
      (p) => {
        if (previewRun.current !== run) return
        setRecent(p.recent)
        setPreviews({ kind: 'running', ...p })
      },
      run.signal,
    ).then(() => {
      if (previewRun.current !== run) return
      previewRun.current = null
      setPreviews({ kind: 'done', made: made.current.size, skipped: run.signal.aborted })
    })
  }

  function togglePreviews(on: boolean) {
    setWantPreviews(on)
    if (stage.kind !== 'review') return
    if (on) startPreviews(stage.jobs)
    else {
      stopPreviews()
      setPreviews({ kind: 'idle' })
    }
  }

  // List the folder, compare it with the last scan, read the new and changed files, and show what
  // saving would change.
  async function run(list: (signal: AbortSignal) => Promise<ScanResult>) {
    scanRun.current?.abort()
    stopPreviews()
    setPreviews({ kind: 'idle' })
    made.current = new Map()
    const controller = new AbortController()
    scanRun.current = controller
    const { signal } = controller
    setError(null)
    setStage({ kind: 'scanning', count: 0 })
    try {
      const scan = await list(signal)
      signal.throwIfAborted()
      setStage({ kind: 'comparing' })
      const known = await api.lastScan(disc.id, signal)
      const changes = compareScan(scan.entries, known)
      const wrongFolder = looksLikeAnotherFolder(scan.entries, known)
      reuseDetails(scan, known)
      const skip = new AbortController()
      skipRef.current = skip
      setStage({ kind: 'details', done: 0, total: 0 })
      await readDetails(
        scan,
        (done, total) => !signal.aborted && setStage({ kind: 'details', done, total }),
        AbortSignal.any([signal, skip.signal]),
      )
      signal.throwIfAborted()
      const jobs = rescanPreviews(previewJobs(scan, { videos: true, zips: true, covers: true }), scan.entries, known)
      // A source saved without previews stays that way unless asked.
      const want = !known.length || known.some((e) => e.preview)
      setWantPreviews(want)
      setStage({ kind: 'review', scan, changes, wrongFolder, lost: lostZipContents(scan.entries, known), jobs })
      if (want) startPreviews(jobs)
    } catch (e) {
      if (signal.aborted) return
      setStage({ kind: 'pick' })
      setError(`Couldn't rescan that folder (${(e as Error).message}). Nothing was changed.`)
    }
  }

  async function pick() {
    let root: Awaited<ReturnType<typeof pickDirectory>>
    try {
      root = await pickDirectory()
    } catch (e) {
      if (!isAbortError(e)) {
        setError(`The browser wouldn't open that folder (${(e as Error).message}). Try the basic picker.`)
      }
      return
    }
    run((signal) =>
      scanDirectory(root, (count) => !signal.aborted && setStage({ kind: 'scanning', count }), signal),
    )
  }

  async function save() {
    if (stage.kind !== 'review') return
    const { changes, jobs } = stage
    setError(null)
    setStage({ ...stage, kind: 'saving' })
    let saved: Disc
    try {
      saved = await sendScan({ disc_id: disc.id }, stage.scan.entries, (done, total) =>
        setStage({ ...stage, kind: 'saving', sent: [done, total] }),
      )
    } catch (e) {
      setStage({ ...stage, kind: 'review' })
      setError(`Couldn't save the rescan: ${(e as Error).message}`)
      return
    }
    let message = `Rescanned ${disc.name}: ${describe(changes)}.`
    if (wantPreviews && jobs.length && made.current.size) {
      try {
        await uploadPreviews(disc.id, [...made.current], (done, total) =>
          setStage({ ...stage, kind: 'saving', previewsSent: [done, total] }),
        )
      } catch (e) {
        message = `${disc.name} was rescanned, but its new previews weren't saved (${(e as Error).message}). Use Add previews in Edit ${what}.`
      }
    }
    onRescanned(saved, message)
    onClose()
  }

  const review = stage.kind === 'review' || stage.kind === 'saving' ? stage : null
  const saving = stage.kind === 'saving'
  const wrongFolder = !!review?.wrongFolder

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="pr-6 break-words">Rescan {disc.name}</DialogTitle>
          <DialogDescription>
            {review
              ? `Compared "${review.scan.rootName}" with the scan from ${formatDay(scannedAt(disc))}. Nothing changes until you save.`
              : `${what === 'folder' ? 'Pick the same folder' : 'Insert the disc and pick it'} again to see what was added, changed or removed since ${formatDay(scannedAt(disc))}. The name, notes and previews stay.`}
          </DialogDescription>
        </DialogHeader>

        {/* The basic picker works in every browser but can't see empty folders. */}
        <input
          ref={(el) => {
            inputRef.current = el
            el?.setAttribute('webkitdirectory', '')
          }}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const { files } = e.target
            if (!files?.length) return
            const scan = scanFileList(files)
            e.target.value = ''
            run(async () => scan)
          }}
        />

        {(stage.kind === 'pick' || stage.kind === 'review') && (
          <div className="flex flex-wrap items-center gap-2">
            {canPickDirectory && (
              <Button variant={review ? 'outline' : 'default'} onClick={pick}>
                <FolderOpen /> {review ? 'Choose another' : 'Choose folder'}
              </Button>
            )}
            <Button
              variant={canPickDirectory ? 'ghost' : review ? 'outline' : 'default'}
              onClick={() => inputRef.current?.click()}
            >
              {canPickDirectory ? 'Use basic picker' : <><FolderOpen /> Choose folder</>}
            </Button>
          </div>
        )}

        {stage.kind === 'scanning' && (
          <ScanningProgress
            count={stage.count}
            onCancel={() => {
              scanRun.current?.abort()
              setStage({ kind: 'pick' })
            }}
          />
        )}
        {stage.kind === 'comparing' && (
          <p className="flex items-center gap-3 rounded-md border p-3 text-sm">
            <Loader2 className="size-4 animate-spin" /> Comparing with the last scan…
          </p>
        )}
        {stage.kind === 'details' && (
          <DetailsProgress done={stage.done} total={stage.total} onSkip={() => skipRef.current?.abort()} />
        )}

        {review && (
          <>
            {wrongFolder && (
              <Warning>
                Almost nothing here matches the last scan. Check that "{review.scan.rootName}" is the same folder as before,
                not one above or inside it. Saving replaces everything in {disc.name}.
              </Warning>
            )}
            <div className="grid gap-px overflow-hidden rounded-[10px] border bg-border">
              <Changes label="Added" sign="+" files={review.changes.added} />
              <Changes label="Changed" sign="" files={review.changes.changed} />
              <Changes label="Removed" sign="−" files={review.changes.removed} />
              <div className="flex justify-between bg-card px-3 py-2 text-sm text-muted-foreground">
                <span>Unchanged</span>
                <span className="tabular-nums">{plural(review.changes.unchanged, 'file')}</span>
              </div>
            </div>
            {review.lost.zips > 0 && (
              <Warning>
                {plural(review.lost.zips, 'changed ZIP archive')} {review.lost.zips === 1 ? "wasn't" : "weren't"} read, so{' '}
                {plural(review.lost.files, 'file')} listed inside will leave the catalog. To keep ZIP contents, choose the
                folder again and let the details finish.
              </Warning>
            )}
            {review.jobs.length > 0 && (
              <Option
                checked={wantPreviews}
                onChange={togglePreviews}
                title="Save previews for new and changed files"
                text={`${plural(review.jobs.length, 'photo, video or album', 'photos, videos or albums')}. Unchanged files keep the previews they have.`}
                disabled={saving}
              />
            )}
            {wantPreviews && <PreviewsProgress previews={previews} />}
            {stage.kind === 'saving' && stage.sent && !stage.previewsSent && <SendingScan sent={stage.sent} />}
            {stage.kind === 'saving' && stage.previewsSent && <SavingPreviews sent={stage.previewsSent} />}
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}

        <DialogFooter>
          {previews.kind === 'running' && (
            <Button variant="outline" onClick={() => previewRun.current?.abort()} className="sm:mr-auto">
              Skip previews
            </Button>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant={wrongFolder ? 'destructive' : 'default'}
            onClick={save}
            disabled={stage.kind !== 'review' || previews.kind === 'running'}
          >
            {saving && <Loader2 className="animate-spin" />} {wrongFolder ? 'Replace anyway' : 'Save rescan'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex gap-2.5 rounded-[10px] border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <span>{children}</span>
    </p>
  )
}

const SHOWN = 200

// One kind of change: a count and size, opening to the list of files.
function Changes({ label, sign, files }: { label: string; sign: string; files: FileChanges }) {
  const count = files.paths.length
  const line = (
    <>
      <span className="font-medium">{label}</span>
      {count > 0 && <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" />}
      <span className="ml-auto tabular-nums">
        {plural(count, 'file')}
        {count > 0 && <span className="text-muted-foreground"> · {sign}{formatBytes(files.bytes)}</span>}
      </span>
    </>
  )
  if (!count) return <div className="flex bg-card px-3 py-2 text-sm text-muted-foreground">{line}</div>
  return (
    <details className="group min-w-0 bg-card text-sm">
      <summary className="flex cursor-pointer items-center gap-1.5 px-3 py-2 hover:bg-accent/50">{line}</summary>
      <ul className="max-h-40 overflow-auto border-t px-3 py-2 font-mono text-xs text-muted-foreground">
        {files.paths.slice(0, SHOWN).map((path) => (
          <li key={path} className="whitespace-nowrap">{path}</li>
        ))}
        {count > SHOWN && <li className="pt-1 font-sans">and {(count - SHOWN).toLocaleString()} more</li>}
      </ul>
    </details>
  )
}

function describe({ added, changed, removed }: ScanChanges) {
  const parts = [
    [added, 'added'],
    [changed, 'changed'],
    [removed, 'removed'],
  ] as const
  const text = parts.filter(([c]) => c.paths.length).map(([c, word]) => `${c.paths.length.toLocaleString()} ${word}`)
  return text.length ? text.join(', ') : 'no files changed'
}
