import { useEffect, useState } from 'react'
import { ArrowRight, Check, ChevronDown, Copy, Loader2 } from 'lucide-react'
import { DiscGlyph, FolderIcon, KindBadge, Meter } from '@/components/Glyphs'
import { Card, Chevron, Label, rowClass, Segments, TopBar } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { api, type CopiesSummary, type CopyGroup, type Disc, type SearchResult, type SingleFolder } from '@/lib/api'
import { copyText } from '@/lib/clipboard'
import { discHue } from '@/lib/discs'
import { KIND_LABELS, type Kind } from '@/lib/filters'
import { displayFolder, formatBytes, plural } from '@/lib/format'
import type { CopiesTab } from '@/lib/route'
import { useKeptList, usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

const DL50 = 50e9

// Which files are backed up on more than one disc, and which exist on one disc only. A file is
// the same on two discs when its name and size match.
export function BackupCopies({
  discs,
  summary,
  tab,
  onTab,
  onLibrary,
  onOpenEntry,
  onOpenFolder,
}: {
  discs: Disc[]
  summary: CopiesSummary | null
  tab: CopiesTab
  onTab: (tab: CopiesTab) => void
  onLibrary: () => void // on a phone: back
  onOpenEntry: (entry: SearchResult) => void
  onOpenFolder: (discId: number, folderId: number) => void
}) {
  const phone = usePhone()
  const [loaded, setLoaded] = useState<CopiesTab | null>(null) // the tab whose files are on screen
  const list = useKeptList(`copies:${tab}`, loaded === tab ? 1 : 0)
  const fileTotal = discs.reduce((n, d) => n + d.file_count + d.archive_file_count, 0)
  const page = summary && (tab === 'several' ? (
    <Several discs={discs} summary={summary} onOpenEntry={onOpenEntry} onLoaded={setLoaded} />
  ) : (
    <Single discs={discs} summary={summary} onOpenFolder={onOpenFolder} onLoaded={setLoaded} />
  ))
  if (phone) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={<h1>Backup copies</h1>} onBack={onLibrary} />
        <div key={tab} ref={list.ref} onScroll={list.onScroll} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
          <Segments label="Show files" value={tab} options={[['several', 'On several discs'], ['single', 'Only on one disc']]} onChange={onTab} />
          {page ?? <Loader2 className="mx-auto mt-8 size-5 animate-spin text-muted-foreground" />}
        </div>
      </div>
    )
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-6 pt-5 pb-8">
        <nav aria-label="Path" className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <button type="button" className="hover:text-foreground hover:underline" onClick={onLibrary}>
            Library
          </button>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-foreground" aria-current="page">
            Backup copies
          </span>
        </nav>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.02em]">Backup copies</h1>
            <p className="mt-1.5 text-muted-foreground">
              {tab === 'several' || !summary
                ? `Files are the same when name and size match · ZIP contents included · ${plural(fileTotal, 'file')} on ${plural(discs.length, 'disc')}`
                : `${plural(summary.single_files, 'file')} ${summary.single_files === 1 ? 'has' : 'have'} no copy on another disc · ${formatBytes(summary.single_bytes)} · if one of these discs fails, they are gone`}
            </p>
          </div>
          <div role="tablist" className="flex rounded-[10px] bg-muted p-1 text-[15px]">
            {([
              ['several', 'On several discs', summary?.copy_files],
              ['single', 'Only on one disc', summary?.single_files],
            ] as const).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={cn(
                  'flex items-center gap-2 rounded-lg px-3.5 py-1.5',
                  tab === key ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
                onClick={() => onTab(key)}
              >
                {label}
                {count !== undefined && <span className="text-xs font-normal text-muted-foreground tabular-nums">{count.toLocaleString()}</span>}
              </button>
            ))}
          </div>
        </div>
        {!summary ? (
          <div className="flex justify-center py-16">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          page
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, sub, children }: { label: string; value: string; sub: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-[14px] border bg-card px-4 py-3.5">
      <div className="text-[13px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-[22px] font-bold tracking-[-0.01em] tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground">{sub}</div>
      {children}
    </div>
  )
}

function Pick<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  const current = options.find(([v]) => v === value)?.[1]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-9 shrink-0 rounded-[10px] bg-card max-sm:h-11">
          {label ? `${label}: ` : ''}
          {current} <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup value={String(value)} onValueChange={(v) => onChange(options.find(([o]) => String(o) === v)![0])}>
          {options.map(([v, text]) => (
            <DropdownMenuRadioItem key={String(v)} value={String(v)} className="max-sm:h-11 max-sm:text-[15px]">
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const KIND_OPTIONS: [string, string][] = [
  ['', 'All'],
  ...(['photo', 'video', 'audio', 'document', 'archive'] as Kind[]).map((k): [string, string] => [k, KIND_LABELS[k]]),
]

function Several({ discs, summary, onOpenEntry, onLoaded }: {
  discs: Disc[]
  summary: CopiesSummary
  onOpenEntry: (e: SearchResult) => void
  onLoaded: (tab: CopiesTab) => void
}) {
  const phone = usePhone()
  const [kind, setKind] = useState('')
  const [disc, setDisc] = useState(0)
  const [minCopies, setMinCopies] = useState(2)
  const [sort, setSort] = useState('size')
  // Results are kept with the query they answer, so a changed filter shows as loading.
  const queryKey = JSON.stringify([kind, disc, minCopies, sort, summary])
  const [result, setResult] = useState<{
    key: string
    page?: { groups: CopyGroup[]; total: number; hasMore: boolean }
    error?: string
    more?: boolean
  } | null>(null)
  const opts = { kind, disc, minCopies, sort }

  useEffect(() => {
    let stale = false
    api.copyGroups({ kind, disc, minCopies, sort }).then(
      (r) => !stale && setResult({ key: queryKey, page: { groups: r.groups, total: r.total, hasMore: r.has_more } }),
      (e: Error) => !stale && setResult({ key: queryKey, error: e.message }),
    )
    return () => {
      stale = true
    }
  }, [kind, disc, minCopies, sort, queryKey])
  const current = result?.key === queryKey ? result : null
  const page = current?.page ?? null
  const error = current?.error ?? null
  const loading = !current || !!current.more
  useEffect(() => {
    if (page) onLoaded('several')
  }, [page, onLoaded])

  function more() {
    if (!page) return
    const key = queryKey
    setResult({ key, page, more: true })
    api.copyGroups({ ...opts, offset: page.groups.length }).then(
      (r) => setResult({ key, page: { groups: [...page.groups, ...r.groups], total: r.total, hasMore: r.has_more } }),
      (e: Error) => setResult({ key, page, error: e.message }),
    )
  }

  const share = summary.total_bytes ? Math.round((summary.covered_bytes / summary.total_bytes) * 100) : 0
  const picks = (
    <>
      <Pick label="Kind" value={kind} options={KIND_OPTIONS} onChange={setKind} />
      <Pick label="Disc" value={disc} options={[[0, 'All discs'], ...discs.map((d): [number, string] => [d.id, d.name])]} onChange={setDisc} />
      <Pick label="Copies" value={minCopies} options={[[2, '2 or more'], [3, '3 or more']]} onChange={setMinCopies} />
    </>
  )
  const sortPick = <Pick label="" value={sort} options={[['size', 'Largest first'], ['name', 'Name'], ['copies', 'Most copies']]} onChange={setSort} />
  const footer = (
    <div className="flex shrink-0 justify-center text-sm text-muted-foreground">
      {error ? (
        <span className="text-destructive">{error}</span>
      ) : loading ? (
        <Loader2 className="size-5 animate-spin" />
      ) : page?.hasMore ? (
        <Button variant="outline" className="max-sm:h-11 max-sm:w-full max-sm:rounded-[10px]" onClick={more}>
          Show more ({(page.total - page.groups.length).toLocaleString()} left)
        </Button>
      ) : page && page.groups.length === 0 ? (
        <p className="py-8">
          {kind || disc || minCopies > 2 ? 'No files match these filters.' : 'No file is on more than one disc yet.'}
        </p>
      ) : null}
    </div>
  )
  if (phone) {
    return (
      <>
        <p className="px-1 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{plural(summary.copy_files, 'file')}</strong> {summary.copy_files === 1 ? 'has' : 'have'} a
          second copy ({formatBytes(summary.copy_bytes)}). {share}% of the catalog by size is on two discs or more.
        </p>
        <div className="no-scrollbar -mx-3 flex shrink-0 gap-2 overflow-x-auto px-3">
          {sortPick}
          {picks}
        </div>
        {page?.groups.map((g) => (
          <Card key={`${g.size}/${g.name}`}>
            <div className="border-b border-divider px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                <KindBadge entry={{ name: g.name, is_dir: false }} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold">{g.name}</div>
                  <div className="text-[13px] text-muted-foreground tabular-nums">{formatBytes(g.size)}</div>
                </div>
                <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', g.copies >= 3 ? 'bg-selected text-selected-foreground' : 'bg-muted text-foreground/75')}>
                  {g.copies} copies
                </span>
              </div>
              {g.in_zip && (
                <p className="mt-1.5 text-[13px] text-[#8A4B08] dark:text-amber-300">
                  {g.entries.filter((e) => e.archive_id).length > 1 ? 'Some copies are inside a ZIP' : 'One copy is inside a ZIP'}
                </p>
              )}
            </div>
            {g.entries.map((e) => (
              <button key={e.id} type="button" className={cn(rowClass, 'min-h-12 gap-2.5 border-b-0 py-1')} onClick={() => onOpenEntry(e)}>
                <DiscGlyph id={e.disc_id} size={20} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{e.disc_name}</span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">{displayFolder(e)}</span>
                </span>
                <Chevron />
              </button>
            ))}
          </Card>
        ))}
        {footer}
      </>
    )
  }
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat
          label="Have a second copy"
          value={plural(summary.copy_files, 'file')}
          sub={`${plural(summary.copies, 'copy', 'copies')} · ${formatBytes(summary.copy_bytes)}`}
        />
        <Stat
          label="Only on one disc"
          value={plural(summary.single_files, 'file')}
          sub={`${formatBytes(summary.single_bytes)} · would fit on ${Math.max(1, Math.ceil(summary.single_bytes / DL50))} BD-R DL 50 GB`}
        />
        <Stat label="Backed up twice or more" value={`${share}%`} sub={`of ${formatBytes(summary.total_bytes)} in the catalog`}>
          <Meter percent={share} className="mt-2.5 h-1.5" />
        </Stat>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {picks}
        <span className="ml-auto text-[13px] text-muted-foreground">Sorted by</span>
        {sortPick}
      </div>

      {page && page.groups.length > 0 && (
        <ul className="overflow-hidden rounded-[14px] border bg-card">
          {page.groups.map((g) => (
            <li key={`${g.size}/${g.name}`} className="flex gap-3.5 border-b border-row-line px-4 py-3.5 last:border-b-0 hover:bg-background/40">
              <KindBadge entry={{ name: g.name, is_dir: false }} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold">{g.name}</span>
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-xs font-medium',
                      g.copies >= 3 ? 'bg-selected text-selected-foreground' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {g.copies} copies
                  </span>
                  {g.in_zip && (
                    <span className="rounded-md bg-[#FDF1DC] px-1.5 py-0.5 text-xs font-medium text-[#8A4B08] dark:bg-amber-400/15 dark:text-amber-300">
                      {g.entries.filter((e) => e.archive_id).length > 1 ? 'some copies are inside a ZIP' : 'one copy is inside a ZIP'}
                    </span>
                  )}
                  <span className="ml-auto font-semibold tabular-nums">{formatBytes(g.size)}</span>
                </div>
                <ul className="mt-1.5 flex flex-col">
                  {g.entries.map((e) => (
                    <li key={e.id} className="flex items-center gap-2.5 py-1 text-sm">
                      <DiscGlyph id={e.disc_id} size={18} />
                      <span className="w-36 shrink-0 truncate">{e.disc_name}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={displayFolder(e)}>
                        {displayFolder(e)}
                      </span>
                      <OpenLink onClick={() => onOpenEntry(e)}>Open folder</OpenLink>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          ))}
        </ul>
      )}
      {footer}
    </>
  )
}

const OpenLink = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button
    type="button"
    className="flex shrink-0 items-center gap-1 rounded-md px-1 text-[13px] font-medium whitespace-nowrap text-primary hover:text-primary-hover hover:underline"
    onClick={onClick}
  >
    {children} <ArrowRight className="size-3.5" />
  </button>
)

function Single({
  discs,
  summary,
  onOpenFolder,
  onLoaded,
}: {
  discs: Disc[]
  summary: CopiesSummary
  onOpenFolder: (discId: number, folderId: number) => void
  onLoaded: (tab: CopiesTab) => void
}) {
  const phone = usePhone()
  const [disc, setDisc] = useState(0)
  const queryKey = JSON.stringify([disc, summary])
  const [result, setResult] = useState<{ key: string; page: { folders: SingleFolder[]; total: number; hasMore: boolean } } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'busy' | 'done' | null>(null)
  const byId = new Map(discs.map((d) => [d.id, d]))

  useEffect(() => {
    let stale = false
    api.singleFolders(disc || undefined).then(
      (r) => !stale && setResult({ key: queryKey, page: { folders: r.folders, total: r.total, hasMore: r.has_more } }),
      (e: Error) => !stale && setError(e.message),
    )
    return () => {
      stale = true
    }
  }, [disc, queryKey])
  const page = result?.key === queryKey ? result.page : null
  useEffect(() => {
    if (page) onLoaded('single')
  }, [page, onLoaded])

  async function copyList() {
    setCopied('busy')
    try {
      const text = await api.singlePaths(disc || undefined)
      if (await copyText(text)) {
        setCopied('done')
        setTimeout(() => setCopied(null), 1500)
      } else setCopied(null)
    } catch (e) {
      setError((e as Error).message)
      setCopied(null)
    }
  }

  const cards = discs.map((d) => ({ disc: d, cov: summary.discs.find((c) => c.disc_id === d.id) })).filter((c) => c.cov && c.cov.files)
  const discPick = <Pick label="Disc" value={disc} options={[[0, 'All discs'], ...discs.map((d): [number, string] => [d.id, d.name])]} onChange={setDisc} />
  const copyButton = (
    <Button variant="outline" className="h-9 shrink-0 rounded-[10px] bg-card max-sm:h-12 max-sm:text-[15px]" onClick={copyList} disabled={copied === 'busy'}>
      {copied === 'done' ? <Check /> : copied === 'busy' ? <Loader2 className="animate-spin" /> : <Copy />}
      {copied === 'done' ? 'Copied' : 'Copy file list'}
    </Button>
  )
  if (phone) {
    return (
      <>
        <p className="px-1 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{plural(summary.single_files, 'file')}</strong>{' '}
          {summary.single_files === 1 ? 'is' : 'are'} on only one disc ({formatBytes(summary.single_bytes)}). They would fill{' '}
          {Math.max(1, Math.ceil(summary.single_bytes / DL50))} BD-R DL 50 GB.
        </p>
        {cards.map(({ disc: d, cov }) => {
          const pct = Math.round((cov!.single_files / cov!.files) * 100)
          return (
            <Card key={d.id} className="px-3 py-3">
              <div className="flex items-center gap-2.5">
                <DiscGlyph id={d.id} size={20} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{d.name}</span>
                <span className="text-[15px] font-bold tabular-nums">{pct}%</span>
              </div>
              <Meter percent={pct} color={discHue(d.id)} className="my-2" />
              <div className="text-[13px] text-muted-foreground tabular-nums">
                {cov!.single_files.toLocaleString()} of {plural(cov!.files, 'file')} only here · {formatBytes(cov!.single_bytes)}
              </div>
            </Card>
          )
        })}
        <div className="pt-1">
          <Label>Folders with no second copy</Label>
        </div>
        <div className="flex shrink-0">{discPick}</div>
        {page && page.folders.length > 0 && (
          <Card>
            {page.folders.map((f) => (
              <button key={f.id} type="button" className={cn(rowClass, 'min-h-[60px] py-2')} onClick={() => onOpenFolder(f.disc_id, f.id)}>
                <KindBadge entry={{ name: f.path, is_dir: true }} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-[13px]">/{f.path}</span>
                  <span className="block truncate text-[13px] text-muted-foreground tabular-nums">
                    {byId.get(f.disc_id)?.name} · {plural(f.files, 'file')} · {formatBytes(f.bytes)}
                  </span>
                </span>
                <Chevron />
              </button>
            ))}
          </Card>
        )}
        {page?.hasMore && (
          <p className="text-center text-xs text-muted-foreground">
            Showing the largest {page.folders.length} of {page.total.toLocaleString()} folders.
          </p>
        )}
        {page && !page.folders.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">Every folder has at least one file with a copy on another disc.</p>
        )}
        {!page && !error && <Loader2 className="mx-auto size-5 shrink-0 animate-spin text-muted-foreground" />}
        {copyButton}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </>
    )
  }
  return (
    <>
      <h2 className="-mb-1 text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Share of each disc with no second copy</h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-4">
        {cards.map(({ disc: d, cov }) => {
          const pct = Math.round((cov!.single_files / cov!.files) * 100)
          return (
            <div key={d.id} className="rounded-[14px] border bg-card px-4 py-3.5">
              <div className="flex items-center gap-2">
                <DiscGlyph id={d.id} size={20} />
                <span className="truncate font-semibold">{d.name}</span>
              </div>
              <div className="mt-1 text-[22px] font-bold tabular-nums">{pct}%</div>
              <div className="text-xs text-muted-foreground">
                {cov!.single_files.toLocaleString()} of {plural(cov!.files, 'file')} only here · {formatBytes(cov!.single_bytes)}
              </div>
              <Meter percent={pct} color={discHue(d.id)} className="mt-2.5 h-1.5" />
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Folders with no second copy</h2>
        <span className="text-[13px] text-muted-foreground">largest first</span>
        <div className="ml-auto flex gap-2">
          {discPick}
          {copyButton}
        </div>
      </div>
      <div className="overflow-hidden rounded-[14px] border bg-card">
        <table className="w-full table-fixed text-sm">
          <colgroup>
            <col className="w-16" />
            <col />
            <col className="hidden w-48 md:table-column" />
            <col className="w-32" />
            <col className="w-24" />
            <col className="w-32" />
          </colgroup>
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-divider">
              <th className="py-2.5 pl-4 text-left font-medium" colSpan={2}>Folder</th>
              <th className="hidden px-3 text-left font-medium md:table-cell">Disc</th>
              <th className="px-3 text-right font-medium">Files only here</th>
              <th className="px-3 text-right font-medium">Size ↓</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {page?.folders.map((f) => {
              const d = byId.get(f.disc_id)
              return (
                <tr key={f.id} className="border-b border-row-line last:border-b-0 hover:bg-background/60">
                  <td className="py-2.5 pl-4">
                    <span className="flex size-[30px] items-center justify-center rounded-lg bg-[#FCF3D4] dark:bg-yellow-400/15">
                      <FolderIcon />
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="truncate font-mono text-[13px]" title={`/${f.path}`}>/{f.path}</div>
                    <div className="truncate text-xs text-muted-foreground">{f.kinds}</div>
                  </td>
                  <td className="hidden px-3 md:table-cell">
                    <span className="flex items-center gap-2">
                      <DiscGlyph id={f.disc_id} size={18} />
                      <span className="truncate">{d?.name}</span>
                    </span>
                  </td>
                  <td className="px-3 text-right tabular-nums">{f.files.toLocaleString()}</td>
                  <td className="px-3 text-right font-medium whitespace-nowrap tabular-nums">{formatBytes(f.bytes)}</td>
                  <td className="pr-4 text-right">
                    <OpenLink onClick={() => onOpenFolder(f.disc_id, f.id)}>Show files</OpenLink>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!page && !error && (
          <div className="flex justify-center py-8">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {page && page.folders.length === 0 && (
          <p className="py-8 text-center text-sm text-muted-foreground">Every folder has at least one file with a copy on another disc.</p>
        )}
        {page?.hasMore && (
          <p className="border-t border-row-line py-2.5 text-center text-xs text-muted-foreground">
            Showing the largest {page.folders.length} of {page.total.toLocaleString()} folders.
          </p>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </>
  )
}
