import { useCallback, useRef, useState } from 'react'
import { api, type Entry } from '@/lib/api'

// Keys for the tree's expanded nodes.
export const discNodeKey = (id: number) => `d${id}`
export const folderNodeKey = (id: number) => `f${id}`

export const folderKey = (discId: number, parentId: number | null) => `${discId}:${parentId ?? 'root'}`

// Folder contents, fetched once and shared by the tree (folders only) and the file table.
export function useFolderCache() {
  const [folders, setFolders] = useState<Record<string, Entry[]>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const requested = useRef(new Set<string>())

  const ensure = useCallback((discId: number, parentId: number | null) => {
    const key = folderKey(discId, parentId)
    if (requested.current.has(key)) return
    requested.current.add(key)
    api.listEntries(discId, parentId).then(
      (list) => {
        setFolders((f) => ({ ...f, [key]: list }))
        setErrors((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== key)))
      },
      (e: Error) => {
        requested.current.delete(key)
        setErrors((x) => ({ ...x, [key]: e.message }))
      },
    )
  }, [])

  // Drops a deleted disc's folders.
  const forget = useCallback((discId: number) => {
    const prefix = `${discId}:`
    const keep = <T,>(obj: Record<string, T>) =>
      Object.fromEntries(Object.entries(obj).filter(([k]) => !k.startsWith(prefix)))
    for (const k of requested.current) if (k.startsWith(prefix)) requested.current.delete(k)
    setFolders(keep)
    setErrors(keep)
  }, [])

  // Drops everything, e.g. after the whole catalog was replaced by an import.
  const clear = useCallback(() => {
    requested.current.clear()
    setFolders({})
    setErrors({})
  }, [])

  return { folders, errors, ensure, forget, clear }
}
