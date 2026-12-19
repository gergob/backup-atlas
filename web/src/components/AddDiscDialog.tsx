import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Loader2 } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  DetailsLine,
  DetailsProgress,
  Option,
  PreviewsProgress,
  SavingPreviews,
  ScanningProgress,
  SendingScan,
  Stat,
  type PreviewState,
} from '@/components/ScanParts'
import { SourceKindPicker } from '@/components/SourceKindPicker'
import { type Disc, type DiscKind } from '@/lib/api'
import { LARGEST_DISC_BYTES } from '@/lib/discs'
import { formatBytes, plural } from '@/lib/format'
import {
  AVERAGE_PREVIEW_BYTES,
  makePreviews,
  previewCounts,
  previewJobs,
  revokeRecent,
  uploadPreviews,
} from '@/lib/previews'
import {
  canPickDirectory,
  isAbortError,
  pickDirectory,
  readDetails,
  scanDirectory,
  scanFileList,
  summarize,
  type DetailsSummary,
  type ScanResult,
} from '@/lib/scan'
import { sendScan } from '@/lib/sendScan'
import type { Thumb } from '@/lib/thumbs'

type Review = { scan: ScanResult; summary: ReturnType<typeof summarize>; details: DetailsSummary }

type Stage =
  | { kind: 'pick' }
  | { kind: 'scanning'; count: number }
  | { kind: 'details'; done: number; total: number }
  | ({ kind: 'review' } & Review)
  | ({ kind: 'saving'; sent?: [number, number]; previewsSent?: [number, number] } & Review)

type PreviewOpts = { enabled: boolean; videos: boolean; zips: boolean; covers: boolean }
export function AddDiscDialog({
  open,
  initialKind = 'disc',
  onOpenChange,
  onAdded,
}: {
  open: boolean
  initialKind?: DiscKind // preselected under "This is a"
  onOpenChange: (open: boolean) => void
  onAdded: (disc: Disc, message?: string) => void
}) {
  const [stage, setStage] = useState<Stage>({ kind: 'pick' })
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [chosenKind, setSourceKind] = useState<DiscKind | null>(null)
  const sourceKind = chosenKind ?? initialKind
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null) // cancels the whole scan
  const skipRef = useRef<AbortController | null>(null) // ends the details step early
  const inputRef = useRef<HTMLInputElement>(null)
  const [opts, setOpts] = useState<PreviewOpts>({ enabled: true, videos: true, zips: true, covers: true })
  const [previews, setPreviews] = useState<PreviewState>({ kind: 'idle' })
  const madeRef = useRef(new Map<string, Thumb>()) // previews made so far, by path
  const previewRun = useRef<AbortController | null>(null)
  const recentRef = useRef<string[]>([])

  function setRecent(urls: string[]) {
    revokeRecent(recentRef.current.filter((u) => !urls.includes(u)))
    recentRef.current = urls
  }

  function stopPreviews() {
    previewRun.current?.abort()
    previewRun.current = null
  }

  // Makes the previews still missing for the chosen options; earlier ones are kept.
  function startPreviews(scan: ScanResult, o: PreviewOpts) {
    stopPreviews()
    if (!o.enabled) {
      setPreviews({ kind: 'idle' })
      return
    }
    const jobs = previewJobs(scan, o)
    if (!jobs.length) {
      setPreviews({ kind: 'idle' })
      return
    }
    const run = new AbortController()
    previewRun.current = run
    makePreviews(
      jobs,
      madeRef.current,
      (p) => {
        if (previewRun.current !== run) return
        setRecent(p.recent)
        setPreviews({ kind: 'running', ...p })
      },
      run.signal,
    ).then(() => {
      if (previewRun.current !== run) return
      previewRun.current = null
      setPreviews({ kind: 'done', made: madeRef.current.size, skipped: run.signal.aborted })
    })
  }

  useEffect(() => () => {
    stopPreviews()
    setRecent([])
  }, [])

  function reset() {
    abortRef.current?.abort()
    abortRef.current = null
    skipRef.current = null
    stopPreviews()
    madeRef.current = new Map()
    setRecent([])
    setPreviews({ kind: 'idle' })
    setStage({ kind: 'pick' })
    setName('')
    setNotes('')
    setSourceKind(null)
    setError(null)
  }

  function handleOpenChange(next: boolean) {
    if (!next) reset()
    onOpenChange(next)
  }

  // After listing: read ZIP contents and file details (skippable), then show the summary.
  async function showResult(scan: ScanResult, cancel: AbortController) {
    setName((current) => current || scan.rootName)
    const skip = new AbortController()
    skipRef.current = skip
    setStage({ kind: 'details', done: 0, total: 0 })
    let details: DetailsSummary
    try {
      details = await readDetails(
        scan,
        (done, total) => !cancel.signal.aborted && setStage({ kind: 'details', done, total }),
        AbortSignal.any([cancel.signal, skip.signal]),
      )
    } catch (e) {
      // The file list is fine; save the disc without the details rather than lose the scan.
      details = { archives: 0, archiveFiles: 0, unreadableArchives: 0, withDetails: 0 }
      setError(`Couldn't read file details (${(e as Error).message}). You can still save the disc without them.`)
    } finally {
      if (skipRef.current === skip) skipRef.current = null
    }
    if (cancel.signal.aborted) return
    madeRef.current = new Map()
    const summary = summarize(scan.entries)
    // Nothing that large fits on a Blu-ray.
    if (summary.bytes > LARGEST_DISC_BYTES) setSourceKind('folder')
    setStage({ kind: 'review', scan, summary, details })
    startPreviews(scan, opts)
  }

  function changeOpts(next: PreviewOpts) {
    setOpts(next)
    if (stage.kind === 'review') startPreviews(stage.scan, next)
  }

  async function pickWithBrowser() {
    setError(null)
    let root
    try {
      root = await pickDirectory()
    } catch (e) {
      if (!isAbortError(e)) {
        setError(`The browser wouldn't open that folder (${(e as Error).message}). Try the basic picker.`)
      }
      return
    }
    const controller = new AbortController()
    abortRef.current = controller
    setStage({ kind: 'scanning', count: 0 })
    try {
      const scan = await scanDirectory(
        root,
        (count) => !controller.signal.aborted && setStage({ kind: 'scanning', count }),
        controller.signal,
      )
      if (!controller.signal.aborted) await showResult(scan, controller)
    } catch (e) {
      if (controller.signal.aborted) return
      setStage({ kind: 'pick' })
      setError(`Couldn't read that folder (${(e as Error).message}). Try the basic picker.`)
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  async function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files?.length) return
    setError(null)
    const scan = scanFileList(files)
    e.target.value = ''
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await showResult(scan, controller)
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }

  async function save() {
    if (stage.kind !== 'review') return
    setError(null)
    setStage({ ...stage, kind: 'saving' })
    let disc: Disc
    try {
      disc = await sendScan({ name: name.trim(), notes, kind: sourceKind }, stage.scan.entries, (done, total) =>
        setStage({ ...stage, kind: 'saving', sent: [done, total] }),
      )
    } catch (e) {
      setStage({ ...stage, kind: 'review' })
      setError(`Couldn't save the disc: ${(e as Error).message}`)
      return
    }
    // Previews for the options still ticked; the disc is saved even if these fail.
    let message: string | undefined
    if (opts.enabled && madeRef.current.size) {
      const allowed = new Set(previewJobs(stage.scan, opts).map((j) => j.path))
      const thumbs = [...madeRef.current].filter(([path]) => allowed.has(path))
      try {
        await uploadPreviews(disc.id, thumbs, (done, total) => setStage({ ...stage, kind: 'saving', previewsSent: [done, total] }))
      } catch (e) {
        message = `${disc.name} was saved, but its previews weren't (${(e as Error).message}). Use Add previews in Edit disc.`
      }
    }
    onAdded(disc, message)
    handleOpenChange(false)
  }

  const busy = stage.kind === 'scanning' || stage.kind === 'details' || stage.kind === 'saving'
  const counts = stage.kind === 'review' || stage.kind === 'saving' ? previewCounts(stage.scan, opts) : null

  return (
    <Dialog open={open} onOpenChange={(next) => (next || stage.kind !== 'saving') && handleOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{sourceKind === 'folder' ? 'Add folder' : 'Add disc'}</DialogTitle>
          <DialogDescription>
            {stage.kind === 'review' || stage.kind === 'saving'
              ? `Scanned ${plural(stage.summary.files, 'file')} in "${stage.scan.rootName}". Only details and small previews go to the catalog.`
              : "Pick the disc's drive or folder. Only names, sizes, dates, details and small photo previews are saved, never the files."}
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
          onChange={handleFileInput}
        />

        {(stage.kind === 'pick' || stage.kind === 'review') && (
          <div className="flex flex-wrap items-center gap-2">
            {canPickDirectory && (
              <Button variant={stage.kind === 'pick' ? 'default' : 'outline'} onClick={pickWithBrowser}>
                <FolderOpen /> {stage.kind === 'pick' ? 'Choose folder' : 'Choose another'}
              </Button>
            )}
            <Button
              variant={canPickDirectory ? 'ghost' : stage.kind === 'pick' ? 'default' : 'outline'}
              onClick={() => inputRef.current?.click()}
            >
              {canPickDirectory ? 'Use basic picker' : <><FolderOpen /> Choose folder</>}
            </Button>
          </div>
        )}
        {stage.kind === 'pick' && (
          <p className="text-xs text-muted-foreground">
            {canPickDirectory
              ? "If the browser won't open the drive itself, use the basic picker (it skips empty folders). "
              : ''}
            The browser may ask to "upload" files: nothing is uploaded except the file list.
          </p>
        )}

        {stage.kind === 'scanning' && (
          <ScanningProgress
            count={stage.count}
            onCancel={() => {
              abortRef.current?.abort()
              setStage({ kind: 'pick' })
            }}
          />
        )}

        {stage.kind === 'details' && (
          <DetailsProgress done={stage.done} total={stage.total} onSkip={() => skipRef.current?.abort()} />
        )}

        {(stage.kind === 'review' || stage.kind === 'saving') && (
          <>
            <div className="grid grid-cols-3 gap-2 rounded-[10px] border p-3 text-center">
              <Stat label="Files" value={stage.summary.files.toLocaleString()} />
              <Stat label="Folders" value={stage.summary.dirs.toLocaleString()} />
              <Stat label="Total size" value={formatBytes(stage.summary.bytes)} />
            </div>
            <DetailsLine details={stage.details} />
            <SourceKindPicker
              value={sourceKind}
              onChange={setSourceKind}
              disabled={stage.kind === 'saving'}
              note={stage.summary.bytes > LARGEST_DISC_BYTES ? 'Larger than any Blu-ray (128 GB), so probably a folder.' : undefined}
            />
            <div className="grid gap-2">
              <Label htmlFor="disc-name">Name</Label>
              <Input
                autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
                id="disc-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="The label written on the disc"
                autoFocus
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="disc-notes">Notes</Label>
              <Textarea
                id="disc-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional"
                rows={2}
              />
            </div>
            {counts && counts.photos + counts.videos + counts.albums > 0 && (
              <div className="grid gap-3 rounded-xl border p-4">
                <Option
                  checked={opts.enabled}
                  onChange={(v) => changeOpts({ ...opts, enabled: v })}
                  title={counts.photos + counts.videos ? 'Save photo previews' : 'Save album covers'}
                  text={
                    counts.photos + counts.videos
                      ? 'Small 320 px pictures, so you can see photos without the disc. Uses the preview stored inside the photo when there is one, otherwise reads the whole photo.'
                      : 'Small 320 px pictures of each album, from the music files.'
                  }
                  disabled={stage.kind === 'saving'}
                />
                {counts.videos > 0 && (
                  <Option
                    checked={opts.enabled && opts.videos}
                    onChange={(v) => changeOpts({ ...opts, videos: v })}
                    title="Include a frame from each video"
                    text="Taken one second in."
                    disabled={!opts.enabled || stage.kind === 'saving'}
                  />
                )}
                {counts.zipPhotos > 0 && (
                  <Option
                    checked={opts.enabled && opts.zips}
                    onChange={(v) => changeOpts({ ...opts, zips: v })}
                    title="Also photos inside ZIP archives"
                    text="Slower: each photo is unpacked in the browser."
                    disabled={!opts.enabled || stage.kind === 'saving'}
                  />
                )}
                {counts.albums > 0 && (
                  <Option
                    checked={opts.enabled && opts.covers}
                    onChange={(v) => changeOpts({ ...opts, covers: v })}
                    title="Album covers from music files"
                    text="The picture inside the first track of each album, or cover.jpg next to it."
                    disabled={!opts.enabled || stage.kind === 'saving'}
                  />
                )}
                {opts.enabled && (
                  <div className="flex justify-between rounded-lg bg-background px-3 py-2 text-[13px]">
                    <span>
                      {[
                        counts.photos ? plural(counts.photos, 'photo') : '',
                        opts.videos && counts.videos ? plural(counts.videos, 'video') : '',
                        opts.covers && counts.albums ? plural(counts.albums, 'album cover') : '',
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                    <span className="text-muted-foreground">about {formatBytes(counts.total * AVERAGE_PREVIEW_BYTES)} in the catalog</span>
                  </div>
                )}
              </div>
            )}
            {opts.enabled && <PreviewsProgress previews={previews} />}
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
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={stage.kind === 'saving'}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || stage.kind !== 'review' || !name.trim() || previews.kind === 'running'}>
            {stage.kind === 'saving' && <Loader2 className="animate-spin" />} {sourceKind === 'folder' ? 'Save folder' : 'Save disc'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
