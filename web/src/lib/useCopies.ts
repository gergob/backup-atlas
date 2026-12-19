import { useEffect, useState } from 'react'
import { api, type Entry, type SearchResult } from '@/lib/api'

// Other discs holding the same file (same name and size).
export function useCopies(entry: Entry) {
  const [found, setFound] = useState<{ id: number; copies: SearchResult[] } | null>(null)
  useEffect(() => {
    let stale = false
    if (!entry.is_dir && entry.size > 0) {
      api.entryCopies(entry.id).then((copies) => !stale && setFound({ id: entry.id, copies }), () => {})
    }
    return () => {
      stale = true
    }
  }, [entry.id, entry.is_dir, entry.size])
  return found?.id === entry.id ? found.copies : []
}
