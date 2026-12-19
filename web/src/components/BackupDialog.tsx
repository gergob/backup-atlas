import { useEffect, useState } from 'react'
import { Download, FileDown, List } from 'lucide-react'
import { CatalogBackupIcon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Card, LinkRow, TopBar } from '@/components/phone/PhoneParts'
import { api, type BackupInfo } from '@/lib/api'
import { formatBytes, formatDay, plural } from '@/lib/format'
import { usePhone } from '@/lib/usePhone'
import { cn } from '@/lib/utils'

// Downloads the whole catalog as one SQLite file (a plain link: the server makes a consistent
// copy). Also the way to Export CSV and Import catalog.
export function BackupDialog({
  info,
  onClose,
  onDownloaded,
  onImport,
}: {
  info: BackupInfo | null
  onClose: () => void
  onDownloaded: () => void
  onImport: () => void
}) {
  const phone = usePhone()
  const [previews, setPreviews] = useState(true)
  const [current, setCurrent] = useState(info)
  useEffect(() => {
    api.backupInfo().then(setCurrent, () => {})
  }, [])
  const size = current ? (previews ? current.size : Math.max(0, current.size - current.previews_size)) : null
  const last = current?.last_backup ? new Date(current.last_backup.replace(' ', 'T') + 'Z').getTime() : null

  if (phone) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="phone-page gap-3" aria-describedby={undefined} showCloseButton={false}>
          <div className="-mx-3">
            <TopBar title={<DialogTitle className="text-[17px]">Catalog backup</DialogTitle>} onBack={onClose} />
          </div>
          <Card className="px-3.5">
            <div className="flex items-center gap-3 py-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-selected text-selected-foreground">
                <CatalogBackupIcon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-sm font-medium">{current?.file_name ?? 'backup-atlas.db'}</div>
                <div className="text-[13px] text-muted-foreground">
                  {current ? `${plural(current.files, 'file')} on ${plural(current.discs, 'disc')} · ${formatBytes(size!)}` : '\u00a0'}
                </div>
              </div>
            </div>
            {!!current?.previews_size && (
              <label className="flex min-h-16 items-center gap-3 border-t border-divider">
                <Checkbox className="size-[22px]" checked={previews} onCheckedChange={(v) => setPreviews(v === true)} />
                <span>
                  <span className="block text-[15px] font-medium">Include photo previews</span>
                  <span className="text-[13px] text-muted-foreground">
                    {formatBytes(current.size)} with previews, {formatBytes(Math.max(0, current.size - current.previews_size))} without
                  </span>
                </span>
              </label>
            )}
          </Card>
          <p className={cn('px-1 text-[13px]', current?.disc_added_since ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>
            {last ? `Last backed up ${formatDay(last)}.` : 'Never backed up.'}
            {!!last && current?.disc_added_since && ' A disc was added since then.'}
          </p>
          <Button asChild className="h-12 rounded-[10px] text-[15px] font-semibold">
            <a href={api.backupUrl(previews)} download onClick={() => setTimeout(onDownloaded, 1500)}>
              <Download /> Download backup
            </a>
          </Button>
          <p className="px-1 text-[13px] text-muted-foreground">To restore, use Import catalog on any install of Backup Atlas and pick this file.</p>
          <Card>
            <LinkRow icon={<CatalogBackupIcon className="size-[18px]" />} label="Import catalog" side="From a .db file" onClick={onImport} />
            <a className="flex min-h-[52px] items-center gap-3 px-3.5 active:bg-accent" href={api.exportCsvUrl} download>
              <List className="size-[18px] text-muted-foreground" />
              <span className="flex-1 text-[15px]">Export CSV</span>
              <span className="text-[13px] text-muted-foreground">One row per file</span>
              <FileDown className="size-[18px] text-muted-foreground" />
            </a>
          </Card>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-5 sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Back up the catalog</DialogTitle>
          <DialogDescription>One file with everything: discs, files, details, previews and saved searches.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3.5 rounded-xl border p-4">
          <span className="flex size-10 items-center justify-center rounded-[10px] bg-selected text-selected-foreground">
            <CatalogBackupIcon className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-sm font-bold">{current?.file_name ?? 'backup-atlas.db'}</div>
            <div className="text-[13px] text-muted-foreground">
              SQLite database{current ? ` · ${plural(current.files, 'file')} on ${plural(current.discs, 'disc')}` : ''}
            </div>
          </div>
          <div className="font-semibold tabular-nums">{size !== null ? formatBytes(size) : ''}</div>
        </div>
        {!!current?.previews_size && (
          <label className="flex items-start gap-3">
            <Checkbox className="mt-0.5" checked={previews} onCheckedChange={(v) => setPreviews(v === true)} />
            <span>
              <span className="block font-semibold">Include photo previews</span>
              <span className="text-[13px] text-muted-foreground">
                {formatBytes(current.previews_size)} of the file. Without them the backup is{' '}
                {formatBytes(Math.max(0, current.size - current.previews_size))}.
              </span>
            </span>
          </label>
        )}
        <div className="rounded-[10px] bg-background px-3 py-2.5 text-[13px]">
          <div className="font-semibold">To restore</div>
          <div className="text-muted-foreground">Use Import catalog, here or on the empty Library page of a new install.</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={onImport}>
            Import catalog…
          </button>
          <a className="text-sm font-medium text-primary hover:underline" href={api.exportCsvUrl} download>
            Export CSV
          </a>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button asChild>
              <a
                href={api.backupUrl(previews)}
                download
                onClick={() => {
                  // The download runs on its own; the server records the time when it starts.
                  setTimeout(onDownloaded, 1500)
                  onClose()
                }}
              >
                <Download /> Download
              </a>
            </Button>
          </div>
        </div>
        <p className="border-t pt-3 text-xs text-muted-foreground">
          {last ? `Last backup ${formatDay(last)}` : 'No backup yet'} · the reminder in the sidebar turns amber after 30
          days or after adding a disc
        </p>
      </DialogContent>
    </Dialog>
  )
}
