import { useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api, type Media } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { mediaInput } from '@/lib/plans'

// Adds a kind of disc or drive, or changes one. The list is shared by all plans.
export function MediaDialog({ media, inUse, onSaved, onClose }: {
  media: Media | null // null to add one
  inUse: boolean // by the plan being looked at
  onSaved: () => void
  onClose: () => void
}) {
  const [typed, setTyped] = useState({
    label: media?.label ?? '',
    gb: media ? String(media.usable_bytes / 1e9) : '',
    price: media?.price_cents != null ? (media.price_cents / 100).toFixed(2) : '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = mediaInput(typed)

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      onSaved()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  const field = (id: keyof typeof typed, label: string, text?: string) => (
    <div className="grid content-start gap-2">
      <Label htmlFor={`media-${id}`}>{label}</Label>
      <Input
        id={`media-${id}`}
        autoComplete="off" data-1p-ignore data-lpignore="true" data-protonpass-ignore="true" data-bwignore
        inputMode={id === 'label' ? undefined : 'decimal'}
        value={typed[id]}
        onChange={(e) => setTyped({ ...typed, [id]: e.target.value })}
      />
      {text && <p className="text-xs text-muted-foreground">{text}</p>}
    </div>
  )

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (input) run(() => (media ? api.updateMedia(media.id, input) : api.addMedia(input)))
          }}
        >
          <DialogHeader>
            <DialogTitle>{media ? `Edit ${media.label}` : 'Add media'}</DialogTitle>
            <DialogDescription>Every plan can use it{media ? ', so a change counts for all of them' : ''}.</DialogDescription>
          </DialogHeader>
          {field('label', 'Name')}
          <div className="grid grid-cols-2 gap-4">
            {field('gb', 'Size in GB', input ? `As on the box. Shown as ${formatBytes(input.usable_bytes)}, like file sizes.` : 'As on the box, such as 25 or 1000, without thousands separators.')}
            {field('price', 'Price each', 'Optional, in your currency.')}
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="sm:justify-between">
            {media && !inUse ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => run(() => api.deleteMedia(media.id))}>
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !input}>
                {busy && <Loader2 className="animate-spin" />} {media ? 'Save' : 'Add media'}
              </Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
