import { createContext, useContext } from 'react'
import type { Disc } from '@/lib/api'
import { plural } from '@/lib/format'

// Blu-ray capacities in decimal bytes, smallest first.
const MEDIA = [
  { label: 'BD-R 25 GB', bytes: 25e9 },
  { label: 'BD-R DL 50 GB', bytes: 50e9 },
  { label: 'BD-XL 100 GB', bytes: 100e9 },
  { label: 'BD-XL 128 GB', bytes: 128e9 },
]

// The largest Blu-ray: a scan bigger than this can't be a disc.
export const LARGEST_DISC_BYTES = MEDIA.at(-1)!.bytes

// A folder source (a NAS share, a hard drive) rather than a Blu-ray: no capacity, no media.
export const isFolderSource = (disc: Pick<Disc, 'kind' | 'total_bytes'>) =>
  disc.kind === 'folder' || disc.total_bytes > LARGEST_DISC_BYTES

// The smallest Blu-ray that fits the disc's contents, and how full it is. Null for folder sources.
export function discMedia(disc: Pick<Disc, 'kind' | 'total_bytes'>) {
  if (isFolderSource(disc)) return null
  const media = MEDIA.find((m) => disc.total_bytes <= m.bytes)
  if (!media) return null
  const percent = Math.round((disc.total_bytes / media.bytes) * 100)
  return { label: media.label, percent, caption: `${percent}% of ${media.label}` }
}

// "NAS folder" or "BD-R DL 50 GB": what the source is, for meta lines.
export const sourceLabel = (disc: Pick<Disc, 'kind' | 'total_bytes'>) => discMedia(disc)?.label ?? (isFolderSource(disc) ? 'NAS folder' : '')

// "4 discs and 1 folder", "3 discs", "1 folder".
export function countSources(discs: Pick<Disc, 'kind' | 'total_bytes'>[]) {
  const folders = discs.filter(isFolderSource).length
  const parts = [discs.length - folders && plural(discs.length - folders, 'disc'), folders && plural(folders, 'folder')]
  return parts.filter(Boolean).join(' and ')
}

// Each disc keeps one color, picked from its id. Folder sources are slate.
const HUES = ['#7C5CC4', '#C2410C', '#0F766E', '#1D4ED8', '#BE185D', '#A16207', '#4D7C0F', '#0E7490']
export const FOLDER_HUE = '#64748B'

// The same for a text, such as the path of a backup set.
export const textHue = (text: string) => HUES[(([...text].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619), 2166136261) >>> 0) >>> 11) % HUES.length] // FNV-1a

export const discHue = (id: number) => HUES[(id - 1) % HUES.length]

// All sources by id, so a glyph that only knows a disc id can tell a folder source apart.
export const SourcesContext = createContext<Map<number, Disc>>(new Map())
export const useSource = (id: number) => useContext(SourcesContext).get(id)
