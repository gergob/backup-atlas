import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, type SavedSearch } from '@/lib/api'
import { KIND_LABELS, SORT_LABELS, sizeLabel, takenLabel, type Filters } from '@/lib/filters'
import { usePhone } from '@/lib/usePhone'

// Names the current search and keeps it in the sidebar. It stores the text and filters, so it
// finds files on discs added later too.
export function SaveSearchDialog({
  filters,
  cameraLabels,
  onClose,
  onSaved,
}: {
  filters: Filters
  cameraLabels: Map<string, string>
  onClose: () => void
  onSaved: (s: SavedSearch) => void
}) {
  const phone = usePhone()
  const [name, setName] = useState(filters.q.trim())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const parts: [string, string][] = []
  if (filters.q.trim()) parts.push(['Text', `“${filters.q.trim()}”`])
  if (filters.kind.length) parts.push(['Kind', filters.kind.map((k) => KIND_LABELS[k]).join(', ')])
  if (filters.camera.length) parts.push(['Camera', filters.camera.map((c) => cameraLabels.get(c) ?? c).join(', ')])
  const taken = takenLabel(filters.taken_from, filters.taken_to)
  if (taken) parts.push(['Taken', taken])
  const size = sizeLabel(filters.size_min, filters.size_max)
  if (size) parts.push(['Size', size])
  if (filters.disc.length) parts.push(['Disc', filters.disc.join(', ')])
  if (filters.sort !== 'relevance') parts.push(['Sorted by', SORT_LABELS[filters.sort].toLowerCase()])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(await api.saveSearch(name.trim(), filters))
      onClose()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Save search</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="saved-name">Name</Label>
            <Input id="saved-name" autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Videos over 1 GB" />
          </div>
          <dl className="flex flex-col gap-1 rounded-[10px] bg-background px-3 py-2.5 text-[13px] max-sm:flex-row max-sm:flex-wrap max-sm:gap-2 max-sm:bg-transparent max-sm:p-0">
            {parts.map(([label, value]) => (
              <div key={label} className="max-sm:max-w-full max-sm:truncate max-sm:rounded-full max-sm:bg-muted max-sm:px-3 max-sm:py-1.5">
                <dt className="inline text-muted-foreground">{label} </dt>
                <dd className="inline max-sm:font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">
            {phone ? 'It keeps the text and filters, not the results, so it finds files on new discs too.' : 'It shows up under Saved searches in the sidebar and runs again on new discs too.'}
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="max-sm:hidden" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Loader2 className="animate-spin" />} {phone ? 'Save search' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
