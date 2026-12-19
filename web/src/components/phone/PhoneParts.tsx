import { ChevronLeft, ChevronRight, Disc2, Menu, Search } from 'lucide-react'
import type { Tab } from '@/lib/route'
import { cn } from '@/lib/utils'

// The pieces the phone screens share (docs/design/phone.md).

const TABS = [
  ['library', 'Library', Disc2],
  ['search', 'Search', Search],
  ['more', 'More', Menu],
] as const

// The bar at the bottom, instead of the sidebar.
export function TabBar({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  return (
    <nav aria-label="Main" className="grid h-16 shrink-0 grid-cols-3 border-t bg-card">
      {TABS.map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          aria-current={tab === key ? 'page' : undefined}
          className={cn(
            'flex flex-col items-center justify-center gap-1 text-[11px]',
            tab === key ? 'font-semibold text-primary' : 'font-medium text-muted-foreground',
          )}
          onClick={() => onTab(key)}
        >
          <Icon className="size-5" /> {label}
        </button>
      ))}
    </nav>
  )
}

// The bar at the top of a screen. With `onBack`, a back arrow.
export function TopBar({ title, icon, onBack, children }: {
  title: React.ReactNode
  icon?: React.ReactNode
  onBack?: () => void
  children?: React.ReactNode
}) {
  return (
    <header className={cn('flex h-14 shrink-0 items-center gap-1 border-b bg-card pr-1.5', onBack ? 'pl-1.5' : 'pl-4')}>
      {onBack && (
        <BarButton label="Back" onClick={onBack}>
          <ChevronLeft className="size-[22px]" />
        </BarButton>
      )}
      {icon}
      <div className={cn('min-w-0 flex-1 truncate font-semibold', icon ? 'pl-1.5 text-[15px]' : 'text-[17px]')}>{title}</div>
      {children}
    </header>
  )
}

export const BarButton = ({ label, disabled, onClick, children }: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    className="flex size-11 shrink-0 items-center justify-center rounded-[10px] text-foreground/80 active:bg-accent disabled:opacity-30"
    onClick={onClick}
  >
    {children}
  </button>
)

// A heading over a card: "Saved searches".
export const Label = ({ children, side }: { children: React.ReactNode; side?: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 px-1.5 text-[13px] text-muted-foreground">
    <h2 className="text-xs font-semibold tracking-[0.06em] uppercase">{children}</h2>
    {side}
  </div>
)

export const Card = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <div className={cn('shrink-0 overflow-hidden rounded-[14px] border bg-card', className)}>{children}</div>
)

export const Chevron = () => <ChevronRight className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />

export const rowClass = 'flex w-full items-center gap-3 border-b border-row-line px-3 text-left last:border-b-0 active:bg-accent'

// A row of a card that opens something: icon, name, a short value, a chevron.
export function LinkRow({ icon, label, side, onClick }: {
  icon: React.ReactNode
  label: string
  side?: React.ReactNode
  onClick: () => void
}) {
  return (
    <button type="button" className={cn(rowClass, 'min-h-[52px] px-3.5')} onClick={onClick}>
      <span className="flex size-[18px] shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[15px]">{label}</span>
      <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{side}</span>
      <Chevron />
    </button>
  )
}

// Two or three choices side by side, one picked.
export function Segments<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 rounded-[10px] bg-secondary p-[3px]">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          className={cn('h-10 flex-1 rounded-lg text-sm', value === key ? 'bg-card font-semibold shadow-sm' : 'text-muted-foreground')}
          onClick={() => onChange(key)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
