import { Fragment, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, LayoutGrid, List, Loader2, MoreVertical, Play, Search } from 'lucide-react'
import { FormatBadge } from '@/components/AlbumShelf'
import { CoverTile, DiscGlyph, KindBadge, Thumb } from '@/components/Glyphs'
import { PhoneDetails } from '@/components/phone/PhoneDetails'
import { BarButton, Card, Chevron, rowClass, TopBar } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { Album, Entry, SearchResult } from '@/lib/api'
import { isFolderSource } from '@/lib/discs'
import { defaultSort, folderInfo, phoneSorts, rowLine, sortEntries, type Sort, type SortKey } from '@/lib/folder'
import { formatBytes, formatDay, formatDuration, plural, scannedAt, tileDate } from '@/lib/format'
import { kindGroup } from '@/lib/kinds'
import { albumKey, isAudio, NOT_IN_ALBUM, trackTitle } from '@/lib/music'
import type { Location } from '@/lib/route'
import { useLayout, useShelf } from '@/lib/useFolder'
import { useKeptList } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

// The order picked last, for the next folders too, until a reload.
let pickedSort: Sort | null = null

// One folder (or ZIP) of a disc: breadcrumb, title, then the files as two-line rows or a grid, or an
// album's tracks. Tapping a folder goes in, tapping a file opens its details. Render with a key per folder.
export function PhoneFolder({ location, contents, error, revealId, onNavigate, onLibrary, onUp, onOpen, onSearch, onEdit, onOpenFolder, onOpenCopy }: {
  location: Location
  contents: Entry[] | undefined
  error: string | undefined
  revealId: number | null // the file a search result or a copy pointed at
  onNavigate: (location: Location) => void
  onLibrary: () => void
  onUp: () => void
  onOpen: (entry: Entry) => void // a folder or ZIP
  onSearch: () => void // on this disc
  onEdit: () => void
  onOpenFolder: (folderId: number) => void
  onOpenCopy: (copy: SearchResult) => void
}) {
  const { disc, path } = location
  const folder = path.at(-1)
  const rows = contents ?? []
  const { album, mode } = folderInfo(rows)
  const [layout, pickLayout] = useLayout()
  const shelf = useShelf(disc.id, folder?.id ?? null, layout === 'grid' && !album ? contents : undefined)
  const [sort, setSort] = useState(pickedSort)
  const [detailsId, setDetailsId] = useState<number | null>(null)
  const details = rows.find((e) => e.id === detailsId)

  const sorts = phoneSorts(mode)
  const { key, desc } = sort && sorts.some((s) => s.key === sort.key) ? sort : defaultSort(mode)
  const sorted = sortEntries(rows, { key, desc })
  const total = shelf.loading ? 0 : (shelf.data?.albums.length ?? rows.length)
  const list = useKeptList(`${disc.id}:${folder?.id ?? ''}`, total, revealId === null ? -1 : sorted.findIndex((e) => e.id === revealId))
  const shown = sorted.slice(0, list.shown)
  const trail = useRef<HTMLElement>(null)
  useEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth
  }, [])
  const loaded = total > 0
  useEffect(() => {
    if (revealId !== null && loaded) list.ref.current?.querySelector(`[data-id="${revealId}"]`)?.scrollIntoView({ block: 'center' })
  }, [revealId, loaded, list.ref])

  function pickSort(next: SortKey) {
    // The same one again turns it around. Size and dates of plain files start from the big and new end.
    pickedSort = { key: next, desc: next === key ? !desc : next === 'size' || next === 'modified' }
    setSort(pickedSort)
  }
  const tap = (e: Entry) => (e.is_dir || e.is_archive ? onOpen(e) : setDetailsId(e.id))

  const crumbs = [{ name: disc.name, path: [] as Entry[] }, ...path.map((e, i) => ({ name: e.name, path: path.slice(0, i + 1) }))]
  const inZip = path.some((e) => e.is_archive)
  const named = shelf.data?.albums.filter((a) => a.album).length
  const line = [
    named ? `${plural(named, 'album')} by ${plural(shelf.data!.artists, 'artist')}` : plural(rows.length, 'item'),
    formatBytes(folder?.size ?? disc.total_bytes),
    folder?.is_archive ? folder.modified !== null && `modified ${formatDay(folder.modified)}` : `scanned ${formatDay(scannedAt(disc))}`,
  ]

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar title={disc.name} icon={<DiscGlyph id={disc.id} size={22} />} onBack={onUp}>
        <BarButton label={isFolderSource(disc) ? 'Search this folder' : 'Search this disc'} onClick={onSearch}>
          <Search className="size-5" />
        </BarButton>
        <BarButton label={isFolderSource(disc) ? 'Edit folder' : 'Edit disc'} onClick={onEdit}>
          <MoreVertical className="size-5" />
        </BarButton>
      </TopBar>

      <div ref={list.ref} onScroll={list.onScroll} className="min-h-0 flex-1 overflow-y-auto pb-4">
        <nav ref={trail} aria-label="Folder path" className="no-scrollbar flex items-center overflow-x-auto px-2 pt-1 text-[13px] whitespace-nowrap text-muted-foreground">
          <button type="button" className="h-11 px-2" onClick={onLibrary}>
            Library
          </button>
          {crumbs.map((crumb, i) => (
            <Fragment key={i}>
              <span aria-hidden="true">/</span>
              {i === crumbs.length - 1 ? (
                <span className="px-2 font-medium text-foreground" aria-current="page">
                  {crumb.name}
                </span>
              ) : (
                <button type="button" className="h-11 px-2" onClick={() => onNavigate({ disc, path: crumb.path })}>
                  {crumb.name}
                </button>
              )}
            </Fragment>
          ))}
        </nav>

        {album ? (
          <div className="flex items-center gap-3.5 px-4 pb-3.5">
            <CoverTile album={album.album} cover={album.cover} size={84} />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Album</div>
              <h1 className="text-[22px] leading-tight font-bold tracking-[-0.02em] break-words">{album.album}</h1>
              <div className="truncate text-sm">{album.artist}</div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground tabular-nums">
                {[plural(album.tracks.length, 'track'), album.duration ? formatDuration(album.duration) : '', formatBytes(album.size)].filter(Boolean).join(' · ')}
                <FormatBadge formats={album.formats} />
              </p>
            </div>
          </div>
        ) : (
          <div className="px-4 pb-3">
            <h1 className="text-[22px] leading-tight font-bold tracking-[-0.02em] [overflow-wrap:anywhere]">{folder?.name ?? disc.name}</h1>
            {inZip && (
              <span className="mt-1 inline-block rounded-md bg-[#FDF1DC] px-2 py-0.5 text-xs font-semibold text-[#8A4B08] dark:bg-amber-400/15 dark:text-amber-300">
                Inside a ZIP archive
              </span>
            )}
            <p className="mt-1 text-[13px] text-muted-foreground tabular-nums">{contents ? line.filter(Boolean).join(' · ') : ' '}</p>
            {!folder && disc.notes && <p className="mt-1 text-sm whitespace-pre-line">{disc.notes}</p>}
          </div>
        )}

        {!album && rows.length > 0 && (
          <div className="flex items-center justify-between px-4 pb-2.5">
            {shelf.data ? (
              <span />
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="h-11 rounded-[10px] border-input bg-card px-3" aria-label={`Sorted by ${sorts.find((s) => s.key === key)!.label}, ${desc ? 'descending' : 'ascending'}`}>
                    {sorts.find((s) => s.key === key)!.label} {desc ? <ArrowDown /> : <ArrowUp />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-44">
                  <DropdownMenuRadioGroup value={key}>
                    {sorts.map((s) => (
                      <DropdownMenuRadioItem key={s.key} value={s.key} className="h-11 text-[15px]" onSelect={() => pickSort(s.key)}>
                        {s.label} {s.key === key && (desc ? <ArrowDown className="ml-auto" /> : <ArrowUp className="ml-auto" />)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <div role="radiogroup" aria-label="Show files as" className="flex gap-0.5 rounded-[10px] bg-secondary p-[3px]">
              {([['list', 'List view', List], ['grid', 'Grid view', LayoutGrid]] as const).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={layout === value}
                  aria-label={label}
                  className={cn('flex h-[38px] w-11 items-center justify-center rounded-lg', layout === value ? 'bg-card shadow-sm' : 'text-muted-foreground')}
                  onClick={() => pickLayout(value)}
                >
                  <Icon className="size-[18px]" />
                </button>
              ))}
            </div>
          </div>
        )}

        {error && !contents ? (
          <p className="px-4 py-8 text-center text-destructive">Couldn't load this folder: {error}</p>
        ) : !contents || shelf.loading ? (
          <Loader2 className="mx-auto mt-8 size-5 animate-spin text-muted-foreground" />
        ) : !rows.length ? (
          <p className="px-4 py-8 text-center text-muted-foreground">This folder is empty.</p>
        ) : shelf.data ? (
          <Shelf
            albums={shelf.data.albums}
            shown={list.shown}
            // An album in this very folder: its tracks are in the list.
            onOpen={(a) => (a.folder && a.folder.id !== folder?.id ? onOpenFolder(a.folder.id) : pickLayout('list'))}
          />
        ) : layout === 'grid' && !album ? (
          <ul className="grid grid-cols-3 gap-x-2 gap-y-3 px-3">
            {shown.map((e) => (
              <li key={e.id} data-id={e.id} className="min-w-0">
                <button type="button" className={cn('w-full rounded-[10px] text-left', e.id === revealId && 'bg-selected')} onClick={() => tap(e)}>
                  <Tile entry={e} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Card className="mx-3">
            <ul>
              {shown.map((e) => (
                <li key={e.id} data-id={e.id} className="border-b border-row-line last:border-b-0">
                  <button type="button" className={cn(rowClass, 'min-h-[60px] py-2', e.id === revealId && 'bg-selected')} onClick={() => tap(e)}>
                    {album && isAudio(e) ? <TrackRow entry={e} /> : <FileRow entry={e} />}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {details && (
        <PhoneDetails
          entry={details}
          disc={disc}
          siblings={rows}
          onClose={() => setDetailsId(null)}
          onSelect={setDetailsId}
          onOpenCopy={(c) => {
            setDetailsId(null)
            onOpenCopy(c)
          }}
        />
      )}
    </div>
  )
}

const FileRow = ({ entry: e }: { entry: Entry }) => (
  <>
    <KindBadge entry={e} size={36} />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] font-medium">{e.name}</span>
      <span className="block truncate text-[13px] text-muted-foreground tabular-nums">{rowLine(e)}</span>
    </span>
    {(e.is_dir || e.is_archive) && <Chevron />}
  </>
)

const TrackRow = ({ entry: e }: { entry: Entry }) => (
  <>
    <span className="w-6 text-right text-muted-foreground tabular-nums">{e.meta?.track ?? ''}</span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[15px] font-medium">{trackTitle(e)}</span>
      {trackTitle(e) !== e.name && <span className="block truncate font-mono text-xs text-muted-foreground">{e.name}</span>}
    </span>
    <span className="tabular-nums">{e.meta?.duration ? formatDuration(e.meta.duration) : ''}</span>
  </>
)

const Tile = ({ entry: e }: { entry: Entry }) => (
  <>
    <span className="relative block aspect-[4/3] overflow-hidden rounded-[10px] bg-secondary">
      {e.thumb ? (
        <Thumb entry={e} className="size-full rounded-none" />
      ) : (
        <span className="flex size-full items-center justify-center">
          <KindBadge entry={e} size={40} />
        </span>
      )}
      {kindGroup(e) === 'video' && !!e.meta?.duration && (
        <span className="absolute right-1 bottom-1 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
          <Play className="size-2.5 fill-white" /> {formatDuration(e.meta.duration)}
        </span>
      )}
    </span>
    <span className="mt-1 block truncate px-0.5 text-[13px] font-medium">{e.name}</span>
    <span className="block truncate px-0.5 text-[11px] tracking-tight text-muted-foreground tabular-nums">
      {e.is_dir ? rowLine(e) : [tileDate(e.taken ?? e.modified), formatBytes(e.size)].filter(Boolean).join(' · ')}
    </span>
  </>
)

// Albums as two columns of covers, one group per artist.
function Shelf({ albums, shown, onOpen }: { albums: Album[]; shown: number; onOpen: (album: Album) => void }) {
  const groups: { artist: string; albums: Album[] }[] = []
  for (const a of albums.slice(0, shown)) {
    const artist = a.artist ?? NOT_IN_ALBUM
    if (groups.at(-1)?.artist !== artist) groups.push({ artist, albums: [] })
    groups.at(-1)!.albums.push(a)
  }
  return (
    <div className="flex flex-col gap-6 px-4">
      {groups.map((g) => (
        <section key={g.artist} aria-label={g.artist}>
          <h2 className="mb-2 flex items-baseline gap-2">
            <span className="text-base font-semibold">{g.artist}</span>
            {g.artist !== NOT_IN_ALBUM && (
              <span className="text-[13px] text-muted-foreground">
                {plural(albums.filter((a) => a.artist === g.artist).length, 'album')}
              </span>
            )}
          </h2>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4">
            {g.albums.map((a) => (
              <button key={albumKey(a)} type="button" className="min-w-0 text-left" onClick={() => onOpen(a)}>
                <CoverTile album={a.album ?? NOT_IN_ALBUM} cover={a.cover && { ...a.cover, name: '', is_dir: false }} />
                <span className="mt-2 block truncate text-[15px] font-medium">{a.album ?? NOT_IN_ALBUM}</span>
                <span className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground tabular-nums">
                  <span className="truncate">{[plural(a.tracks, 'track'), a.duration ? formatDuration(a.duration) : ''].filter(Boolean).join(' · ')}</span>
                  <FormatBadge formats={a.formats} />
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
