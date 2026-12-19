import { useEffect, useState } from 'react'
import { Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { FolderIcon } from '@/components/Glyphs'
import { Card, PageHeader, RulesCard, SkipCard } from '@/components/PlanParts'
import { RuleDialog } from '@/components/RuleDialog'
import { Button } from '@/components/ui/button'
import { api, type Disc, type PlanSummary, type Rule, type SetsReport, type WaitingSet } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { addSkip, FIRST_RULE, moveItem, setPath, waitingHint } from '@/lib/plans'

const WAITING_PAGE = 50

// Which folders belong together: a plan's rules, what it always skips, and the new folders that
// wait to be added or skipped. Render with key={plan.id}.
export function BackupSets({
  plan,
  source,
  onChanged,
  onError,
  onLibrary,
  onRescan,
}: {
  plan: PlanSummary // a new object after every change to the catalog or the plans
  source: Disc
  onChanged: () => Promise<boolean> // fetches the plans again; false when that failed
  onError: (message: string) => void
  onLibrary: () => void
  onRescan: () => void
}) {
  const [report, setReport] = useState<SetsReport | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  // The plan changed but couldn't be fetched again. Nothing more is changed until it is: Always skip
  // is saved as a whole list, so an old one would undo what was just skipped.
  const [stale, setStale] = useState(false)
  const busy = changing || stale
  const [editing, setEditing] = useState<Rule | 'new' | null>(null)
  const [limit, setLimit] = useState(WAITING_PAGE)

  useEffect(() => {
    const controller = new AbortController()
    api.planSets(plan.id, controller.signal).then(
      (r) => {
        setReport(r)
        setFailed(null)
      },
      (e: Error) => !controller.signal.aborted && setFailed(e.message),
    )
    return () => controller.abort()
  }, [plan])

  const refresh = async () => setStale(!(await onChanged()))

  async function change(action: () => Promise<unknown>) {
    setChanging(true)
    try {
      await action()
      await refresh()
    } catch (e) {
      onError(`Couldn't change the plan: ${(e as Error).message}`)
    } finally {
      setChanging(false)
    }
  }
  const decide = (path: string, more: { name?: string; state?: 'active' | 'closed' | 'skipped' }) =>
    change(async () => setReport(await api.decideSet(plan.id, { path, ...more })))
  const saveSkip = (skip: string[]) => change(() => api.updatePlan(plan.id, { skip }))

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-6 pt-5 pb-8">
        <PageHeader
          page="Backup sets"
          title="Backup sets"
          text={
            <>
              A set is one logical group: a project, a person’s files, the ebooks.
              <br />
              {plan.name} · {source.name}, scanned {formatDay(scannedAt(source))}
              {report && ` · ${plural(report.sets.length, 'set')}, ${formatBytes(report.sets.reduce((n, s) => n + s.bytes, 0))}`}
            </>
          }
          onLibrary={onLibrary}
        >
          <Button variant="outline" onClick={onRescan}>
            <RefreshCw /> Rescan folder
          </Button>
        </PageHeader>

        {stale && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[10px] border border-destructive/40 px-3.5 py-2.5 text-sm">
            <span className="flex-1">Your change was saved, but the plan couldn’t be loaded again.</span>
            <Button variant="outline" size="sm" onClick={refresh}>
              Try again
            </Button>
          </div>
        )}
        {failed && <p className="text-sm text-destructive">Couldn’t work out the sets: {failed}</p>}
        {!report && !failed && <Loader2 className="mx-auto my-16 size-5 animate-spin text-muted-foreground" />}
        {report && (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <Card className="lg:order-2">
              <div className="flex items-center gap-2 px-4 py-3">
                {report.waiting.length > 0 && <TriangleAlert className="size-4 text-amber-700 dark:text-amber-400" />}
                <h2 className="font-semibold">Not in any set yet</h2>
                {report.waiting.length > 0 && (
                  <span className="rounded-md bg-highlight px-1.5 text-xs font-semibold text-highlight-foreground">
                    {report.waiting.length.toLocaleString()}
                  </span>
                )}
              </div>
              {!report.waiting.length && (
                <p className="border-t border-divider px-4 py-4 text-[13px] text-muted-foreground">
                  Every folder is in a set or skipped. New folders found by a rescan wait here, so nothing joins the plan unseen.
                </p>
              )}
              <ul>
                {report.waiting.slice(0, limit).map((w) => (
                  <Waiting key={w.path} set={w} rules={plan.rules} busy={busy} onDecide={(state) => decide(w.path, { state })} />
                ))}
              </ul>
              {report.waiting.length > limit && (
                <div className="border-t border-divider p-2 text-center">
                  <Button variant="ghost" size="sm" onClick={() => setLimit(limit + WAITING_PAGE)}>
                    Show more ({(report.waiting.length - limit).toLocaleString()} left)
                  </Button>
                </div>
              )}
            </Card>
            <div className="grid min-w-0 gap-4">
              <RulesCard
                rules={plan.rules}
                report={report}
                busy={busy}
                onAdd={() => setEditing('new')}
                onEdit={setEditing}
                onDelete={(rule) => change(() => api.deleteRule(plan.id, rule.id))}
                onMove={(from, to) => change(() => api.orderRules(plan.id, moveItem(plan.rules, from, to).map((r) => r.id)))}
                onSet={(set, more) => decide(set.path, more)}
              />
              <SkipCard
                skip={plan.skip}
                loose={report.skipped}
                busy={busy}
                onAdd={(text) => saveSkip(addSkip(plan.skip, text))}
                onRemove={(entry) => saveSkip(plan.skip.filter((s) => s !== entry))}
                onRestore={(path) => decide(path, { state: 'active' })}
              />
            </div>
          </div>
        )}
      </div>
      {editing && (
        <RuleDialog
          sourceId={source.id}
          rule={editing === 'new' ? FIRST_RULE : editing}
          isNew={editing === 'new'}
          onClose={() => setEditing(null)}
          onSave={async (rule) => {
            if (editing === 'new') await api.addRule(plan.id, rule)
            else await api.updateRule(plan.id, editing.id, rule)
            await refresh()
          }}
        />
      )}
    </div>
  )
}

function Waiting({
  set,
  rules,
  busy,
  onDecide,
}: {
  set: WaitingSet
  rules: Rule[]
  busy: boolean
  onDecide: (state: 'active' | 'skipped') => void
}) {
  return (
    <li className="border-t border-divider px-4 py-3">
      <div className="flex items-center gap-2">
        <FolderIcon />
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={setPath(set)}>
          {setPath(set)}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {plural(set.files, 'file')} · {formatBytes(set.bytes)}
        </span>
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">{waitingHint(set, rules)}</p>
      <div className="mt-2 flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => onDecide('active')}>
          {set.rule_id !== null ? 'Add as new set' : 'Make it a set'}
        </Button>
        {(set.path || set.loose) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide('skipped')}>
            {set.loose ? 'Skip these files' : 'Skip folder'}
          </Button>
        )}
      </div>
    </li>
  )
}
