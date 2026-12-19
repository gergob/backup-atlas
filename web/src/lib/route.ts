import type { Disc, Entry } from '@/lib/api'
import { filtersToParams, hasCriteria, paramsToFilters, sameFilters, type Filters } from '@/lib/filters'

// Where the main area is looking: a disc, and the folders (or ZIP) from its root down to the
// current one. Null shows the Library overview.
export type Location = { disc: Disc; path: Entry[] }

export type CopiesTab = 'several' | 'single'

// What the URL holds: the search (text and filters) or a page: Backup copies, one of the backup plan
// pages, or a tab of the phone layout. The folder isn't in the URL but in the history entry's state:
// on a phone Back goes up a folder, on a computer back and forward move between searches and pages.
export type View = 'copies' | 'status' | 'sets' | 'plan' | 'disc' | 'new-plan' | 'search' | 'more'
const VIEWS: View[] = ['copies', 'status', 'sets', 'plan', 'disc', 'new-plan', 'search', 'more']
const PHONE_VIEWS: (View | null)[] = ['search', 'more']
export type Route = {
  filters: Filters
  view: View | null
  tab: CopiesTab
  planId: number | null
  discNumber: number | null // of a suggested disc
  location: Location | null
}

export function parseRoute(search: string): Route {
  const p = new URLSearchParams(search)
  return {
    filters: paramsToFilters(p),
    view: VIEWS.find((v) => v === p.get('view')) ?? null,
    tab: p.get('tab') === 'single' ? 'single' : 'several',
    planId: Number(p.get('plan')) || null,
    discNumber: Number(p.get('number')) || null,
    location: null,
  }
}

export function routeUrl(r: Route, home: string): string {
  const p = filtersToParams(r.filters)
  if (r.view && !hasCriteria(r.filters)) {
    p.set('view', r.view)
    if (r.view === 'copies' && r.tab === 'single') p.set('tab', 'single')
    if (['status', 'sets', 'plan', 'disc'].includes(r.view) && r.planId) p.set('plan', String(r.planId))
    if (r.view === 'disc' && r.discNumber) p.set('number', String(r.discNumber))
  }
  return p.size ? `?${p}` : home
}

// The folder on screen: none while a search or a page covers it.
export const shownFolder = (r: Route) => (r.view || hasCriteria(r.filters) ? null : r.location)

const folderId = (r: Route) => {
  const at = shownFolder(r)
  return at && `${at.disc.id}:${at.path.at(-1)?.id ?? ''}`
}

// Identifies a screen: the page or search, and the folder.
export const routeKey = (r: Route) => `${routeUrl(r, '/')}#${folderId(r) ?? ''}`

// What a change does to the browser's history: a new entry when the page or the filters change (on a
// phone also the folder), the same entry while text is being typed.
export function historyStep(prev: Route, next: Route, phone: boolean): 'push' | 'replace' | null {
  if (routeUrl(prev, '/') !== routeUrl(next, '/')) {
    const typing =
      hasCriteria(prev.filters) &&
      hasCriteria(next.filters) &&
      sameFilters({ ...prev.filters, q: '' }, { ...next.filters, q: '' })
    return typing ? 'replace' : 'push'
  }
  if (folderId(prev) === folderId(next)) return null
  return phone ? 'push' : 'replace'
}

// A computer has no Search and More tabs: those show the Library.
export const forLayout = (view: View | null, phone: boolean) => (!phone && PHONE_VIEWS.includes(view) ? null : view)

export type Tab = 'library' | 'search' | 'more'
export const tabOf = (view: View | null, searching: boolean): Tab =>
  searching || view === 'search' ? 'search' : view ? 'more' : 'library'
