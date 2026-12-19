import { useCallback, useEffect, useState } from 'react'
import { api, type Media } from '@/lib/api'

// Every place that shows the list: the New plan wizard stays open behind a plan's page.
const showing = new Set<() => void>()

// The media a plan can be for. `reload` after changing the list, for all places at once.
export function useMedia() {
  const [media, setMedia] = useState<Media[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    api.mediaProfiles().then(
      (list) => {
        setMedia(list)
        setError(null)
      },
      (e: Error) => setError(e.message),
    )
  }, [])
  useEffect(() => {
    load()
    showing.add(load)
    return () => void showing.delete(load)
  }, [load])
  return { media, error, reload: reloadAll }
}

const reloadAll = () => showing.forEach((load) => load())
