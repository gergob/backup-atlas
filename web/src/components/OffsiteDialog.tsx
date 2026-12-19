import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, type PlanDisc, type PlanSummary } from '@/lib/api'
import { plural } from '@/lib/format'
import { offsiteDefaults } from '@/lib/plans'

// Marks discs of a plan as kept somewhere else, since when and where.
export function OffsiteDialog({
  plan,
  discs,
  onSaved,
  onClose,
}: {
  plan: PlanSummary
  discs: PlanDisc[]
  onSaved: () => void
  onClose: () => void
}) {
  const [start] = useState(() => offsiteDefaults(discs))
  const [day, setDay] = useState(start.day)
  const [location, setLocation] = useState(start.location)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const already = discs.length > 1 ? discs.filter((d) => d.offsite_at).length : 0
  const places = [...new Set(plan.discs.map((d) => d.location).filter(Boolean))]

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.setOffsite(plan.id, discs.map((d) => d.disc_id), day, location.trim())
      onSaved()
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
            <DialogTitle>Mark {discs.length === 1 ? 'the disc' : plural(discs.length, 'disc')} as offsite</DialogTitle>
            <DialogDescription>Files on an offsite disc count as protected.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="offsite-day">Offsite since</Label>
            <Input id="offsite-day" type="date" className="max-w-44" required value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="offsite-place">Where</Label>
            <Input
              id="offsite-place"
              list="offsite-places"
              autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
              placeholder="Optional, such as Bank box 2"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <datalist id="offsite-places">
              {places.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          {already > 0 && (
            <p className="text-[13px] text-muted-foreground">
              {already === discs.length ? 'All of them are' : `${already} of them ${already === 1 ? 'is' : 'are'}`} offsite already. The date and place above replace
              what was saved.
            </p>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !day}>
              {busy && <Loader2 className="animate-spin" />} Mark as offsite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
