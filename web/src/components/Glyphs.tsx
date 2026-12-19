import { Folder } from 'lucide-react'
import { api, type Entry } from '@/lib/api'
import { discHue, FOLDER_HUE, isFolderSource, useSource } from '@/lib/discs'
import { badgeText, kindGroup, kindStyle } from '@/lib/kinds'
import { coverTile } from '@/lib/music'
import { cn } from '@/lib/utils'

// The Backup Atlas mark: an open book with a disc on each page, the one you were looking for in
// amber. The same drawing as web/public/favicon.svg and docs/brand/backup-atlas-mark.svg.
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <rect width="64" height="64" rx="15" fill="#0F766E" />
      <path d="M32 20C26 16 18 15 10 16V47C18 46 26 47 32 51Z" fill="#FFFFFF" />
      <path d="M32 20C38 16 46 15 54 16V47C46 46 38 47 32 51Z" fill="#FFFFFF" fillOpacity="0.85" />
      <path d="M32 20V51" stroke="#0F766E" strokeWidth="1.4" strokeOpacity="0.5" />
      <circle cx="21" cy="32" r="7.5" fill="none" stroke="#0F766E" strokeWidth="1.6" />
      <circle cx="21" cy="32" r="2" fill="#0F766E" />
      <circle cx="43" cy="32" r="8" fill="#FDE68A" stroke="#D9A400" strokeWidth="1.2" />
      <circle cx="43" cy="32" r="4.5" fill="none" stroke="#D9A400" strokeWidth="1.2" />
      <circle cx="43" cy="32" r="2" fill="#0F766E" />
    </svg>
  )
}

// A disc in its own color; folder sources (a NAS share) in slate.
export function DiscGlyph({ id, size = 34 }: { id: number; size?: number }) {
  const source = useSource(id)
  const hue = source && isFolderSource(source) ? FOLDER_HUE : discHue(id)
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" className="shrink-0">
      <circle cx="17" cy="17" r="16" fill={hue} fillOpacity="0.14" />
      <circle cx="17" cy="17" r="11" fill="none" stroke={hue} strokeOpacity="0.35" strokeWidth="1" />
      <circle cx="17" cy="17" r="4" className="fill-card" stroke={hue} strokeWidth="1.5" />
    </svg>
  )
}

// A thin bar showing how full something is.
export function Meter({ percent, color, className }: { percent: number; color?: string; className?: string }) {
  return (
    <div className={cn('h-1 overflow-hidden rounded-full bg-bar', className)}>
      <div
        className="h-full rounded-full bg-size-bar"
        style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: color }}
      />
    </div>
  )
}

// A tinted tile with the file's extension, or a folder icon.
export function KindBadge({
  entry,
  size = 30,
}: {
  entry: Pick<Entry, 'name' | 'is_dir'>
  size?: number
}) {
  const group = kindGroup(entry)
  const text = badgeText(entry)
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-lg font-mono font-bold',
        kindStyle(group),
      )}
      style={{ width: size, height: size, fontSize: size >= 40 ? 12 : 9.5 }}
      aria-hidden="true"
    >
      {group === 'folder' ? (
        <Folder className="fill-[#F2C94C] text-[#C99A1E]" style={{ width: size * 0.53, height: size * 0.53 }} />
      ) : (
        text
      )}
    </span>
  )
}

export function FolderIcon({ className }: { className?: string }) {
  return <Folder className={cn('size-4 shrink-0 fill-[#F2C94C] text-[#C99A1E]', className)} />
}

// A saved preview, cropped to fill the box. Falls back to the kind badge if it fails to load.
export function Thumb({
  entry,
  width,
  height,
  className,
}: {
  entry: Pick<Entry, 'id' | 'thumb' | 'name' | 'is_dir'>
  width?: number
  height?: number
  className?: string
}) {
  return (
    <img
      src={api.thumbUrl(entry)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn('shrink-0 rounded-md bg-muted object-cover', className)}
      style={width ? { width, height } : undefined}
    />
  )
}

// An album cover: the saved picture when there is one, otherwise a generated tile in a muted
// color with the album's initials at the bottom left. Fixed size, or square filling the width.
export function CoverTile({
  album,
  cover,
  size,
  className,
}: {
  album: string | null | undefined
  cover?: Pick<Entry, 'id' | 'thumb' | 'name' | 'is_dir'> | null
  size?: number // px; omit to fill the width
  className?: string
}) {
  const fill = size === undefined
  const box = cn('block shrink-0 overflow-hidden [container-type:inline-size]', fill && 'aspect-square w-full', className)
  const style = { width: size, height: size, borderRadius: fill ? 9 : Math.max(6, Math.round(size * 0.12)) }
  if (cover?.thumb) {
    return (
      <span className={box} style={style}>
        <Thumb entry={cover} className="size-full rounded-none" />
      </span>
    )
  }
  const { color, initials } = coverTile(album)
  return (
    <span aria-hidden="true" className={box} style={{ ...style, background: color }}>
      <span className="flex size-full items-end p-[8cqw] text-[28cqw] leading-none font-bold tracking-[-0.03em] text-white">
        {initials}
      </span>
    </span>
  )
}
