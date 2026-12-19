import { useEffect, useState } from 'react'
import { api, type AlbumShelf, type Entry } from '@/lib/api'
import { isAudio } from '@/lib/music'

const LAYOUT_KEY = 'whereisit:layout'
type Layout = 'list' | 'grid'

// List or grid, remembered in this browser.
export function useLayout() {
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem(LAYOUT_KEY) === 'grid' ? 'grid' : 'list'))
  const pick = (next: Layout) => {
    localStorage.setItem(LAYOUT_KEY, next)
    setLayout(next)
  }
  return [layout, pick] as const
}

// The albums under a folder, for grid view. Null when most files there aren't music. The server is
// only asked where there could be some: folders below, or audio here. A folder of photos never waits
// for it. Leave out the rows to not ask at all.
export function useShelf(discId: number, parentId: number | null, rows: Entry[] | undefined) {
  const enabled = !!rows?.some((e) => e.is_dir || e.is_archive || isAudio(e))
  const key = `${discId}:${parentId ?? ''}`
  const [loaded, setLoaded] = useState<{ key: string; data: AlbumShelf | null } | null>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    api.albums(discId, parentId, controller.signal).then(
      (data) => setLoaded({ key, data: data.audio_files > 0 && data.audio_files * 5 >= data.files * 4 ? data : null }),
      (e: Error) => e.name !== 'AbortError' && setLoaded({ key, data: null }),
    )
    return () => controller.abort()
  }, [discId, parentId, enabled, key])
  const current = enabled && loaded?.key === key ? loaded : null
  return { data: current?.data ?? null, loading: enabled && !current }
}
