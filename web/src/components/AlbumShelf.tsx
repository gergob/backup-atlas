import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Loader2, X } from 'lucide-react'
import { CoverTile, DiscGlyph } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { api, type Album, type Disc, type Entry } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { formatBytes, formatDuration, plural } from '@/lib/format'
import { kindStyle } from '@/lib/kinds'
import { albumKey, albumOf, byTrack, isAudio, kbps, NOT_IN_ALBUM, sameAlbum, trackTitle } from '@/lib/music'
import { cn } from '@/lib/utils'

// "FLAC" in the audio color, other formats neutral, "Mixed" for more than one.
export function FormatBadge({ formats }: { formats: string[] }) {
  const label = formats.length > 1 ? 'Mixed' : (formats[0] ?? '').toUpperCase()
  if (!label) return null
  return (
    <span
      className={cn(
        'inline-block rounded px-1 py-px font-mono text-[10px] leading-4 font-bold',
        label === 'FLAC' ? kindStyle('audio') : 'bg-muted text-foreground/75',
      )}
    >
      {label}
    </span>
  )
}

// "9 tracks · 47:12"
const trackLine = (a: Album) => [plural(a.tracks, 'track'), a.duration ? formatDuration(a.duration) : ''].filter(Boolean).join(' · ')

const PAGE = 120

// Albums as cards, one group per artist (sorted by name), "Not in an album" last. The cards are
// added as the list scrolls, so a library of thousands of albums stays quick.
export function AlbumShelf({
  albums,
  selected,
  onSelect,
  onOpen,
}: {
  albums: Album[]
  selected: string | null
  onSelect: (key: string) => void
  onOpen: (album: Album) => void
}) {
  const [shown, setShown] = useState(PAGE)
  const scroller = useRef<HTMLDivElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const visible = albums.slice(0, shown)
  const groups = useMemo(() => {
    const out: { artist: string; total: number; albums: Album[] }[] = []
    const totals = new Map<string, number>()
    for (const a of albums) totals.set(a.artist ?? NOT_IN_ALBUM, (totals.get(a.artist ?? NOT_IN_ALBUM) ?? 0) + 1)
    for (const a of visible) {
      const artist = a.artist ?? NOT_IN_ALBUM
      if (out.at(-1)?.artist !== artist) out.push({ artist, total: totals.get(artist)!, albums: [] })
      out.at(-1)!.albums.push(a)
    }
    return out
  }, [albums, visible])

  useEffect(() => {
    const el = sentinel.current
    if (!el || shown >= albums.length) return
    const io = new IntersectionObserver(
      ([e]) => e.isIntersecting && setShown((n) => n + PAGE),
      { root: scroller.current, rootMargin: '600px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [shown, albums.length])

  // Arrow keys move to the nearest card in that direction, across artist groups.
  function keyDown(e: React.KeyboardEvent) {
    const index = visible.findIndex((a) => albumKey(a) === selected)
    if (e.key === 'Enter' && index >= 0) {
      onOpen(visible[index])
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    let next = index < 0 ? 0 : index
    if (index >= 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      next = Math.min(visible.length - 1, Math.max(0, index + (e.key === 'ArrowRight' ? 1 : -1)))
    } else if (index >= 0) {
      const cards = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-album]') ?? [])]
      const here = cards[index]?.getBoundingClientRect()
      if (here) {
        const down = e.key === 'ArrowDown'
        let best = -1
        let bestScore = Infinity
        cards.forEach((card, i) => {
          const r = card.getBoundingClientRect()
          const dy = down ? r.top - here.top : here.top - r.top
          if (dy < here.height / 2) return
          const score = dy * 4 + Math.abs(r.left - here.left)
          if (score < bestScore) {
            bestScore = score
            best = i
          }
        })
        if (best >= 0) next = best
      }
    }
    const album = visible[next]
    if (!album) return
    onSelect(albumKey(album))
    scroller.current?.querySelector(`[data-album="${CSS.escape(albumKey(album))}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-auto rounded-[14px] border bg-card">
      <div role="listbox" aria-label="Albums" tabIndex={0} onKeyDown={keyDown} className="flex flex-col gap-5 p-5 outline-none">
        {groups.map((g) => (
          <section key={g.artist} aria-label={g.artist} className="flex flex-col gap-2.5">
            <h2 className="flex items-baseline gap-2">
              <span className="font-semibold">{g.artist}</span>
              <span className="text-xs text-muted-foreground">
                {g.artist === NOT_IN_ALBUM ? plural(g.albums[0]?.tracks ?? 0, 'track') : plural(g.total, 'album')}
              </span>
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-3 gap-y-3">
              {g.albums.map((a) => {
                const key = albumKey(a)
                const on = key === selected
                return (
                  <div
                    key={key}
                    data-album={key}
                    role="option"
                    aria-selected={on}
                    title={a.album ?? NOT_IN_ALBUM}
                    className={cn(
                      'flex cursor-default flex-col gap-1.5 rounded-xl border-2 p-1.5 select-none',
                      on ? 'border-primary bg-selected' : 'border-transparent hover:bg-background',
                    )}
                    onClick={() => onSelect(key)}
                    onDoubleClick={() => onOpen(a)}
                  >
                    <CoverTile album={a.album ?? NOT_IN_ALBUM} cover={a.cover && { ...a.cover, name: '', is_dir: false }} />
                    <div className="min-w-0 px-0.5">
                      <div className={cn('truncate text-[13px] font-medium', on && 'font-semibold text-selected-foreground')}>
                        {a.album ?? NOT_IN_ALBUM}
                      </div>
                      <div className="truncate text-xs text-muted-foreground tabular-nums">{trackLine(a)}</div>
                      <div className="mt-1">
                        <FormatBadge formats={a.formats} />
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
        {shown < albums.length && (
          <div ref={sentinel} className="flex justify-center py-4 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
          </div>
        )}
      </div>
    </div>
  )
}

// The selected album: cover, a summary, its tracks, where it is, Open folder and Copy path.
export function AlbumPanel({
  album,
  disc,
  onClose,
  onOpenFolder,
}: {
  album: Album
  disc: Disc
  onClose: () => void
  onOpenFolder: (folderId: number) => void
}) {
  const folderId = album.folder?.id ?? null
  const [loaded, setLoaded] = useState<{ folder: number; rows: Entry[] } | null>(null)
  useEffect(() => {
    if (folderId === null) return
    let stale = false
    api.listEntries(disc.id, folderId).then((rows) => !stale && setLoaded({ folder: folderId, rows }), () => {})
    return () => {
      stale = true
    }
  }, [disc.id, folderId])
  const rows = loaded?.folder === folderId ? loaded.rows : null
  const tracks = rows
    ?.filter((e) => isAudio(e) && (album.album ? sameAlbum(albumOf(e), album.album) : !albumOf(e)))
    .sort(byTrack)
  const rate = kbps(album.size, album.duration)
  const format = album.formats.length > 1 ? 'Mixed' : (album.formats[0] ?? '').toUpperCase()
  const summary = [
    plural(album.tracks, 'track'),
    album.duration ? formatDuration(album.duration) : '',
    formatBytes(album.size),
    [format, rate ? `~${rate.toLocaleString()} kbps` : ''].filter(Boolean).join(' '),
  ].filter(Boolean)
  const path = album.folder
    ? album.folder.archive_path
      ? `/${album.folder.archive_path} › ${album.folder.path.slice(album.folder.archive_path.length + 1)}`
      : `/${album.folder.path}`
    : '/'

  return (
    <aside className="relative flex w-[340px] shrink-0 flex-col gap-4 overflow-y-auto border-l bg-card p-6" aria-label="Album details">
      <div className="flex items-end gap-3.5">
        <CoverTile album={album.album ?? NOT_IN_ALBUM} cover={album.cover && { ...album.cover, name: '', is_dir: false }} size={96} />
        <div className="min-w-0 flex-1 pb-0.5">
          {album.album && <div className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Album</div>}
          <div className="text-lg leading-snug font-bold break-words">{album.album ?? NOT_IN_ALBUM}</div>
          {album.artist && <div className="truncate text-[13px] text-foreground/80">{album.artist}</div>}
        </div>
        <button
          type="button"
          aria-label="Close details"
          title="Close details"
          className="-mt-1 -mr-2 flex size-7 shrink-0 items-center justify-center self-start rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </div>
      <p className="text-[13px] text-muted-foreground tabular-nums">{summary.join(' · ')}</p>

      {!tracks ? (
        folderId !== null && <Loader2 className="size-4 animate-spin text-muted-foreground" />
      ) : (
        <ol className="flex flex-col border-t border-divider">
          {tracks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 border-b border-divider px-1 py-1.5 text-[13px]">
              <span className="w-5 text-right text-muted-foreground tabular-nums">{t.meta?.track ?? ''}</span>
              <span className="min-w-0 flex-1 truncate" title={t.name}>
                {trackTitle(t)}
              </span>
              <span className="text-muted-foreground tabular-nums">{t.meta?.duration ? formatDuration(t.meta.duration) : ''}</span>
            </li>
          ))}
          {album.tracks > tracks.length && (
            <li className="px-1 py-1.5 text-xs text-muted-foreground">
              {plural(album.tracks - tracks.length, 'more track')} in other folders
            </li>
          )}
        </ol>
      )}

      <div className="flex flex-col gap-3 pt-1">
        <h2 className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Where it is</h2>
        <div className="flex items-center gap-2.5">
          <DiscGlyph id={disc.id} size={26} />
          <div className="min-w-0">
            <div className="truncate font-semibold">{disc.name}</div>
            <div className="truncate font-mono text-xs text-muted-foreground" title={path}>
              {path}
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          {folderId !== null && (
            <Button className="h-9 rounded-[10px] font-semibold" onClick={() => onOpenFolder(folderId)}>
              Open folder
            </Button>
          )}
          <CopyPath text={path} />
        </div>
      </div>
    </aside>
  )
}

function CopyPath({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      variant="outline"
      className="h-9 rounded-[10px]"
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
