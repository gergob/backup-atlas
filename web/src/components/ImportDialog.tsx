import { useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { CatalogBackupIcon } from '@/components/icons'
import { DiscGlyph } from '@/components/Glyphs'
import { TopBar } from '@/components/phone/PhoneParts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { api, type Disc, type ImportCheck } from '@/lib/api'
import { formatBytes, formatDay, plural } from '@/lib/format'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

const STATUS: Record<ImportCheck['discs'][number]['status'], { label: string; className: string }> = {
  same: { label: 'Same as yours', className: 'bg-muted text-muted-foreground' },
  yours_newer: { label: 'Yours is newer', className: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300' },
  file_newer: { label: "The file's is newer", className: 'bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300' },
  missing: { label: 'Not in your catalog', className: 'bg-selected text-selected-foreground' },
}

const utc = (s: string) => new Date(s.replace(' ', 'T') + 'Z').getTime()

// Brings back a backup, or moves discs over from another catalog: pick a .db file, see how its
// discs compare with yours, then add what's missing or replace everything.
export function ImportDialog({
  discs,
  onClose,
  onImported,
}: {
  discs: Disc[]
  onClose: () => void
  onImported: (message: string) => void
}) {
  const phone = usePhone()
  const input = useRef<HTMLInputElement>(null)
  const [check, setCheck] = useState<ImportCheck | null>(null)
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [busy, setBusy] = useState<'upload' | 'import' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const discById = new Map(discs.map((d) => [d.name, d]))

  async function pick(file: File) {
    if (check) api.cancelImport(check.id).catch(() => {})
    setCheck(null)
    setError(null)
    setBusy('upload')
    try {
      const result = await api.uploadImport(file)
      setCheck(result)
      setMode(result.discs.some((d) => d.status === 'missing') || discs.length ? 'merge' : 'replace')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  function close() {
    if (busy === 'import') return
    if (check) api.cancelImport(check.id).catch(() => {})
    onClose()
  }

  async function run() {
    if (!check) return
    setBusy('import')
    setError(null)
    try {
      const r = await api.runImport(check.id, mode)
      onImported(
        r.mode === 'replace'
          ? `The catalog was replaced. The previous one is saved as ${r.kept}.`
          : `Added ${joined([
              r.discs ? plural(r.discs, 'disc') : '',
              r.saved_searches ? plural(r.saved_searches, 'saved search', 'saved searches') : '',
              r.plans ? plural(r.plans, 'backup plan') : '',
            ])}.`,
      )
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(null)
    }
  }

  const missing = check?.discs.filter((d) => d.status === 'missing') ?? []
  const newer = check?.discs.filter((d) => d.status === 'yours_newer') ?? []
  const mergeText = check
    ? missing.length || check.new_saved_searches.length || check.new_plans.length
      ? `Adds ${joined([
          missing.length ? (missing.length <= 2 ? missing.map((d) => d.name).join(' and ') : plural(missing.length, 'disc')) : '',
          check.new_saved_searches.length ? plural(check.new_saved_searches.length, 'saved search', 'saved searches') : '',
          check.new_plans.length ? plural(check.new_plans.length, 'backup plan') : '',
        ])}. Nothing you have changes.`
      : 'Nothing to add: you already have every disc, saved search and backup plan in the file.'
    : ''
  const replaceText = [
    'Your catalog becomes exactly this file',
    newer.length ? `, so your newer scan of ${newer.map((d) => d.name).join(', ')} is lost` : '',
    check?.only_yours.length ? `${newer.length ? ' and' : ', so'} ${check.only_yours.length === 1 ? check.only_yours[0] : plural(check.only_yours.length, 'disc')} ${check.only_yours.length === 1 ? 'goes' : 'go'} away` : '',
    '. The current catalog is saved first as a backup.',
  ].join('')
  const nothing = mode === 'merge' && !!check && !missing.length && !check.new_saved_searches.length && !check.new_plans.length

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="phone-page gap-4 sm:max-w-[580px]" showCloseButton={!phone}>
        {phone && (
          <div className="-mx-3">
            <TopBar title="Import catalog" onBack={close} />
          </div>
        )}
        <DialogHeader className="max-sm:sr-only">
          <DialogTitle>Import a catalog</DialogTitle>
          <DialogDescription>Bring back a backup, or move discs over from another Backup Atlas install.</DialogDescription>
        </DialogHeader>
        <input
          ref={input}
          type="file"
          accept=".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/x-sqlite3"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) pick(file)
          }}
        />
        <div className="flex items-center gap-3.5 rounded-xl border p-4 max-sm:bg-card max-sm:p-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-selected text-selected-foreground">
            {busy === 'upload' ? <Loader2 className="size-5 animate-spin" /> : <CatalogBackupIcon className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            {check ? (
              <>
                <div className="truncate font-mono text-sm font-bold">{check.name}</div>
                <div className="flex items-start gap-1.5 text-[13px] text-muted-foreground">
                  <Check className="mt-0.5 size-3.5 shrink-0 text-primary" />
                  <span>
                    {check.made_at ? `Backup from ${formatDay(utc(check.made_at))}` : 'Backup Atlas catalog'} ·{' '}
                    {formatBytes(check.size)} · {plural(check.discs.length, 'disc')}
                    {check.saved_searches ? `, ${plural(check.saved_searches, 'saved search', 'saved searches')}` : ''}
                    {check.upgraded ? ' · from an older version, upgraded' : ''}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="font-semibold">{busy === 'upload' ? 'Checking the file…' : 'Choose a backup file'}</div>
                <div className="text-[13px] text-muted-foreground">A .db file made with Back up. Older backups are upgraded.</div>
              </>
            )}
          </div>
          <Button variant="outline" className="max-sm:h-11 max-sm:rounded-[10px]" onClick={() => input.current?.click()} disabled={!!busy}>
            {phone ? (check ? 'Change' : 'Choose') : check ? 'Change file' : 'Choose file'}
          </Button>
        </div>

        {check && (
          <>
            <div className="overflow-hidden rounded-xl border max-sm:shrink-0 max-sm:bg-card">
              {phone ? (
                <ul>
                  {check.discs.map((d, i) => (
                    <li key={d.name} className="flex min-h-14 items-center gap-2.5 border-b border-row-line px-3 last:border-b-0">
                      <DiscGlyph id={discById.get(d.name)?.id ?? discs.length + i + 1} size={22} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-medium">{d.name}</span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {plural(d.file_count, 'file')} · {formatBytes(d.total_bytes)}
                        </span>
                      </span>
                      <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold', STATUS[d.status].className)}>
                        {STATUS[d.status].label}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <table className="w-full text-[13px]">
                  <thead className="bg-background/60 text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3.5 py-2 text-left font-medium">Discs in the file</th>
                      <th className="px-3.5 py-2 text-right font-medium">Files</th>
                      <th className="px-3.5 py-2 text-right font-medium">Compared with yours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {check.discs.map((d, i) => (
                      <tr key={d.name} className="border-t border-row-line">
                        <td className="px-3.5 py-2">
                          <span className="flex items-center gap-2.5">
                            <DiscGlyph id={discById.get(d.name)?.id ?? discs.length + i + 1} size={18} />
                            <span className="truncate">{d.name}</span>
                          </span>
                        </td>
                        <td className="px-3.5 py-2 text-right tabular-nums">{d.file_count.toLocaleString()}</td>
                        <td className="px-3.5 py-2 text-right">
                          <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', STATUS[d.status].className)}>
                            {STATUS[d.status].label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="border-t border-row-line px-3.5 py-2 text-xs text-muted-foreground">
                Discs match by name.{' '}
                {check.only_yours.length
                  ? `${plural(check.only_yours.length, 'disc')} of yours ${check.only_yours.length === 1 ? 'is' : 'are'} not in the file: ${check.only_yours.join(', ')}.`
                  : discs.length
                    ? `All ${plural(discs.length, 'disc')} of yours are in the file.`
                    : ''}
              </p>
            </div>

            <RadioGroup value={mode} onValueChange={(v) => setMode(v as 'merge' | 'replace')} className="gap-2.5">
              {([
                ['merge', 'Add what is missing', mergeText],
                ['replace', 'Replace the whole catalog', replaceText],
              ] as const).map(([value, title, text]) => (
                <label
                  key={value}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 max-sm:bg-card',
                    mode === value && 'border-primary bg-selected/50 ring-1 ring-primary/40',
                  )}
                >
                  <RadioGroupItem value={value} className="mt-0.5" />
                  <span>
                    <span className="block font-semibold">{title}</span>
                    <span className="text-[13px] text-muted-foreground">{text}</span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          </>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" className="max-sm:hidden" onClick={close} disabled={busy === 'import'}>
            Cancel
          </Button>
          <Button onClick={run} disabled={!check || !!busy || nothing} variant={mode === 'replace' ? 'destructive' : 'default'}>
            {busy === 'import' && <Loader2 className="animate-spin" />}
            {mode === 'replace' ? 'Replace catalog' : missing.length ? `Import ${plural(missing.length, 'disc')}` : 'Import'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// "a", "a and b", "a, b and c"; empty ones are left out.
function joined(parts: string[]) {
  const list = parts.filter(Boolean)
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? '')
}
