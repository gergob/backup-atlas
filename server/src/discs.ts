import { db } from './db.js'
import { BadRequest } from './http.js'

// Sources: the discs table, and checking what the browser sends about one.

export type Disc = {
  id: number
  name: string
  notes: string
  file_count: number
  dir_count: number
  total_bytes: number
  archive_file_count: number // files listed inside ZIP archives; not part of file_count
  scanned_at: string
  kind: DiscKind
}

// A Blu-ray disc, or a folder such as a NAS share or a hard drive.
export type DiscKind = 'disc' | 'folder'

export function parseKind(value: unknown): DiscKind {
  if (value === 'disc' || value === 'folder') return value
  throw new BadRequest('Kind must be "disc" or "folder"')
}

export function parseName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequest('name is required')
  return value.trim()
}

export function parseNotes(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new BadRequest('notes must be a string')
  return value
}

// Statements are prepared on use: this module loads before migrate() has created the tables.
export const getDisc = (id: number) =>
  db.prepare('SELECT * FROM discs WHERE id = ?').get(id) as Disc | undefined
