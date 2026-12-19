import { useEffect, useState } from 'react'
import { Check, Loader2, Plus } from 'lucide-react'
import { Card, PageHeader, RulesCard, SkipCard } from '@/components/PlanParts'
import { NameField, PackingFields, ReminderField } from '@/components/PlanSettings'
import { RuleDialog } from '@/components/RuleDialog'
import { NasFolderIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Disc, type Plan, type Rule, type RuleInput, type SetsReport } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { addSkip, DEFAULT_SKIP, discsNeeded, FIRST_RULE, insertRule, moveItem, packingSettings, reminderLabel, rulePattern, ruleTitle, setPath, type PackingValues } from '@/lib/plans'
import { useMedia } from '@/lib/useMedia'
import { cn } from '@/lib/utils'

const STEPS = [
  ['Source', 'the scanned folder to protect'],
  ['Backup sets', 'rules that group folders'],
  ['Media and packing', 'disc type, split rule, margin'],
  ['Review', 'check it and create the plan'],
] as const

const NEXT = ['Next: backup sets', 'Next: media', 'Next: review', 'Create plan']

// The New plan wizard. Nothing is saved until Create plan.
export function NewPlan({
  hidden,
  sources,
  onScanFolder,
  onCreated,
  onClose,
  onLibrary,
}: {
  hidden: boolean // something else is on screen; keep what was entered
  sources: Disc[] // folder sources
  onScanFolder: (added: (disc: Disc) => void) => void // opens Add disc for a folder
  onCreated: (plan: Plan) => Promise<void>
  onClose: () => void
  onLibrary: () => void
}) {
  const [step, setStep] = useState(0)
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? null)
  const [name, setName] = useState(() => `Offsite copy ${new Date().getFullYear()}`)
  const [days, setDays] = useState(7)
  const [rules, setRules] = useState<RuleInput[]>([FIRST_RULE])
  const [skip, setSkip] = useState(DEFAULT_SKIP)
  const { media, error: mediaError } = useMedia()
  const [packing, setPacking] = useState<PackingValues>({ media_id: 0, margin: '1', slack: '3', label_prefix: 'BA-' })
  const [preview, setPreview] = useState<{ key: string; report: SetsReport } | null>(null)
  const [editing, setEditing] = useState<number | null>(null) // place in the list; past the end for a new one
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const source = sources.find((s) => s.id === sourceId)
  const chosen = { ...packing, media_id: (media?.find((m) => m.id === packing.media_id) ?? media?.[0])?.id ?? 0 } // it may be deleted meanwhile
  const settings = packingSettings(chosen)

  // Try the rules out on the source. The scan date is in the key so a rescan counts too.
  const key = JSON.stringify([source?.id, source?.scanned_at, rules, skip])
  useEffect(() => {
    if (!source || step === 0 || preview?.key === key) return
    const controller = new AbortController()
    api.previewPlan({ source_id: source.id, rules, skip }, controller.signal).then(
      (report) => {
        setPreview({ key, report })
        setError(null)
      },
      (e: Error) => !controller.signal.aborted && setError(`Couldn't work out the sets: ${e.message}`),
    )
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for the source, rules and skip
  }, [key, step])
  const report = preview?.key === key ? preview.report : null

  const ready = [!!source && !!name.trim(), !!report, !!settings && !!media, !!report && !!settings][step]

  function chooseSource(id: number) {
    if (id === sourceId) return
    setSourceId(id)
    setRules([FIRST_RULE]) // the old rules are about the other source's folders
    setSkip(DEFAULT_SKIP)
  }

  async function next() {
    if (step < 3) return setStep(step + 1)
    if (!source || !settings) return
    setBusy(true)
    setError(null)
    try {
      await onCreated(await api.createPlan({ ...settings, name: name.trim(), source_id: source.id, rescan_days: days, skip, rules }))
    } catch (e) {
      setError(`Couldn't create the plan: ${(e as Error).message}`)
      setBusy(false)
    }
  }

  return (
    <div className={cn('min-h-0 flex-1 overflow-auto', hidden && 'hidden')}>
      <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-6 pt-5 pb-8">
        <PageHeader
          page="New plan"
          title="New backup plan"
          text="A plan protects one source onto one kind of media. Make a second plan over the same source for another copy."
          onLibrary={onLibrary}
        />
        <Card className="grid md:grid-cols-[240px_minmax(0,1fr)]">
          <ol className="grid content-start gap-1 border-b border-divider p-3 md:border-r md:border-b-0">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <button
                  type="button"
                  className={cn('flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left', i === step && 'bg-selected', i < step && 'hover:bg-accent')}
                  aria-current={i === step ? 'step' : undefined}
                  disabled={i >= step || busy}
                  onClick={() => setStep(i)}
                >
                  <span
                    className={cn(
                      'flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold',
                      i <= step ? 'border-primary text-primary' : 'border-input text-muted-foreground',
                    )}
                  >
                    {i < step ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <span>
                    <span className={cn('block text-sm font-semibold', i === step && 'text-selected-foreground')}>{title}</span>
                    <span className="block text-xs text-muted-foreground">{text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>

          <div className="flex min-h-[420px] min-w-0 flex-col gap-5 p-5">
            {step === 0 && (
              <>
                <Title text="Planning works from the stored scan: names, folders, sizes and dates. Any folder source works, a NAS share, a USB drive or a local folder.">
                  Which scanned source should this plan protect?
                </Title>
                <RadioGroup aria-label="Source" value={String(sourceId)} onValueChange={(v) => chooseSource(Number(v))} className="grid gap-2.5">
                  {sources.map((s) => (
                    <label
                      key={s.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-3',
                        s.id === sourceId && 'border-primary bg-selected/50 ring-1 ring-primary/40',
                      )}
                    >
                      <RadioGroupItem value={String(s.id)} />
                      <NasFolderIcon className="size-5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{s.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatBytes(s.total_bytes)} · {plural(s.file_count, 'file')} · scanned {formatDay(scannedAt(s))}
                        </span>
                      </span>
                    </label>
                  ))}
                  <button
                    type="button"
                    className="flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-input px-3.5 py-3 font-semibold text-primary hover:bg-accent"
                    onClick={() => onScanFolder((disc) => disc.kind === 'folder' && chooseSource(disc.id))}
                  >
                    <Plus className="size-4" /> Scan a new folder
                  </button>
                </RadioGroup>
                <div className="grid gap-5 sm:grid-cols-2">
                  <NameField value={name} onChange={setName} />
                  <ReminderField value={days} onChange={setDays} />
                </div>
              </>
            )}

            {step === 1 && (
              <>
                <Title text="Each set stays together on disc. Start with one set per folder, or add rules for people, projects and collections.">
                  Which folders belong together?
                </Title>
                <RulesCard
                  rules={withIds(rules)}
                  report={report}
                  busy={false}
                  onAdd={() => setEditing(rules.length)}
                  onEdit={(rule) => setEditing(rule.id - 1)}
                  onDelete={(rule) => setRules(rules.filter((_, i) => i !== rule.id - 1))}
                  onMove={(from, to) => setRules(moveItem(rules, from, to))}
                />
                <NotInASet report={report} />
                <SkipCard
                  skip={skip}
                  busy={false}
                  onAdd={(text) => setSkip(addSkip(skip, text))}
                  onRemove={(entry) => setSkip(skip.filter((s) => s !== entry))}
                />
              </>
            )}

            {step === 2 && (
              <>
                <Title text="You can change all of this later.">What will the copies go on?</Title>
                {media ? (
                  <PackingFields media={media} value={chosen} onChange={setPacking} />
                ) : (
                  <p className="text-sm text-muted-foreground">{mediaError ?? 'Loading the media…'}</p>
                )}
              </>
            )}

            {step === 3 && source && settings && (
              <>
                <Title text="Nothing is copied or burned: the plan only says what belongs together.">Ready to create {name.trim()}?</Title>
                <Review source={source} rules={rules} report={report} settings={settings} media={media?.find((m) => m.id === settings.media_id)} days={days} />
                <NotInASet report={report} />
              </>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="mt-auto flex justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={() => (step ? setStep(step - 1) : onClose())}>
                {step ? 'Back' : 'Cancel'}
              </Button>
              <Button disabled={!ready || busy} onClick={next}>
                {busy && <Loader2 className="animate-spin" />} {NEXT[step]}
              </Button>
            </div>
          </div>
        </Card>
      </div>
      {editing !== null && source && !hidden && (
        <RuleDialog
          sourceId={source.id}
          rule={rules[editing] ?? FIRST_RULE}
          isNew={editing >= rules.length}
          onClose={() => setEditing(null)}
          onSave={async (rule) =>
            setRules(editing >= rules.length ? insertRule(rules, rule) : rules.map((r, i) => (i === editing ? rule : r)))
          }
        />
      )}
    </div>
  )
}

// Numbered the way the server numbers them in a preview.
const withIds = (rules: RuleInput[]): Rule[] => rules.map((r, i) => ({ ...r, id: i + 1 }))

const Title = ({ children, text }: { children: React.ReactNode; text: string }) => (
  <div>
    <h2 className="text-lg font-bold tracking-[-0.01em]">{children}</h2>
    <p className="mt-0.5 text-[13px] text-muted-foreground">{text}</p>
  </div>
)

function NotInASet({ report }: { report: SetsReport | null }) {
  if (!report?.waiting.length) return null
  const names = report.waiting.slice(0, 5).map((w) => (w.loose ? `files in ${setPath(w)}` : setPath(w)))
  const rest = report.waiting.length - names.length
  return (
    <p className="rounded-[10px] bg-muted px-3.5 py-2.5 text-[13px]">
      <span className="font-semibold">In no set yet:</span> {names.join(', ')}
      {rest > 0 && ` and ${rest.toLocaleString()} more`} ({formatBytes(report.waiting.reduce((n, w) => n + w.bytes, 0))}). You can add
      or skip these on the Backup sets page once the plan exists.
    </p>
  )
}

function Review({
  source,
  rules,
  report,
  settings,
  media,
  days,
}: {
  source: Disc
  rules: RuleInput[]
  report: SetsReport | null
  settings: NonNullable<ReturnType<typeof packingSettings>>
  media: { label: string; usable_bytes: number } | undefined
  days: number
}) {
  const bytes = report?.sets.reduce((n, s) => n + s.bytes, 0) ?? 0
  const rows: [string, React.ReactNode][] = [
    ['Source', `${source.name}, scanned ${formatDay(scannedAt(source))}`],
    ['Rescan reminder', reminderLabel(days)],
    [
      'Rules',
      rules.length ? rules.map((r, i) => <div key={i}>{ruleTitle(r)} <span className="font-mono text-xs text-muted-foreground">{rulePattern(r)}</span></div>) : 'None',
    ],
    ['Backup sets', report ? `${plural(report.sets.length, 'set')}, ${formatBytes(bytes)}` : '…'],
    ['Media', media ? `${media.label}, ${settings.margin_pct}% kept free` : ''],
    ['Discs', report && media ? `At least ${discsNeeded(bytes, media, settings.margin_pct).toLocaleString()}; keeping sets whole can take more` : '…'],
  ]
  return (
    <dl className="divide-y divide-divider rounded-[10px] border text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-1 px-3.5 py-2.5 sm:grid-cols-[160px_1fr]">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
