import type { Entry } from '@/lib/api'

// What sort of file something is, from its extension. Drives the badge color and the Kind column.
export type KindGroup = 'folder' | 'archive' | 'image' | 'video' | 'audio' | 'document' | 'disk' | 'other'

const GROUPS: Record<Exclude<KindGroup, 'folder' | 'other'>, string[]> = {
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab'],
  image: [
    'jpg', 'jpeg', 'png', 'gif', 'heic', 'heif', 'tif', 'tiff', 'webp', 'bmp', 'avif', 'svg', 'psd',
    'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf', 'srw', 'pef',
  ],
  video: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'wmv', 'webm', 'mts', 'm2ts', '3gp', 'mpg', 'mpeg', 'vob'],
  audio: ['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'opus', 'wav', 'aif', 'aiff', 'wma', 'alac'],
  document: [
    'pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'xls', 'xlsx', 'csv', 'ods', 'ppt', 'pptx',
    'odp', 'pages', 'numbers', 'key', 'epub', 'html', 'htm', 'json', 'xml',
  ],
  disk: ['iso', 'dmg', 'img', 'vhd', 'vhdx', 'vmdk', 'bin', 'cue', 'toast'],
}

const GROUP_OF = new Map<string, KindGroup>(
  Object.entries(GROUPS).flatMap(([group, exts]) => exts.map((ext) => [ext, group as KindGroup])),
)

const LABELS: Record<KindGroup, string> = {
  folder: 'Folder',
  archive: 'Archive',
  image: 'Photo',
  video: 'Video',
  audio: 'Audio',
  document: 'Document',
  disk: 'Disk image',
  other: 'File',
}

// Tinted tile colors for each group, light and dark.
const STYLES: Record<KindGroup, string> = {
  folder: 'bg-[#FCF3D4] text-[#8A6A08] dark:bg-yellow-400/15 dark:text-yellow-300',
  archive: 'bg-[#FDF1DC] text-[#8A4B08] dark:bg-amber-400/15 dark:text-amber-300',
  image: 'bg-[#EEE9F9] text-[#5B3FA6] dark:bg-violet-400/15 dark:text-violet-300',
  video: 'bg-[#FCE7EB] text-[#9F1239] dark:bg-rose-400/15 dark:text-rose-300',
  audio: 'bg-[#E0F2FE] text-[#075985] dark:bg-sky-400/15 dark:text-sky-300',
  document: 'bg-[#DCFCE7] text-[#166534] dark:bg-green-400/15 dark:text-green-300',
  disk: 'bg-[#E2E8F0] text-[#334155] dark:bg-slate-400/15 dark:text-slate-300',
  other: 'bg-[#EEECE8] text-[#57534E] dark:bg-stone-400/15 dark:text-stone-300',
}

export function extensionOf(entry: { name: string; is_dir: boolean }): string {
  if (entry.is_dir) return ''
  const dot = entry.name.lastIndexOf('.')
  return dot > 0 ? entry.name.slice(dot + 1).toLowerCase() : ''
}

export function kindGroup(entry: Pick<Entry, 'name' | 'is_dir'>): KindGroup {
  if (entry.is_dir) return 'folder'
  return GROUP_OF.get(extensionOf(entry)) ?? 'other'
}

// "ZIP archive", "Photo", "Folder", "PSD file"...
export function kindLabel(entry: Pick<Entry, 'name' | 'is_dir'>): string {
  const group = kindGroup(entry)
  const ext = extensionOf(entry)
  if (group === 'archive' && ext) return `${ext.toUpperCase()} archive`
  if (group === 'other') return ext ? `${ext.toUpperCase()} file` : 'File'
  return LABELS[group]
}

export const kindStyle = (group: KindGroup) => STYLES[group]

// The text in the badge: the extension, at most 4 characters.
export function badgeText(entry: Pick<Entry, 'name' | 'is_dir'>): string {
  return extensionOf(entry).slice(0, 4).toUpperCase()
}
