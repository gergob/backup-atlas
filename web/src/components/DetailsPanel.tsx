import { useState } from 'react'
import { ArrowRight, Check, Copy, X } from 'lucide-react'
import { CoverTile, DiscGlyph, KindBadge, Thumb } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import type { Disc, Entry, SearchResult } from '@/lib/api'
import { sourceLabel } from '@/lib/discs'
import {
  cameraName,
  displayFolder,
  displayPath,
  formatBytes,
  formatDate,
  formatDuration,
  formatExposure,
  lensSummary,
  megapixels,
} from '@/lib/format'
import { copyText } from '@/lib/clipboard'
import { kindLabel } from '@/lib/kinds'
import { albumOf, audioFormat, audioQuality, byTrack, isAudio, sameAlbum, trackTitle } from '@/lib/music'
import { useCopies } from '@/lib/useCopies'
import { cn } from '@/lib/utils'

// Everything known about one selected file or folder, and where to find it.
export function DetailsPanel(props: {
  entry: Entry
  disc: Disc
  siblings?: Entry[] // the folder the entry is in, for an audio file's album
  onClose: () => void
  onOpenCopy: (copy: SearchResult) => void
  onSelect?: (id: number) => void // picks another file in the same folder
}) {
  return isAudio(props.entry) ? <TrackDetails {...props} /> : <FileDetails {...props} />
}

function FileDetails({
  entry,
  disc,
  onClose,
  onOpenCopy,
}: {
  entry: Entry
  disc: Disc
  onClose: () => void
  onOpenCopy: (copy: SearchResult) => void
}) {
  const meta = entry.meta ?? {}
  const copies = useCopies(entry)
  const media = sourceLabel(disc)
  const exposure = [
    meta.exposure ? formatExposure(meta.exposure) : '',
    meta.iso ? `ISO ${meta.iso}` : '',
  ].filter(Boolean).join(' · ')
  const mp = megapixels(meta)
  const rows: [string, string | undefined][] = [
    ['Taken', entry.taken ? formatDate(entry.taken) : undefined],
    ['Camera', cameraName(meta) || undefined],
    ['Lens', lensSummary(meta) || undefined],
    ['Exposure', exposure || undefined],
    ['Size in px', meta.width && meta.height ? `${meta.width} × ${meta.height}${mp ? ` (${mp} MP)` : ''}` : undefined],
    ['Length', meta.duration ? formatDuration(meta.duration) : undefined],
    ['Title', meta.title],
    ['Artist', meta.artist],
    ['Album', meta.album],
    ['Track', meta.track ? String(meta.track) : undefined],
    ['Modified', entry.modified ? formatDate(entry.modified) : undefined],
  ]
  const path = displayPath(entry)
  const otherDiscs = copies.filter((c) => c.disc_id !== disc.id).length

  return (
    <aside className="relative flex w-[340px] shrink-0 flex-col gap-5 overflow-y-auto border-l bg-card p-6" aria-label="Details">
      {entry.thumb && (
        <Thumb entry={entry} className="-mb-1 aspect-[4/3] w-full rounded-xl object-contain" />
      )}
      <div className="flex items-start gap-3">
        <KindBadge entry={entry} size={46} />
        <div className="min-w-0 flex-1">
          <div className="font-semibold break-words">{entry.name}</div>
          <div className="text-[13px] text-muted-foreground">
            {entry.is_archive ? 'ZIP archive' : kindLabel(entry)} · {formatBytes(entry.size)}
          </div>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      <dl className="grid grid-cols-[108px_1fr] gap-x-3 gap-y-2.5 text-[13px]">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words tabular-nums">{value}</dd>
            </div>
          ))}
      </dl>
      {meta.lens && <p className="-mt-3 text-xs text-muted-foreground">{meta.lens}</p>}

      <div className="flex flex-col gap-3 border-t border-divider pt-5">
        <h2 className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Where it is</h2>
        <div className="flex items-center gap-2.5">
          <DiscGlyph id={disc.id} size={26} />
          <div className="min-w-0">
            <div className="truncate font-semibold">{disc.name}</div>
            {media && <div className="text-xs text-muted-foreground">{media}</div>}
          </div>
        </div>
        <div className="rounded-lg border border-divider bg-background px-2.5 py-2 font-mono text-xs break-all text-foreground/80">
          {path}
        </div>
        <CopyButton text={path} />
        {copies.length > 0 && (
          <ul className="mt-1 flex flex-col gap-2.5">
            {copies.map((c) => (
              <li key={c.id} className="flex items-center gap-2.5">
                <DiscGlyph id={c.disc_id} size={26} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{c.disc_name}</div>
                  <div className="truncate text-xs text-muted-foreground" title={displayPath(c)}>
                    {c.disc_id === disc.id ? 'also on this disc' : otherDiscs === 1 ? 'second copy' : 'copy'} · {displayFolder(c)}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Open the folder on ${c.disc_name}`}
                  title="Open folder"
                  className="flex size-7 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-accent"
                  onClick={() => onOpenCopy(c)}
                >
                  <ArrowRight className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {entry.thumb && <p className="text-xs text-muted-foreground">Preview saved at scan time, 320 px wide</p>}
      </div>
    </aside>
  )
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Close details"
      title="Close details"
      className="-mt-1 -mr-2 flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
      onClick={onClick}
    >
      <X className="size-4" />
    </button>
  )
}

const sectionTitle = 'text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase'

// An audio file: cover and tags, Length / Format / Size, where it sits in its album, quality,
// and every disc or folder that holds a copy.
function TrackDetails({
  entry,
  disc,
  siblings = [],
  onClose,
  onOpenCopy,
  onSelect,
}: {
  entry: Entry
  disc: Disc
  siblings?: Entry[]
  onClose: () => void
  onOpenCopy: (copy: SearchResult) => void
  onSelect?: (id: number) => void
}) {
  const meta = entry.meta ?? {}
  const copies = useCopies(entry)
  const hasTitle = !!meta.title?.trim()
  const title = trackTitle(entry)
  const album = albumOf(entry)
  const albumTracks = album ? siblings.filter((e) => isAudio(e) && sameAlbum(albumOf(e), album)).sort(byTrack) : []
  const cover = entry.thumb ? entry : (albumTracks.find((t) => t.thumb) ?? null)
  const path = displayPath(entry)
  const sources = new Set([disc.id, ...copies.map((c) => c.disc_id)]).size
  const stats = [
    ['Length', meta.duration ? formatDuration(meta.duration) : ''],
    ['Format', audioFormat(entry)],
    ['Size', formatBytes(entry.size)],
  ].filter(([, v]) => v)
  const rows: [string, string, boolean?][] = [
    ['Quality', audioQuality(entry, true)],
    ['Modified', entry.modified ? formatDate(entry.modified) : ''],
    ['File', entry.name !== title ? entry.name : '', true],
  ]

  return (
    <aside className="relative flex w-[340px] shrink-0 flex-col gap-5 overflow-y-auto border-l bg-card p-6" aria-label="Details">
      <div className="flex items-start gap-3.5">
        <CoverTile album={album ?? title} cover={cover} size={72} />
        <div className="min-w-0 flex-1 pt-1">
          <div className="text-lg leading-snug font-bold break-words">{title}</div>
          {hasTitle && meta.artist && <div className="truncate text-[13px] text-foreground/80">{meta.artist}</div>}
          {hasTitle && album && <div className="truncate text-[13px] text-muted-foreground">{album}</div>}
        </div>
        <CloseButton onClick={onClose} />
      </div>

      <div className="-mt-1 grid gap-2" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-[10px] bg-muted px-2.5 py-2">
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="truncate font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      {meta.track != null && albumTracks.length > 1 && albumTracks.some((t) => t.id === entry.id) && (
        <TrackPosition tracks={albumTracks} current={entry} onSelect={onSelect} />
      )}

      <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2.5 text-[13px]">
        {rows
          .filter(([, value]) => value)
          .map(([label, value, mono]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={cn('break-words tabular-nums', mono && 'font-mono text-xs leading-5')}>{value}</dd>
            </div>
          ))}
      </dl>

      <div className="flex flex-col gap-3 border-t border-divider pt-5">
        <h2 className={sectionTitle}>Where it is{sources > 1 ? ` · ${sources} copies` : ''}</h2>
        <ul className="flex flex-col gap-3">
          <li className="flex items-center gap-2.5">
            <DiscGlyph id={disc.id} size={26} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{disc.name}</div>
              <div className="truncate font-mono text-xs text-muted-foreground" title={path}>
                {displayFolder(entry)}
              </div>
            </div>
          </li>
          {copies.map((c) => (
            <li key={c.id} className="flex items-center gap-2.5">
              <DiscGlyph id={c.disc_id} size={26} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{c.disc_name}</div>
                <div className="truncate font-mono text-xs text-muted-foreground" title={displayPath(c)}>
                  {displayFolder(c)}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Open the folder on ${c.disc_name}`}
                title="Open folder"
                className="flex size-7 shrink-0 items-center justify-center rounded-lg text-primary hover:bg-accent"
                onClick={() => onOpenCopy(c)}
              >
                <ArrowRight className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        <CopyButton text={path} />
      </div>
    </aside>
  )
}

// "Track 3 of 9": a bar with a segment per track (by length), then the tracks around this one.
function TrackPosition({ tracks, current, onSelect }: { tracks: Entry[]; current: Entry; onSelect?: (id: number) => void }) {
  const index = tracks.findIndex((t) => t.id === current.id)
  const total = tracks.reduce((n, t) => n + (t.meta?.duration ?? 0), 0)
  const start = Math.max(0, Math.min(index - 2, tracks.length - 5))
  const near = tracks.slice(start, start + 5)
  return (
    <div className="-mt-1 flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between">
        <span className={sectionTitle}>
          Track {index + 1} of {tracks.length}
        </span>
        {total > 0 && <span className="text-xs text-muted-foreground tabular-nums">album {formatDuration(total)}</span>}
      </div>
      <div className="flex gap-[3px]" aria-hidden="true">
        {tracks.map((t) => (
          <span
            key={t.id}
            className={cn('h-1.5 rounded-full', t.id === current.id ? 'bg-primary' : 'bg-bar')}
            style={{ flex: `${Math.max(1, t.meta?.duration ?? 1)} 1 0` }}
          />
        ))}
      </div>
      <ol className="flex flex-col">
        {near.map((t) => {
          const on = t.id === current.id
          return (
            <li key={t.id}>
              <button
                type="button"
                disabled={on || !onSelect}
                aria-current={on || undefined}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-[13px]',
                  on ? 'bg-selected font-semibold text-selected-foreground' : 'hover:bg-accent',
                )}
                onClick={() => onSelect?.(t.id)}
              >
                <span className="w-5 text-right text-muted-foreground tabular-nums">{t.meta?.track ?? ''}</span>
                <span className="min-w-0 flex-1 truncate">{trackTitle(t)}</span>
                <span className="text-muted-foreground tabular-nums">{t.meta?.duration ? formatDuration(t.meta.duration) : ''}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="outline"
      className="h-9 self-start rounded-[10px]"
      onClick={async () => {
        if (await copyText(text)) {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }
      }}
    >
      {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy path'}
    </Button>
  )
}
