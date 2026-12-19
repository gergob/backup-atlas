import { CatalogBackupIcon, FindOnDiscIcon } from '@/components/icons'
import { DiscGlyph, Logo, Meter } from '@/components/Glyphs'
import { Chevron, Label, TopBar } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import type { Disc } from '@/lib/api'
import { countSources, discHue, discMedia, isFolderSource } from '@/lib/discs'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { useKeptList } from '@/lib/usePhone'

const brand = (
  <span className="flex items-center gap-2.5 font-bold tracking-[-0.01em]">
    <Logo /> Backup Atlas
  </span>
)

// The Library tab: the search field, then a card per disc or folder source.
export function PhoneLibrary({ discs, placeholder, onSearch, onOpen, onImport }: {
  discs: Disc[]
  placeholder: string
  onSearch: () => void
  onOpen: (disc: Disc) => void
  onImport: () => void
}) {
  const list = useKeptList('library', discs.length)
  if (!discs.length) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={brand} />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-7 text-center">
          <span className="flex size-[84px] items-center justify-center rounded-full bg-selected">
            <span className="size-6 rounded-full border-4 border-primary" />
          </span>
          <h1 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">No discs yet</h1>
          <p className="text-[15px] text-muted-foreground">
            Add your first disc from a computer with the disc in the drive. If you have a catalog backup, you can import it here.
          </p>
          <Button className="mt-3 h-12 w-full rounded-[10px] text-[15px] font-semibold" onClick={onImport}>
            <CatalogBackupIcon /> Import a catalog
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="shrink-0 border-b bg-card px-4 pb-3">
        <h1 className="flex h-14 items-center text-[17px]">{brand}</h1>
        <button
          type="button"
          className="flex h-[46px] w-full items-center gap-2.5 rounded-[10px] border border-input bg-background px-3 text-left text-base text-muted-foreground"
          onClick={onSearch}
        >
          <FindOnDiscIcon className="size-[18px] shrink-0" /> <span className="truncate">{placeholder}</span>
        </button>
      </header>
      <div ref={list.ref} onScroll={list.onScroll} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3.5">
        <Label
          side={
            <span>
              {countSources(discs)} · {formatBytes(discs.reduce((n, d) => n + d.total_bytes, 0))}
            </span>
          }
        >
          Library
        </Label>
        {discs.map((disc) => {
          const media = discMedia(disc)
          return (
            <button
              key={disc.id}
              type="button"
              className="flex shrink-0 items-center gap-3 rounded-[14px] border bg-card px-3 py-3 text-left active:bg-accent"
              onClick={() => onOpen(disc)}
            >
              <DiscGlyph id={disc.id} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{disc.name}</span>
                <span className="block text-[13px] text-muted-foreground tabular-nums">
                  {plural(disc.file_count, 'file')} · {formatBytes(disc.total_bytes)}
                </span>
                {media && <Meter percent={media.percent} color={discHue(disc.id)} className="my-1.5" />}
                <span className="block text-xs text-muted-foreground">
                  {media?.caption ?? `${isFolderSource(disc) ? 'NAS folder · ' : ''}scanned ${formatDay(scannedAt(disc))}`}
                </span>
              </span>
              <Chevron />
            </button>
          )
        })}
        <p className="px-1.5 pt-1 text-[13px] text-muted-foreground">
          To add or rescan a disc, open Backup Atlas on a computer with the disc in the drive.
        </p>
      </div>
    </div>
  )
}
