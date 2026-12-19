import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Progress } from '@/components/ui/progress'
import { plural } from '@/lib/format'
import type { PreviewProgress } from '@/lib/previews'
import type { DetailsSummary } from '@/lib/scan'

// Pieces shared by the dialogs that scan a folder: Add disc and Rescan.

export type PreviewState =
  | { kind: 'idle' }
  | ({ kind: 'running' } & PreviewProgress)
  | { kind: 'done'; made: number; skipped: boolean }

export function ScanningProgress({ count, onCancel }: { count: number; onCancel: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-md border p-3 text-sm">
      <Loader2 className="size-4 animate-spin" />
      <span className="flex-1">Scanning… {count.toLocaleString()} items found</span>
      <Button size="sm" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

export function DetailsProgress({ done, total, onSkip }: { done: number; total: number; onSkip: () => void }) {
  return (
    <div className="grid gap-2 rounded-[10px] border p-3 text-sm">
      <div className="flex items-center gap-3">
        <Loader2 className="size-4 animate-spin" />
        <span className="flex-1">
          Reading details… {done.toLocaleString()} / {total.toLocaleString()}
        </span>
        <Button size="sm" variant="outline" onClick={onSkip}>
          Skip
        </Button>
      </div>
      <Progress value={total ? (done / total) * 100 : 0} className="h-1.5" />
      <p className="text-xs text-muted-foreground">
        Listing ZIP archives and reading photo, video and music details from the start of each file.
        Skipping keeps what was read so far.
      </p>
    </div>
  )
}

export function PreviewsProgress({ previews }: { previews: PreviewState }) {
  if (previews.kind === 'running') {
    return (
      <div className="grid gap-2">
        <div className="flex justify-between text-[13px]">
          <span>
            Making previews… {previews.done.toLocaleString()} of {previews.total.toLocaleString()}
          </span>
          <span className="text-muted-foreground">{previews.secondsLeft !== null ? timeLeft(previews.secondsLeft) : ''}</span>
        </div>
        <Progress value={previews.total ? (previews.done / previews.total) * 100 : 0} className="h-1.5" />
        {previews.recent.length > 0 && (
          <div className="flex gap-2">
            {previews.recent.map((url) => (
              <img key={url} src={url} alt="" className="h-10 w-14 rounded-md object-cover" />
            ))}
          </div>
        )}
      </div>
    )
  }
  if (previews.kind === 'done' && previews.made > 0) {
    return (
      <p className="-mt-1 text-xs text-muted-foreground">
        {plural(previews.made, 'preview')} ready{previews.skipped ? ' (skipped the rest)' : ''}.
      </p>
    )
  }
  return null
}

export function SendingScan({ sent: [done, total] }: { sent: [number, number] }) {
  return (
    <div className="grid gap-2">
      <p className="flex items-center gap-2 text-[13px]">
        <Loader2 className="size-4 animate-spin" />
        {done < total
          ? `Sending the file list… ${done.toLocaleString()} of ${total.toLocaleString()}`
          : 'Saving to the catalog… A big source can take a minute or more.'}
      </p>
      <Progress value={total ? (done / total) * 100 : 0} className="h-1.5" />
    </div>
  )
}

export function SavingPreviews({ sent: [done, total] }: { sent: [number, number] }) {
  return (
    <p className="flex items-center gap-2 text-[13px]">
      <Loader2 className="size-4 animate-spin" /> Saving previews… {done.toLocaleString()} of {total.toLocaleString()}
    </p>
  )
}

export function DetailsLine({ details }: { details: DetailsSummary }) {
  const parts: string[] = []
  if (details.archives) {
    parts.push(`${plural(details.archiveFiles, 'file')} inside ${plural(details.archives, 'ZIP archive')}`)
  }
  if (details.withDetails) parts.push(`details for ${plural(details.withDetails, 'file')}`)
  if (details.unreadableArchives) parts.push(`${plural(details.unreadableArchives, 'ZIP')} couldn't be read`)
  if (!parts.length) return null
  return <p className="-mt-1 text-xs text-muted-foreground">Also found: {parts.join(' · ')}</p>
}

export function Option({
  checked,
  onChange,
  title,
  text,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  title: string
  text: string
  disabled?: boolean
}) {
  return (
    <label className={'flex items-start gap-3' + (disabled ? ' opacity-60' : '')}>
      <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="text-[13px] text-muted-foreground">{text}</span>
      </span>
    </label>
  )
}

function timeLeft(seconds: number) {
  if (seconds < 60) return 'less than a minute left'
  const min = Math.round(seconds / 60)
  return min < 60 ? `about ${min} min left` : `about ${Math.floor(min / 60)} h ${min % 60} min left`
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-lg font-semibold">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
}
