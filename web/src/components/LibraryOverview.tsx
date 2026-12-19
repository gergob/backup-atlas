import { AddDiscIcon, CatalogBackupIcon } from '@/components/icons'
import { DiscGlyph, Meter } from '@/components/Glyphs'
import { Button } from '@/components/ui/button'
import { OffsiteLabel } from '@/components/PlanDiscs'
import type { Disc, PlanDisc, PlanSummary } from '@/lib/api'
import { countSources, discHue, discMedia, isFolderSource } from '@/lib/discs'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'

// The main area when no disc is open: totals and a grid of disc cards.
export function LibraryOverview({
  discs,
  plans,
  onOpen,
  onAdd,
  onImport,
}: {
  discs: Disc[]
  plans: Map<number, { plan: PlanSummary; disc: PlanDisc }> // the backup plan a disc is in, by disc id
  onOpen: (disc: Disc) => void
  onAdd: () => void
  onImport: () => void
}) {
  if (discs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="flex w-full max-w-[460px] flex-col items-center gap-4 rounded-[14px] border bg-card px-9 py-9 text-center">
          <span className="flex size-[52px] items-center justify-center rounded-full bg-selected">
            <span className="size-4 rounded-full border-[3px] border-primary" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold tracking-[-0.02em]">No discs yet</h1>
            <p className="mt-1.5 text-muted-foreground">
              Scan your first Blu-ray to start the catalog, or bring back a catalog you backed up.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button className="h-10 rounded-[10px] px-4 font-semibold" onClick={onAdd}>
              <AddDiscIcon /> Add your first disc
            </Button>
            <Button variant="outline" className="h-10 rounded-[10px] px-4" onClick={onImport}>
              <CatalogBackupIcon /> Import a catalog
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Takes a .db file made with Back up. Older backups are upgraded on import.</p>
        </div>
      </div>
    )
  }

  const files = discs.reduce((n, d) => n + d.file_count, 0)
  const bytes = discs.reduce((n, d) => n + d.total_bytes, 0)
  return (
    <div className="min-h-0 flex-1 overflow-auto px-6 pt-5 pb-8">
      <h1 className="text-[26px] font-bold tracking-[-0.02em]">Library</h1>
      <p className="mt-1.5 text-muted-foreground">
        {countSources(discs)} · {plural(files, 'file')} · {formatBytes(bytes)}
      </p>
      <ul className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {discs.map((disc) => {
          const media = discMedia(disc)
          const inPlan = plans.get(disc.id)
          return (
            <li key={disc.id}>
              <button
                type="button"
                className="flex w-full flex-col gap-3 rounded-[14px] border bg-card p-4 text-left transition-shadow hover:border-input hover:shadow-[0_1px_3px_rgba(24,24,27,0.08)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => onOpen(disc)}
              >
                <div className="flex items-center gap-3">
                  <DiscGlyph id={disc.id} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{disc.name}</div>
                    <div className="text-xs text-muted-foreground">scanned {formatDay(scannedAt(disc))}</div>
                  </div>
                </div>
                <div className="flex justify-between text-[13px]">
                  <span>{plural(disc.file_count, 'file')}</span>
                  <span className="font-medium tabular-nums">{formatBytes(disc.total_bytes)}</span>
                </div>
                {media ? (
                  <div>
                    <Meter percent={media.percent} color={discHue(disc.id)} />
                    <div className="mt-1 text-[11px] text-muted-foreground">{media.caption}</div>
                  </div>
                ) : isFolderSource(disc) ? null : (
                  <div className="text-[11px] text-muted-foreground">Larger than any Blu-ray</div>
                )}
                {inPlan && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 flex-1 truncate">{inPlan.plan.name}</span> <OffsiteLabel disc={inPlan.disc} />
                  </div>
                )}
                {disc.notes && <p className="line-clamp-2 text-xs text-muted-foreground">{disc.notes}</p>}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
