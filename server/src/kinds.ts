// File kinds by extension, for search filters and the backup-copies page.
// A copy of the lists in web/src/lib/kinds.ts: keep the two in step.
export const KIND_EXTS = {
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'cab'],
  photo: [
    'jpg', 'jpeg', 'png', 'gif', 'heic', 'heif', 'tif', 'tiff', 'webp', 'bmp', 'avif', 'svg', 'psd',
    'dng', 'cr2', 'cr3', 'nef', 'arw', 'orf', 'rw2', 'raf', 'srw', 'pef',
  ],
  video: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'wmv', 'webm', 'mts', 'm2ts', '3gp', 'mpg', 'mpeg', 'vob'],
  audio: ['mp3', 'flac', 'm4a', 'm4b', 'aac', 'ogg', 'opus', 'wav', 'aif', 'aiff', 'wma', 'alac'],
  document: [
    'pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'xls', 'xlsx', 'csv', 'ods', 'ppt', 'pptx',
    'odp', 'pages', 'numbers', 'key', 'epub', 'html', 'htm', 'json', 'xml',
  ],
} as const

export type Kind = keyof typeof KIND_EXTS | 'folder'
export const KINDS: Kind[] = ['photo', 'video', 'audio', 'document', 'archive', 'folder']

const quoted = (exts: readonly string[]) => exts.map((x) => `'${x}'`).join(', ')

// SQL that is true when entry `e` is of this kind. The lists are constants, so inlining is safe.
export function kindSql(kind: Kind, e = 'e'): string {
  if (kind === 'folder') return `${e}.is_dir = 1`
  const exts = `${e}.is_dir = 0 AND ${e}.ext IN (${quoted(KIND_EXTS[kind])})`
  return kind === 'archive' ? `(${exts} OR ${e}.is_archive = 1)` : `(${exts})`
}

// SQL giving an entry's kind name, 'other' when none fits.
export function kindCaseSql(e = 'e'): string {
  const order: Kind[] = ['folder', 'archive', 'photo', 'video', 'audio', 'document']
  return `CASE ${order.map((k) => `WHEN ${kindSql(k, e)} THEN '${k}'`).join(' ')} ELSE 'other' END`
}

// "jpg" from "IMG_0001.JPG"; '' for names without an extension (or only a leading dot).
export function extOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}
