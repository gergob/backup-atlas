import { useState } from 'react'
import { CoverTile, DiscGlyph, KindBadge, Thumb } from '@/components/Glyphs'
import { Chevron } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import type { Disc, Entry, SearchResult } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { isFolderSource } from '@/lib/discs'
import {
  cameraName,
  displayFolder,
  displayPath,
  formatBytes,
  formatDate,
  formatDay,
  formatDuration,
  formatExposure,
  formatPixels,
} from '@/lib/format'
import { kindLabel } from '@/lib/kinds'
import { albumOf, audioFormat, audioQuality, byTrack, isAudio, sameAlbum, trackTitle } from '@/lib/music'
import { useCopies } from '@/lib/useCopies'
import { cn } from '@/lib/utils'

// A file or track as a bottom sheet. The disc to take off the shelf is the largest text on it.
export function PhoneDetails({ entry, disc, siblings = [], onClose, onOpenFolder, onOpenCopy, onSelect }: {
  entry: Entry
  disc: Disc
  siblings?: Entry[] // the folder the entry is in, for a track's album
  onClose: () => void
  onOpenFolder?: () => void // left out in the folder itself
  onOpenCopy: (copy: SearchResult) => void
  onSelect?: (id: number) => void // picks another file in the same folder
}) {
  const copies = useCopies(entry)
  const [copied, setCopied] = useState(false)
  const track = isAudio(entry)
  const meta = entry.meta ?? {}
  const facts: [string, string][] = track
    ? [
        ['Quality', audioQuality(entry, true)],
        ['Modified', entry.modified ? formatDay(entry.modified) : ''],
      ]
    : [
        ['Taken', entry.taken ? formatDate(entry.taken) : ''],
        ['Camera', cameraName(meta)],
        ['Dimensions', formatPixels(meta) && `${formatPixels(meta)} px`],
        ['Length', meta.duration ? formatDuration(meta.duration) : ''],
        [
          'Exposure',
          [meta.exposure ? formatExposure(meta.exposure) : '', meta.fnumber ? `f/${meta.fnumber}` : '', meta.iso ? `ISO ${meta.iso}` : '']
            .filter(Boolean)
            .join(' · '),
        ],
        ['Modified', !entry.taken && entry.modified ? formatDate(entry.modified) : ''],
      ]
  const known = facts.filter(([, v]) => v)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent aria-describedby={undefined} className="gap-3.5" onOpenAutoFocus={(e) => e.preventDefault()}>
        {track ? (
          <TrackHead entry={entry} siblings={siblings} onSelect={onSelect} />
        ) : (
          <>
            {entry.thumb && <Thumb entry={entry} className="mt-8 max-h-[28dvh] w-full rounded-xl object-contain" />}
            <div className={cn('flex items-center gap-3', !entry.thumb && 'pr-10')}>
              <KindBadge entry={entry} size={36} />
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-[17px] leading-snug font-semibold [overflow-wrap:anywhere]">{entry.name}</DialogTitle>
                <p className="text-[13px] text-muted-foreground">
                  {entry.is_archive ? 'ZIP archive' : kindLabel(entry)} · {formatBytes(entry.size)}
                </p>
              </div>
            </div>
          </>
        )}

        {known.length > 0 && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-divider py-3.5">
            {known.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-0.5 text-[15px] font-medium break-words tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="flex items-center gap-3 rounded-xl bg-selected p-3 text-selected-foreground">
          <span className="rounded-full bg-card">
            <DiscGlyph id={disc.id} size={36} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-xs">{isFolderSource(disc) ? 'It is in' : 'It is on'}</div>
            <div className="text-xl leading-tight font-bold break-words">{disc.name}</div>
            {disc.notes && <div className="mt-0.5 line-clamp-2 text-[13px]">{disc.notes}</div>}
          </div>
        </div>

        {copies.length > 0 && (
          <div>
            <div className="text-xs text-muted-foreground">Also on</div>
            <ul>
              {copies.map((c) => (
                <li key={c.id}>
                  <button type="button" className="flex min-h-12 w-full items-center gap-2.5 text-left" onClick={() => onOpenCopy(c)}>
                    <DiscGlyph id={c.disc_id} size={22} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{c.disc_name}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">{displayFolder(c)}</span>
                    </span>
                    <Chevron />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <div className="text-xs text-muted-foreground">Path</div>
          <div className="mt-0.5 font-mono text-[13px] leading-normal [overflow-wrap:anywhere]">{displayPath(entry)}</div>
        </div>

        <div className={cn('grid gap-2.5', onOpenFolder && 'grid-cols-2')}>
          <Button
            variant="outline"
            className="h-[46px] rounded-[10px] text-[15px]"
            onClick={async () => {
              if (await copyText(displayPath(entry))) {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }
            }}
          >
            {copied ? 'Copied' : 'Copy path'}
          </Button>
          {onOpenFolder && (
            <Button className="h-[46px] rounded-[10px] text-[15px] font-semibold" onClick={onOpenFolder}>
              {track && albumOf(entry) ? 'Open album' : 'Open folder'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

// The top of a track's sheet: cover and tags, length, format and size, and its place in the album.
function TrackHead({ entry, siblings, onSelect }: { entry: Entry; siblings: Entry[]; onSelect?: (id: number) => void }) {
  const meta = entry.meta ?? {}
  const title = trackTitle(entry)
  const album = albumOf(entry)
  const tracks = album ? siblings.filter((e) => isAudio(e) && sameAlbum(albumOf(e), album)).sort(byTrack) : []
  const index = tracks.findIndex((t) => t.id === entry.id)
  const start = Math.max(0, Math.min(index - 1, tracks.length - 3))
  const total = tracks.reduce((n, t) => n + (t.meta?.duration ?? 0), 0)
  const stats = [
    ['Length', meta.duration ? formatDuration(meta.duration) : ''],
    ['Format', audioFormat(entry)],
    ['Size', formatBytes(entry.size)],
  ].filter(([, v]) => v)
  return (
    <>
      <div className="flex items-center gap-3.5 pr-10">
        <CoverTile album={album ?? title} cover={entry.thumb ? entry : tracks.find((t) => t.thumb)} size={68} />
        <div className="min-w-0 flex-1">
          <DialogTitle className="text-[17px] leading-snug font-bold [overflow-wrap:anywhere]">{title}</DialogTitle>
          {meta.artist && <div className="truncate text-sm text-foreground/80">{meta.artist}</div>}
          {album && <div className="truncate text-[13px] text-muted-foreground">{album}</div>}
        </div>
      </div>
      <div className="grid grid-flow-col auto-cols-fr gap-2">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-[10px] bg-muted px-3 py-2">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className="truncate text-[15px] font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      {index >= 0 && tracks.length > 1 && (
        <div>
          <div className="flex justify-between text-[13px]">
            <span className="font-semibold">
              Track {index + 1} of {tracks.length}
            </span>
            <span className="text-muted-foreground tabular-nums">{total > 0 && formatDuration(total)}</span>
          </div>
          <div className="my-2 flex gap-1" aria-hidden="true">
            {tracks.map((t) => (
              <span
                key={t.id}
                className={cn('h-1.5 rounded-full', t.id === entry.id ? 'bg-primary' : 'bg-bar')}
                style={{ flex: `${Math.max(1, t.meta?.duration ?? 1)} 1 0` }}
              />
            ))}
          </div>
          <ol>
            {tracks.slice(start, start + 3).map((t) => {
              const on = t.id === entry.id
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    disabled={on || !onSelect}
                    aria-current={on || undefined}
                    className={cn(
                      'flex h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[15px]',
                      on && 'bg-selected font-semibold text-selected-foreground',
                    )}
                    onClick={() => onSelect?.(t.id)}
                  >
                    <span className="w-5 text-right tabular-nums">{t.meta?.track ?? ''}</span>
                    <span className="min-w-0 flex-1 truncate">{trackTitle(t)}</span>
                    <span className="text-[13px] tabular-nums">{t.meta?.duration ? formatDuration(t.meta.duration) : ''}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </>
  )
}
