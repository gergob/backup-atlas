// Entries (files and folders) as the API returns them.

// Details read from a file during the scan. Only these keys are stored.
export const META_NUMBERS = ['width', 'height', 'duration', 'exposure', 'fnumber', 'iso', 'focal', 'focal35', 'track'] as const
export const META_STRINGS = ['make', 'model', 'lens', 'artist', 'album', 'title'] as const
export type FileMeta = Partial<Record<(typeof META_NUMBERS)[number], number> & Record<(typeof META_STRINGS)[number], string>>

export type Entry = {
  id: number
  disc_id: number
  parent_id: number | null
  name: string
  path: string
  is_dir: boolean
  size: number
  modified: number | null
  has_subdirs: boolean // folders only: whether the tree should offer to expand it
  is_archive: boolean // a ZIP whose contents can be browsed like a folder
  archive_id: number | null // for entries inside a ZIP: the ZIP's entry
  archive_path: string | null // and its path
  taken: number | null // photos and videos: when taken, ms since epoch
  meta: FileMeta | null
  thumb: number | null // a preview was saved at scan time: its size in bytes, also a cache key
  items?: number | null // in a folder's listing only: how many entries a folder or ZIP holds directly
}

export type SearchResult = Entry & { disc_name: string }

export type EntryRow = Omit<Entry, 'is_dir' | 'has_subdirs' | 'is_archive' | 'meta'> & {
  is_dir: number
  has_subdirs: number
  is_archive: number
  meta: string | null
}

export const ENTRY_COLUMNS = `
  e.id, e.disc_id, e.parent_id, e.name, e.path, e.is_dir, e.size, e.modified,
  (e.is_dir AND EXISTS (
    SELECT 1 FROM entries c WHERE c.disc_id = e.disc_id AND c.parent_id = e.id AND c.is_dir
  )) AS has_subdirs,
  e.is_archive, e.archive_id,
  (SELECT a.path FROM entries a WHERE a.id = e.archive_id) AS archive_path,
  e.taken, e.meta,
  (SELECT length(t.data) FROM thumbnails t WHERE t.entry_id = e.id) AS thumb`

export const toEntry = <T extends EntryRow>(row: T) => ({
  ...row,
  is_dir: !!row.is_dir,
  has_subdirs: !!row.has_subdirs,
  is_archive: !!row.is_archive,
  meta: row.meta ? (JSON.parse(row.meta) as FileMeta) : null,
})

