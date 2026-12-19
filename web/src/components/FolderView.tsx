import { Fragment, useState } from 'react'
import { LayoutGrid, List, Loader2, PanelRight, RefreshCw } from 'lucide-react'
import { ZipArchiveIcon } from '@/components/icons'
import { AlbumPanel, AlbumShelf, FormatBadge } from '@/components/AlbumShelf'
import { EntryGrid } from '@/components/EntryGrid'
import { CoverTile } from '@/components/Glyphs'
import { EntryTable } from '@/components/EntryTable'
import { Button } from '@/components/ui/button'
import type { Entry } from '@/lib/api'
import { isFolderSource, sourceLabel } from '@/lib/discs'
import { folderInfo } from '@/lib/folder'
import { displayPath, formatBytes, formatDay, formatDayRange, formatDuration, plural, scannedAt } from '@/lib/format'
import { albumKey, isAudio } from '@/lib/music'
import { useLayout, useShelf } from '@/lib/useFolder'
import type { Location } from '@/lib/route'
import { cn } from '@/lib/utils'

// One folder (or ZIP) of a disc: breadcrumb, title and meta line, the files as a table or a grid
// of previews (remembered in this browser), a status bar.
export function FolderView({
  location,
  contents,
  error,
  selected,
  onSelectedChange,
  onActivate,
  onNavigate,
  onLibrary,
  onEditDisc,
  onRescan,
  onOpenFolder,
  revealId,
  detailsOpen,
  onToggleDetails,
  planButton,
}: {
  location: Location
  contents: Entry[] | undefined
  error: string | undefined
  selected: Set<number>
  onSelectedChange: (next: Set<number>) => void
  onActivate: (entry: Entry) => void
  onNavigate: (location: Location) => void
  onLibrary: () => void
  onEditDisc: () => void
  onRescan: () => void
  onOpenFolder: (discId: number, folderId: number) => void
  revealId: number | null
  detailsOpen: boolean
  onToggleDetails: () => void
  planButton: React.ReactNode // at the top of a disc: the backup plan it's in
}) {
  const [layout, pickLayout] = useLayout()
  const { disc, path } = location
  const folder = path.at(-1)
  const zip = path.find((e) => e.is_archive)
  const rows = contents ?? []
  const { stats, album, mode } = folderInfo(rows)
  const shelf = useShelf(disc.id, folder?.id ?? null, layout === 'grid' ? contents : undefined)
  const [pickedAlbum, setPickedAlbum] = useState<{ folder: string; key: string } | null>(null)
  const here = `${disc.id}:${folder?.id ?? ''}`
  const albumSelected = pickedAlbum?.folder === here ? pickedAlbum.key : null
  const showShelf = shelf.data !== null
  const shownAlbum = shelf.data?.albums.find((a) => albumKey(a) === albumSelected)
  const source = sourceLabel(disc)
  const totalSize = rows.reduce((n, e) => n + e.size, 0)

  const meta: React.ReactNode[] = [
    zip ? (
      <>
        inside <strong className="font-semibold text-foreground">{zip.name}</strong> on {disc.name}
      </>
    ) : (
      <>
        on <strong className="font-semibold text-foreground">{disc.name}</strong>
      </>
    ),
  ]
  if (showShelf) {
    const d = shelf.data!
    if (!folder) meta.shift() // at the top, "on <disc>" only repeats the title
    const named = d.albums.filter((a) => a.album).length
    if (!zip && source) meta.push(source)
    if (!zip && !folder) meta.push(`scanned ${formatDay(scannedAt(disc))}`)
    if (named) meta.push(`${plural(named, 'album')} by ${plural(d.artists, 'artist')}`)
    meta.push(`${plural(d.audio_files, 'track')}, ${formatBytes(d.bytes)}`)
  } else if (stats.mostlyMedia) {
    const counts = [stats.photos && plural(stats.photos, 'photo'), stats.videos && plural(stats.videos, 'video')]
    meta.push(counts.filter(Boolean).join(', '))
    if (stats.from !== null && stats.to !== null) meta.push(`taken ${formatDayRange(stats.from, stats.to)}`)
  } else {
    if (!zip && source) meta.push(source)
    if (!zip) meta.push(`scanned ${formatDay(scannedAt(disc))}`)
    if (contents) meta.push(`${plural(rows.length, 'item')}, ${formatBytes(totalSize)}`)
  }

  const picked = rows.filter((r) => selected.has(r.id))
  const single = picked.length === 1 ? picked[0] : null
  const musical = mode === 'album' || mode === 'music'
  const lengthOf = (list: Entry[]) => {
    const seconds = list.reduce((n, e) => n + (isAudio(e) ? (e.meta?.duration ?? 0) : 0), 0)
    return musical && seconds ? ` · ${formatDuration(seconds)}` : ''
  }
  const tracks = rows.filter(isAudio).length
  const itemCount = musical && tracks === rows.length ? plural(tracks, 'track') : plural(rows.length, 'item')

  return (
    <>
    <div className="flex min-w-0 flex-1 flex-col gap-4 px-6 pt-5">
      <nav aria-label="Folder path" className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
        <button type="button" className="hover:text-foreground hover:underline" onClick={onLibrary}>
          Library
        </button>
        {[{ name: disc.name, path: [] as Entry[] }, ...path.map((e, i) => ({ name: e.name, path: path.slice(0, i + 1) }))].map(
          (crumb, i, all) => (
            <Fragment key={i}>
              <span aria-hidden="true">/</span>
              {i === all.length - 1 ? (
                <span className="font-medium text-foreground" aria-current="page">
                  {crumb.name}
                </span>
              ) : (
                <button
                  type="button"
                  className="hover:text-foreground hover:underline"
                  onClick={() => onNavigate({ disc, path: crumb.path })}
                >
                  {crumb.name}
                </button>
              )}
            </Fragment>
          ),
        )}
      </nav>

      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        {album ? (
          <div className="flex min-w-60 flex-1 items-center gap-4">
            <CoverTile album={album.album} cover={album.cover} size={96} />
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Album</div>
              <h1 className="truncate text-[26px] leading-tight font-bold tracking-[-0.02em]" title={folder?.name}>
                {album.album}
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
                <strong className="font-semibold text-foreground">{album.artist}</strong>
                <span aria-hidden="true">·</span> {plural(album.tracks.length, 'track')}
                {album.duration > 0 && (
                  <>
                    <span aria-hidden="true">·</span> {formatDuration(album.duration)}
                  </>
                )}
                <span aria-hidden="true">·</span> {formatBytes(album.size)}
                <FormatBadge formats={album.formats} />
              </p>
            </div>
          </div>
        ) : (
          <div className="min-w-60 flex-1">
            <h1 className="truncate text-[26px] leading-tight font-bold tracking-[-0.02em]">{folder?.name ?? disc.name}</h1>
            <p className="mt-1.5 text-muted-foreground">
              {meta.map((part, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  {part}
                </Fragment>
              ))}
            </p>
          </div>
        )}
        {zip && (
          <span className="inline-flex items-center gap-1.5 self-start rounded-lg bg-[#FDF1DC] px-2.5 py-1.5 text-xs font-semibold text-[#8A4B08] dark:bg-amber-400/15 dark:text-amber-300">
            <ZipArchiveIcon className="size-3.5" /> Inside a ZIP archive
          </span>
        )}
        <div role="radiogroup" aria-label="Show files as" className="flex rounded-[10px] bg-muted p-1 text-sm">
          {([
            ['list', 'List', List],
            ['grid', 'Grid', LayoutGrid],
          ] as const).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={layout === value}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-lg px-2.5',
                layout === value ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
              onClick={() => pickLayout(value)}
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>
        <Button
          variant="outline"
          size="icon"
          className={cn('size-9 rounded-[10px]', detailsOpen && 'bg-selected text-selected-foreground hover:bg-selected')}
          aria-label={detailsOpen ? 'Hide details' : 'Show details'}
          aria-pressed={detailsOpen}
          title={detailsOpen ? 'Hide details' : 'Show details'}
          onClick={onToggleDetails}
        >
          <PanelRight />
        </Button>
        {!folder && planButton}
        {!folder && (
          <Button variant="outline" className="h-9 rounded-[10px] px-3.5" onClick={onRescan}>
            <RefreshCw /> Rescan
          </Button>
        )}
        <Button variant="outline" className="h-9 rounded-[10px] px-3.5" onClick={onEditDisc}>
          {isFolderSource(disc) ? 'Edit folder' : 'Edit disc'}
        </Button>
      </div>

      {error && !contents ? (
        <Empty className="text-destructive">Couldn't load this folder: {error}</Empty>
      ) : !contents ? (
        <Empty>
          <Loader2 className="size-5 animate-spin" />
        </Empty>
      ) : rows.length === 0 ? (
        <Empty>This folder is empty.</Empty>
      ) : layout === 'grid' && shelf.loading ? (
        <Empty>
          <Loader2 className="size-5 animate-spin" />
        </Empty>
      ) : showShelf ? (
        <AlbumShelf
          albums={shelf.data!.albums}
          selected={albumSelected}
          onSelect={(key) => setPickedAlbum({ folder: here, key })}
          onOpen={(a) => a.folder && onOpenFolder(disc.id, a.folder.id)}
        />
      ) : layout === 'grid' ? (
        <EntryGrid
          rows={rows}
          selected={selected}
          onSelectedChange={onSelectedChange}
          onActivate={onActivate}
          revealId={revealId}
        />
      ) : (
        <EntryTable
          rows={rows}
          mode={mode}
          selected={selected}
          onSelectedChange={onSelectedChange}
          onActivate={onActivate}
          revealId={revealId}
        />
      )}

      <footer className="flex h-10 shrink-0 items-center gap-4 text-xs text-muted-foreground">
        {picked.length > 0 && (
          <span className="rounded-md bg-selected px-2 py-[3px] font-semibold text-selected-foreground">
            {picked.length.toLocaleString()} selected{lengthOf(picked)} · {formatBytes(picked.reduce((n, e) => n + e.size, 0))}
          </span>
        )}
        {contents && (
          <span>
            {itemCount}{lengthOf(rows)} · {formatBytes(totalSize)}
          </span>
        )}
        {single && (
          <span className="ml-auto truncate font-mono" title={displayPath(single)}>
            {displayPath(single)}
          </span>
        )}
      </footer>
    </div>
    {shownAlbum && detailsOpen && (
      <AlbumPanel
        key={albumKey(shownAlbum)}
        album={shownAlbum}
        disc={disc}
        onClose={onToggleDetails}
        onOpenFolder={(id) => onOpenFolder(disc.id, id)}
      />
    )}
    </>
  )
}

function Empty({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex min-h-40 flex-1 items-center justify-center rounded-[14px] border bg-card text-sm text-muted-foreground',
        className,
      )}
    >
      {children}
    </div>
  )
}
