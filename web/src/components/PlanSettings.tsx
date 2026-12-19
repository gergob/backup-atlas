import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Card, PageHeader } from '@/components/PlanParts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Disc, type Media, type PlanSummary } from '@/lib/api'
import { formatBytes, formatDay, plural, scannedAt } from '@/lib/format'
import { packingSettings, REMINDERS, reminderLabel, type PackingValues } from '@/lib/plans'
import { cn } from '@/lib/utils'

export function ReminderField({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  const known = REMINDERS.some(([d]) => d === value)
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor="plan-reminder">Rescan reminder</Label>
      <select
        id="plan-reminder"
        className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {!known && <option value={value}>{reminderLabel(value)}</option>}
        {REMINDERS.map(([days, label]) => (
          <option key={days} value={days}>
            {label}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">The plan is only as fresh as the last scan.</p>
    </div>
  )
}

export function NameField({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <div className="grid content-start gap-2">
      <Label htmlFor="plan-name">Plan name</Label>
      <Input
        id="plan-name"
        autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Offsite copy"
      />
    </div>
  )
}

// Without `media`, only the other settings: a plan's page has the media in a table of its own.
export function PackingFields({ media, value, onChange }: { media?: Media[]; value: PackingValues; onChange: (v: PackingValues) => void }) {
  const field = (id: 'margin' | 'slack' | 'label_prefix', label: string, unit: string, text: string) => (
    <div className="grid content-start gap-2">
      <Label htmlFor={`plan-${id}`}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={`plan-${id}`}
          className="max-w-28"
          autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
          inputMode={unit ? 'decimal' : undefined}
          value={value[id]}
          onChange={(e) => onChange({ ...value, [id]: e.target.value })}
        />
        <span className="text-sm text-muted-foreground">{unit}</span>
      </div>
      <p className="text-xs text-muted-foreground">{text}</p>
    </div>
  )
  return (
    <div className="grid gap-5">
      {media && (
        <div className="grid gap-2">
          <Label>Media</Label>
          <RadioGroup aria-label="Media" value={String(value.media_id)} onValueChange={(v) => onChange({ ...value, media_id: Number(v) })} className="grid gap-2 sm:grid-cols-2">
            {media.map((m) => (
              <label
                key={m.id}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2.5',
                  value.media_id === m.id && 'border-primary bg-selected/50 ring-1 ring-primary/40',
                )}
              >
                <RadioGroupItem value={String(m.id)} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{m.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{formatBytes(m.usable_bytes)} usable</span>
              </label>
            ))}
          </RadioGroup>
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-3">
        {field('margin', 'Safety margin', '%', 'Kept free on each disc for the file system. 0 to 50.')}
        {field('slack', 'Split threshold', 'GB', 'A disc may leave this much empty rather than split a set.')}
        {field('label_prefix', 'Label prefix', '', 'Discs are labelled with it and a number, such as BA-171.')}
      </div>
    </div>
  )
}

// A plan's page: what was chosen for it, and deleting it. Render with key={plan.id}.
export function PlanSettings({
  plan,
  source,
  onSaved,
  onDeleted,
  onLibrary,
  onSets,
  children,
}: {
  plan: PlanSummary
  source: Disc
  onSaved: () => Promise<boolean> // fetches the plans again; false when that failed
  onDeleted: () => void
  onLibrary: () => void
  onSets: () => void
  children: React.ReactNode // the plan's discs
}) {
  const [name, setName] = useState(plan.name)
  const [days, setDays] = useState(plan.rescan_days)
  const [packing, setPacking] = useState<PackingValues>({
    media_id: plan.media_id,
    margin: String(plan.margin_pct),
    slack: String(plan.split_slack_bytes / 1e9),
    label_prefix: plan.label_prefix,
  })
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)
  const settings = packingSettings(packing)

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setMessage(null)
    try {
      setMessage({ text: await action(), bad: false })
    } catch (e) {
      setMessage({ text: (e as Error).message, bad: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[900px] flex-col gap-5 px-6 pt-5 pb-8">
        <PageHeader
          page={`Plan: ${plan.name}`}
          title={plan.name}
          text={`Protects ${source.name}, scanned ${formatDay(scannedAt(source))}`}
          onLibrary={onLibrary}
        >
          <Button type="button" variant="outline" onClick={onSets}>
            {plural(plan.set_count, 'set')}
            {plan.waiting_count ? `, ${plan.waiting_count.toLocaleString()} new` : ''}
          </Button>
        </PageHeader>
        {children}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!settings) return
            run(async () => {
              await api.updatePlan(plan.id, { ...settings, media_id: undefined, name: name.trim(), rescan_days: days }) // the media is picked in the table above
              return (await onSaved()) ? 'Saved.' : 'Saved, but the plan couldn’t be loaded again. Reload the page to see it.'
            })
          }}
        >
          <Card className="grid gap-5 p-5">
            <h2 className="font-semibold">Plan settings</h2>
            <div className="grid gap-5 sm:grid-cols-2">
              <NameField value={name} onChange={setName} />
              <ReminderField value={days} onChange={setDays} />
            </div>
            <PackingFields value={packing} onChange={setPacking} />
            {message && (
              <p role="status" className={cn('text-sm', message.bad ? 'text-destructive' : 'text-muted-foreground')}>
                {message.text}
              </p>
            )}
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                type="button"
                variant={confirmDelete ? 'destructive' : 'ghost'}
                className={confirmDelete ? '' : 'text-destructive'}
                disabled={busy}
                onClick={() =>
                  confirmDelete
                    ? run(async () => {
                        await api.deletePlan(plan.id)
                        onDeleted()
                        return ''
                      })
                    : setConfirmDelete(true)
                }
              >
                <Trash2 /> {confirmDelete ? 'Click again to delete' : 'Delete plan'}
              </Button>
              <Button type="submit" disabled={busy || !name.trim() || !settings}>
                {busy && <Loader2 className="animate-spin" />} Save
              </Button>
            </div>
          </Card>
        </form>
      </div>
    </div>
  )
}
