import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { DiscKind } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BlurayDiscIcon, NasFolderIcon } from '@/components/icons'

const OPTIONS: [DiscKind, string, string, typeof BlurayDiscIcon][] = [
  ['disc', 'Blu-ray disc', 'Shows how full the disc is', BlurayDiscIcon],
  ['folder', 'Folder', 'A NAS share or a hard drive', NasFolderIcon],
]

// "This is a": Blu-ray disc or folder source, in the Add and Edit dialogs.
export function SourceKindPicker({
  value,
  onChange,
  disabled,
  note,
}: {
  value: DiscKind
  onChange: (kind: DiscKind) => void
  disabled?: boolean
  note?: string
}) {
  return (
    <div className="grid gap-2">
      <Label id="source-kind">This is a</Label>
      <RadioGroup
        aria-labelledby="source-kind"
        value={value}
        onValueChange={(v) => onChange(v as DiscKind)}
        disabled={disabled}
        className="grid grid-cols-2 gap-2"
      >
        {OPTIONS.map(([kind, title, text, Icon]) => (
          <label
            key={kind}
            className={cn(
              'flex cursor-pointer items-start gap-2.5 rounded-[10px] border px-3 py-2.5',
              value === kind && 'border-primary bg-selected/50 ring-1 ring-primary/40',
              disabled && 'cursor-default opacity-70',
            )}
          >
            <RadioGroupItem value={kind} className="mt-0.5" />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Icon className="size-4 text-muted-foreground" /> {title}
              </span>
              <span className="block text-xs text-muted-foreground">{text}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}
