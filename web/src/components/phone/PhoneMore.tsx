import { useState } from 'react'
import { CircleAlert, ClipboardList, LogOut } from 'lucide-react'
import { BackupCopiesIcon } from '@/components/icons'
import { CatalogCard } from '@/components/SidebarTools'
import { Card, Label, LinkRow, Segments, TopBar } from '@/components/phone/PhoneParts'
import { SavedList } from '@/components/phone/PhoneSearch'
import { Button } from '@/components/ui/button'
import type { BackupInfo, CopiesSummary, PlanSummary, SavedSearch } from '@/lib/api'
import { plural } from '@/lib/format'
import type { LoadedStatus } from '@/lib/planStatus'
import type { CopiesTab } from '@/lib/route'
import { getTheme, setTheme, type ThemeChoice } from '@/lib/theme'

// The More tab: what the sidebar and the header hold on a computer.
export function PhoneMore({ copies, plans, statuses, saved, backup, onPlan, onCopies, onRun, onBackup, onSignOut }: {
  copies: CopiesSummary | null
  plans: PlanSummary[]
  statuses: Map<number, LoadedStatus> // by plan id
  saved: SavedSearch[]
  backup: BackupInfo | null
  onPlan: (plan: PlanSummary) => void
  onCopies: (tab: CopiesTab) => void
  onRun: (s: SavedSearch) => void
  onBackup: () => void
  onSignOut?: () => void
}) {
  const [theme, setChoice] = useState<ThemeChoice>(getTheme)
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <TopBar title={<h1>More</h1>} />
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-4">
        <Label>Tools</Label>
        <Card>
          <LinkRow
            icon={<BackupCopiesIcon className="size-[18px]" />}
            label="Backup copies"
            side={copies && `${copies.copy_files.toLocaleString()} on 2+ discs`}
            onClick={() => onCopies('several')}
          />
          <LinkRow
            icon={<CircleAlert className="size-[18px]" />}
            label="Only on one disc"
            side={copies && plural(copies.single_files, 'file')}
            onClick={() => onCopies('single')}
          />
        </Card>
        {plans.length > 0 && (
          <>
            <div className="pt-2">
              <Label>Backup plans</Label>
            </div>
            <Card>
              {plans.map((p) => {
                const toGo = statuses.get(p.id)?.data?.to_go
                return (
                  <LinkRow
                    key={p.id}
                    icon={<ClipboardList className="size-[18px]" />}
                    label={p.name}
                    side={toGo ? `${toGo.toLocaleString()} to go` : null}
                    onClick={() => onPlan(p)}
                  />
                )
              })}
            </Card>
          </>
        )}
        {saved.length > 0 && (
          <>
            <div className="pt-2">
              <Label>Saved searches</Label>
            </div>
            <SavedList saved={saved} onRun={onRun} />
          </>
        )}
        <div className="pt-2">
          <Label>Catalog</Label>
        </div>
        <CatalogCard info={backup} onBackup={onBackup} />
        <div className="pt-2">
          <Label>Appearance</Label>
        </div>
        <Segments
          label="Theme"
          value={theme}
          options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]}
          onChange={(v) => {
            setTheme(v)
            setChoice(v)
          }}
        />
        {onSignOut && (
          <Button variant="outline" className="mt-2 h-12 shrink-0 rounded-[10px] bg-card text-[15px]" onClick={onSignOut}>
            <LogOut /> Sign out
          </Button>
        )}
      </div>
    </div>
  )
}
