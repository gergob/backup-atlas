import type { SearchResult } from '@/lib/api'
import { hasFilters, matchNoun, type Filters } from '@/lib/filters'

// What the search results page needs on a computer and on a phone.

export type SearchState = {
  filters: Filters
  items: SearchResult[]
  hasMore: boolean
  total: number
  loading: boolean
  error: string | null
}

// The results per disc, in the order they arrive.
export function groupByDisc(items: SearchResult[]) {
  const byDisc = new Map<number, { discId: number; discName: string; items: SearchResult[] }>()
  for (const r of items) {
    let group = byDisc.get(r.disc_id)
    if (!group) byDisc.set(r.disc_id, (group = { discId: r.disc_id, discName: r.disc_name, items: [] }))
    group.items.push(r)
  }
  return [...byDisc.values()]
}

// "128 photos match “summer”"
export function resultsTitle({ filters, total }: SearchState) {
  const q = filters.q.trim()
  const what = q ? `“${q}”` : hasFilters(filters) ? 'these filters' : ''
  return total === 0
    ? `No ${matchNoun(filters, 2)} match ${what}`
    : `${total.toLocaleString()} ${matchNoun(filters, total)} ${total === 1 ? 'matches' : 'match'} ${what}`
}

// Wraps every case-insensitive match of the query's words in a highlight.
export function highlighter(q: string) {
  const words = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!words.length) return (name: string) => name
  const re = new RegExp(`(${words.sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  return (name: string) =>
    name.split(re).map((part, i) =>
      i % 2 ? (
        <mark key={i} className="rounded-[3px] bg-highlight px-px text-highlight-foreground">
          {part}
        </mark>
      ) : (
        part
      ),
    )
}
