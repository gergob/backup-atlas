import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Disc, DiscPage, PlanSummary } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { type CaseKind, fitList, fullPath } from '@/lib/suggestedDisc'
import { cn } from '@/lib/utils'

type Props = { plan: PlanSummary; source: Disc; data: DiscPage }

const COMPACT_LINES = 31 // in each column of a CD back in two columns

// The inserts of a disc case, cut along their outline and folded along the dashed lines. Only seen when
// printing, instead of the app (see index.css). A CD case takes a square front and a back with two
// spines; a DVD case one cover around it: back, spine, front.
export function CaseInsert({ kind, ...props }: Props & { kind: CaseKind }) {
  const [now] = useState(() => Date.now())
  const { data } = props
  return createPortal(
    kind !== 'dvd' ? (
      <div className="print-insert" aria-hidden="true">
        <div className="insert-piece h-[120mm] w-[120mm] flex-col p-[6mm]">
          <Front {...props} now={now} lines={12} />
        </div>
        <div className="insert-piece h-[118mm] w-[151mm]">
          <Spine data={data} className="w-[6.5mm] rotate-180 border-l text-[8pt]" /* turned, so its left is the fold */ />
          <div className="flex min-w-0 flex-1 flex-col p-[5mm]">
            {kind === 'cd' ? <Back {...props} lines={19} /> : <Back {...props} lines={COMPACT_LINES * 2} columns />}
          </div>
          <Spine data={data} className="w-[6.5mm] border-l text-[8pt]" />
        </div>
      </div>
    ) : (
      <div className="print-insert print-wrap" aria-hidden="true">
        <div className="insert-piece h-[183mm] w-[273mm]">
          <div className="flex w-[129.5mm] flex-col p-[8mm]">
            <Back {...props} lines={36} />
          </div>
          <Spine data={data} className="w-[14mm] border-x text-[13pt]" />
          <div className="flex w-[129.5mm] flex-col p-[8mm]">
            <Front {...props} now={now} lines={26} />
          </div>
        </div>
      </div>
    ),
    document.body,
  )
}

// The label, the sets, and the day it was printed.
function Front({ plan, source, data, now, lines }: Props & { now: number; lines: number }) {
  const { shown, more } = fitList(data.parts, lines)
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 text-3xl font-bold break-words">{data.label}</span>
        <span className="shrink-0 text-sm">Disc {data.number}</span>
      </div>
      <div className="mt-1 border-b border-black pb-2 text-xs">
        {plan.name} · {source.name}
      </div>
      <ul className="mt-2 grid min-h-0 gap-0.5 overflow-hidden text-sm">
        {shown.map((p) => (
          <li key={p.path} className="flex justify-between gap-4">
            <span className="truncate">
              {p.name}
              {!p.whole && ' (part)'}
            </span>
            <span className="shrink-0 tabular-nums">{formatBytes(p.bytes)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <div className="mt-0.5 shrink-0 text-sm">and {plural(more, 'smaller set')}</div>}
      <div className="mt-auto flex shrink-0 justify-between pt-2 text-xs">
        <span>{formatDay(now)}</span>
        <span>
          {plural(data.files, 'file')} · {formatBytes(data.bytes)}
        </span>
      </div>
    </>
  )
}

// Every folder on the disc, where it was on the source, and the scan the list comes from.
// In two columns, with smaller text, more of them fit.
function Back({ source, data, lines, columns = false }: Props & { lines: number; columns?: boolean }) {
  const { shown, more } = fitList(data.rows, lines)
  const text = columns ? 'text-[6.5pt] leading-[2.9mm]' : 'text-[8.5pt]'
  return (
    <>
      <div className="border-b border-black pb-1.5 text-sm font-semibold">What’s on {data.label}</div>
      <ul className={cn('mt-1.5 min-h-0 overflow-hidden', columns ? 'columns-2 gap-x-[5mm]' : 'grid gap-px', text)}>
        {shown.map((r) => (
          <li key={`${r.set}\n${r.path}`} className="flex break-inside-avoid justify-between gap-2">
            <span className="truncate">
              {fullPath(data.prefix, r.path)}
              {r.list && ` (${plural(r.files, 'file')})`}
            </span>
            <span className="shrink-0 tabular-nums">{formatBytes(r.bytes)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <div className={cn('mt-px shrink-0', text)}>and {plural(more, 'more folder')}</div>}
      <div className="mt-auto flex shrink-0 justify-between gap-3 pt-2 text-[8pt]">
        <span className="truncate">
          {source.name}, scanned {formatDay(scannedAt(source))}
        </span>
        <span className="shrink-0">{plural(data.files, 'file')}</span>
      </div>
    </>
  )
}

// The label along the edge of the case.
function Spine({ data, className }: { data: DiscPage; className: string }) {
  return (
    <div className={cn('insert-spine', className)}>
      <span className="min-h-0 truncate font-bold">{data.label}</span>
      <span className="shrink-0">Disc {data.number}</span>
    </div>
  )
}
