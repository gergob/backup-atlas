import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { LogOut, X } from 'lucide-react'
import { AddDiscDialog } from '@/components/AddDiscDialog'
import { AddDiscsDialog } from '@/components/AddDiscsDialog'
import { BackupCopies } from '@/components/BackupCopies'
import { BackupDialog } from '@/components/BackupDialog'
import { BackupSets } from '@/components/BackupSets'
import { BackupStatus } from '@/components/BackupStatus'
import { DetailsPanel } from '@/components/DetailsPanel'
import { DiscTree } from '@/components/DiscTree'
import { EditDiscDialog } from '@/components/EditDiscDialog'
import { FolderView } from '@/components/FolderView'
import { Logo } from '@/components/Glyphs'
import { AddDiscIcon, FindOnDiscIcon } from '@/components/icons'
import { ImportDialog } from '@/components/ImportDialog'
import { LibraryOverview } from '@/components/LibraryOverview'
import { NewPlan } from '@/components/NewPlan'
import { OffsiteDialog } from '@/components/OffsiteDialog'
import { PhoneFolder } from '@/components/phone/PhoneFolder'
import { PhoneLibrary } from '@/components/phone/PhoneLibrary'
import { PhoneDisc, PhonePlan } from '@/components/phone/PhonePlan'
import { PhoneMore } from '@/components/phone/PhoneMore'
import { TabBar } from '@/components/phone/PhoneParts'
import { PhoneResults, PhoneSearch, SearchStart } from '@/components/phone/PhoneSearch'
import { DiscPlanButton, PlanDiscs } from '@/components/PlanDiscs'
import { PlanSuggestions } from '@/components/PlanSuggestions'
import { PlanSettings } from '@/components/PlanSettings'
import { SuggestedDisc } from '@/components/SuggestedDisc'
import { RescanDialog } from '@/components/RescanDialog'
import { SaveSearchDialog } from '@/components/SaveSearchDialog'
import { SearchFilters } from '@/components/SearchFilters'
import { SearchResults } from '@/components/SearchResults'
import { BackupSection, CatalogCard, SavedSearches, ToolsSection } from '@/components/SidebarTools'
import { ThemeMenu } from '@/components/ThemeMenu'
import { Button } from '@/components/ui/button'
import {
  api,
  ApiError,
  type BackupInfo,
  type CopiesSummary,
  type Disc,
  type DiscKind,
  type Entry,
  type Facets,
  type PlanDisc,
  type PlanSummary,
  type SavedSearch,
} from '@/lib/api'
import {
  EMPTY_FILTERS,
  applyTyped,
  facetCameraLabel,
  filtersToParams,
  hasCriteria,
  hasFilters,
  matchNoun,
  sameFilters,
  savedToFilters,
  type Filters,
} from '@/lib/filters'
import { countSources, SourcesContext } from '@/lib/discs'
import { discPlans, discsToAdd } from '@/lib/plans'
import type { SearchState } from '@/lib/results'
import {
  forLayout,
  historyStep,
  parseRoute,
  routeKey,
  routeUrl,
  shownFolder,
  tabOf,
  type CopiesTab,
  type Location,
  type Route,
  type Tab,
  type View,
} from '@/lib/route'
import { closeTopSheet, forgetScroll, usePhone, useSheetDrag } from '@/lib/usePhone'
import { usePlanStatuses } from '@/lib/usePlanStatuses'
import { discNodeKey, folderKey, folderNodeKey, useFolderCache } from '@/lib/useFolderCache'

const DETAILS_KEY = 'whereisit:details-open'

// What a history entry holds besides the URL.
type HistoryState = {
  folder: Location | null // the one on screen, see route.ts
  from: string | null // the routeKey of the entry before this one
  at: number // its place in the history, to tell back from forward
} | null
const historyState = () => window.history.state as HistoryState

export default function App({ onSignOut }: { onSignOut?: () => void }) {
  const [discs, setDiscs] = useState<Disc[] | null>(null)
  const sourcesById = useMemo(() => new Map((discs ?? []).map((d) => [d.id, d])), [discs])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState<DiscKind | null>(null) // what Add disc starts as
  const afterAdding = useRef<((disc: Disc) => void) | null>(null) // for whoever opened it
  const [editing, setEditing] = useState<Disc | null>(null)
  const [rescanning, setRescanning] = useState<Disc | null>(null)
  const [dialog, setDialog] = useState<'backup' | 'import' | 'save' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const { folders, errors, ensure, forget, clear } = useFolderCache()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [location, setLocation] = useState<Location | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [revealId, setRevealId] = useState<number | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(() => localStorage.getItem(DETAILS_KEY) !== 'false')

  const phone = usePhone()
  useSheetDrag(phone)
  const [initial] = useState(() => parseRoute(window.location.search))
  const [filters, setFilters] = useState<Filters>(initial.filters)
  const [anyView, setView] = useState<View | null>(initial.view)
  const view = forLayout(anyView, phone)
  const [planId, setPlanId] = useState<number | null>(initial.planId)
  const [discNumber, setDiscNumber] = useState<number | null>(initial.discNumber)
  // The New plan wizard stays around, hidden, when something else is opened, so nothing typed is lost.
  const [drafting, setDrafting] = useState(false)
  if (view === 'new-plan' && !drafting) setDrafting(true)
  const [copiesTab, setCopiesTab] = useState<CopiesTab>(initial.tab)
  const searchInput = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState<SearchState | null>(null)
  const [searchSelected, setSearchSelected] = useState<number | null>(null)
  const [facets, setFacets] = useState<Facets | null>(null)

  const [saved, setSaved] = useState<SavedSearch[]>([])
  const [copies, setCopies] = useState<CopiesSummary | null>(null)
  const [backup, setBackup] = useState<BackupInfo | null>(null)
  const [plans, setPlans] = useState<PlanSummary[] | null>(null)
  const [plansError, setPlansError] = useState<string | null>(null)
  const { statuses, retry: retryStatuses } = usePlanStatuses(plans)
  const [showNext, setShowNext] = useState(false) // scroll to the suggested discs once they're there
  const [addingTo, setAddingTo] = useState<{ plan: PlanSummary; first?: number } | null>(null) // Add discs to plan
  const [offsite, setOffsite] = useState<{ plan: PlanSummary; discs: PlanDisc[] } | null>(null) // Mark as offsite
  const [catalogFacets, setCatalogFacets] = useState<Facets | null>(null)

  const byName = (a: Disc, b: Disc) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

  // Says whether it worked, so a page that just changed a plan knows if it shows the result. Only
  // the latest request counts: an older answer could bring back what was just changed.
  const plansRequest = useRef(0)
  const refreshPlans = useCallback((): Promise<boolean> => {
    const request = ++plansRequest.current
    return api.plans().then(
      (list) => {
        if (request === plansRequest.current) {
          setPlans(list)
          setPlansError(null)
        }
        return true
      },
      (e: Error) => {
        if (request === plansRequest.current) setPlansError(e.message)
        return false
      },
    )
  // oxlint-disable-next-line react/preserve-manual-memoization -- state setters never change
  }, [])

  // Everything derived from the whole catalog, fetched again after any change to it.
  const searchStale = useRef(false) // the catalog changed after the last search
  const refreshCatalog = useCallback(() => {
    searchStale.current = true
    api.listDiscs().then(setDiscs, (e: Error) => setError(e.message))
    api.savedSearches().then(setSaved, () => {})
    api.copiesSummary().then(setCopies, () => {})
    api.backupInfo().then(setBackup, () => {})
    api.facets(EMPTY_FILTERS).then(setCatalogFacets, () => {})
    refreshPlans()
  // oxlint-disable-next-line react/preserve-manual-memoization -- state setters never change
  }, [refreshPlans])
  useEffect(refreshCatalog, [refreshCatalog])

  const upsert = (disc: Disc) => {
    setDiscs((list) => [...(list ?? []).filter((d) => d.id !== disc.id), disc].sort(byName))
    setLocation((loc) => (loc?.disc.id === disc.id ? { ...loc, disc } : loc))
    refreshCatalog()
  }
  const removeDisc = (id: number) => {
    setDiscs((list) => list?.filter((d) => d.id !== id) ?? null)
    setLocation((loc) => (loc?.disc.id === id ? null : loc))
    setSearch((s) => s && { ...s, items: s.items.filter((r) => r.disc_id !== id) })
    forget(id)
    refreshCatalog()
  }

  // Keep the URL and the history in step (see historyStep).
  const route: Route = { filters, view: anyView, tab: copiesTab, planId, discNumber, location }
  const latestRoute = useRef(route)
  const lastRoute = useRef(route)
  const historyAt = useRef(historyState()?.at ?? 0)
  useEffect(() => {
    latestRoute.current = route
  })
  useEffect(() => {
    const prev = lastRoute.current
    const next = latestRoute.current
    lastRoute.current = next
    const step = historyStep(prev, next, phone)
    if (!step) return
    const from = step === 'push' ? routeKey(prev) : (historyState()?.from ?? null)
    if (step === 'push') historyAt.current++
    const state: HistoryState = { folder: shownFolder(next), from, at: historyAt.current }
    const url = routeUrl(next, window.location.pathname)
    if (step === 'push') window.history.pushState(state, '', url)
    else window.history.replaceState(state, '', url)
  }, [filters, anyView, copiesTab, planId, discNumber, location, phone])

  // The folder a history entry was for, if its disc is still in the catalog.
  const folderInHistory = useCallback((): Location | null => {
    const folder = historyState()?.folder
    const disc = folder && sourcesById.get(folder.disc.id)
    return disc ? { disc, path: folder.path } : null
  }, [sourcesById])

  // It may be gone since, or be another one after an import: then show the top of the disc.
  const checkFolder = useCallback(async (folder: Location) => {
    const last = folder.path.at(-1)
    if (!last) return
    try {
      const now = (await api.entryPath(last.id)).at(-1)
      if (now?.disc_id === last.disc_id && now.path === last.path) return
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) return
    }
    if (latestRoute.current.location !== folder) return
    const top: Location = { disc: folder.disc, path: [] }
    lastRoute.current = { ...latestRoute.current, location: top }
    window.history.replaceState({ ...historyState(), folder: top }, '')
    setLocation(top)
  }, [])

  const stayingPut = useRef(false)
  useEffect(() => {
    const onPop = () => {
      if (stayingPut.current) {
        stayingPut.current = false
        return
      }
      const at = historyState()?.at ?? 0
      const moved = at - historyAt.current
      // On a phone, Back first closes an open sheet: undo the step it took.
      if (phone && moved && closeTopSheet()) {
        stayingPut.current = true
        window.history.go(-moved)
        return
      }
      historyAt.current = at
      const r = parseRoute(window.location.search)
      const covered = r.view !== null || hasCriteria(r.filters)
      r.location = phone && !covered ? folderInHistory() : latestRoute.current.location
      lastRoute.current = r
      setFilters(r.filters)
      setView(r.view)
      setCopiesTab(r.tab)
      setPlanId(r.planId)
      setDiscNumber(r.discNumber)
      if (phone && !covered) {
        setLocation(r.location)
        if (r.location) checkFolder(r.location)
        setSelected(new Set())
        setRevealId(null)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [phone, folderInHistory, checkFolder])

  // Phones drop a page in the background and load it again later: go back to the folder it showed.
  const restored = useRef(false)
  useEffect(() => {
    if (!discs || restored.current) return
    restored.current = true
    const at = latestRoute.current
    const folder = phone && !at.location && !at.view && !hasCriteria(at.filters) ? folderInHistory() : null
    if (!folder) return
    lastRoute.current = { ...at, location: folder }
    setLocation(folder)
    checkFolder(folder)
  }, [discs, phone, folderInHistory, checkFolder])

  // "/" anywhere outside a text field jumps to the search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const typing = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        searchInput.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggle = useCallback((nodeKey: string) => {
    setExpanded((s) => {
      const next = new Set(s)
      if (next.has(nodeKey)) next.delete(nodeKey)
      else next.add(nodeKey)
      return next
    })
  }, [])

  // Opens a folder or ZIP in the main area and expands the tree down to it.
  const navigate = useCallback((loc: Location, select?: number) => {
    setLocation(loc)
    setView(null)
    setSelected(new Set(select ? [select] : []))
    setRevealId(select ?? null)
    setExpanded((s) => {
      const next = new Set(s)
      next.add(discNodeKey(loc.disc.id))
      for (const folder of loc.path.slice(0, -1)) next.add(folderNodeKey(folder.id))
      return next
    })
  }, [])

  const clearSearch = () => setFilters(EMPTY_FILTERS)

  const folderId = location?.path.at(-1)?.id ?? null
  useEffect(() => {
    if (location) ensure(location.disc.id, folderId)
  }, [ensure, location, folderId])
  const key = location ? folderKey(location.disc.id, folderId) : null
  const contents = key ? folders[key] : undefined
  const contentsError = key ? errors[key] : undefined

  // Search runs a moment after the text or filters stop changing. Stale responses are ignored.
  const searchKey = filtersToParams(filters).toString()
  useEffect(() => {
    if (!hasCriteria(filters)) return
    // Back to a search that's still here, with all that was loaded of it.
    if (search && !searchStale.current && !search.loading && !search.error && sameFilters(search.filters, filters)) return
    searchStale.current = false
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setSearchSelected(null)
      setSearch((s) => ({
        filters,
        items: s && sameFilters(s.filters, filters) ? s.items : [],
        hasMore: false,
        total: s?.total ?? 0,
        loading: true,
        error: null,
      }))
      api.search(filters, 0, controller.signal).then(
        (r) => setSearch({ filters, items: r.items, hasMore: r.has_more, total: r.total, loading: false, error: null }),
        (e: Error) =>
          !controller.signal.aborted &&
          setSearch({ filters, items: [], hasMore: false, total: 0, loading: false, error: e.message }),
      )
      api.facets(filters, controller.signal).then(setFacets, () => {})
    }, 200)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- searchKey stands for filters
  }, [searchKey])

  function loadMore() {
    if (!search || search.loading) return
    const { filters: f, items } = search
    setSearch({ ...search, loading: true, error: null })
    api.search(f, items.length).then(
      (r) =>
        setSearch((s) =>
          s && sameFilters(s.filters, f) ? { ...s, items: [...s.items, ...r.items], hasMore: r.has_more, loading: false } : s,
        ),
      (e: Error) => setSearch((s) => (s && sameFilters(s.filters, f) ? { ...s, loading: false, error: e.message } : s)),
    )
  }

  // Jumps from a search result (or a copy on the Backup copies page) to the folder that holds it.
  async function reveal(result: Entry) {
    const disc = discs?.find((d) => d.id === result.disc_id)
    if (!disc) return
    try {
      const path = result.parent_id ? await api.entryPath(result.parent_id) : []
      clearSearch()
      navigate({ disc, path }, result.id)
    } catch (e) {
      setNotice(`Couldn't open the folder: ${(e as Error).message}`)
    }
  }

  async function openFolder(discId: number, folder: number) {
    const disc = discs?.find((d) => d.id === discId)
    if (!disc) return
    try {
      const path = await api.entryPath(folder)
      clearSearch()
      navigate({ disc, path })
    } catch (e) {
      setNotice(`Couldn't open the folder: ${(e as Error).message}`)
    }
  }

  function open(entry: Entry) {
    if ((entry.is_dir || entry.is_archive) && location) {
      navigate({ disc: location.disc, path: [...location.path, entry] })
    }
  }

  function toggleDetails() {
    setDetailsOpen((open) => {
      localStorage.setItem(DETAILS_KEY, String(!open))
      return !open
    })
  }

  const planOfDisc = useMemo(() => discPlans(plans ?? []), [plans])

  async function plansChanged() {
    if (!(await refreshPlans())) setNotice("Saved, but the plans couldn't be loaded again. Reload the page to see the change.")
  }
  // Shared by the places that list a plan's discs.
  const discActions = {
    onOffsite: (plan: PlanSummary, list: PlanDisc[]) => setOffsite({ plan, discs: list }),
    act: async (action: () => Promise<unknown>) => {
      try {
        await action()
      } catch (e) {
        setNotice(`Couldn't change the plan: ${(e as Error).message}`)
        return
      }
      await plansChanged()
    },
  }

  function openPage(next: View, plan: number | null = planId) {
    setShowNext(false)
    clearSearch()
    setView(next)
    setPlanId(plan)
  }

  function openSuggested(plan: PlanSummary, number: number) {
    openPage('disc', plan.id)
    setDiscNumber(number)
  }

  function goLibrary() {
    clearSearch()
    setView(null)
    setLocation(null)
  }

  // ---- the phone layout

  // The back arrow at the top of a screen goes to the one above it: a step back in the history when
  // that's where this one was opened from, so the phone's own Back doesn't return here.
  function goUp(above: Partial<Route>, go: () => void) {
    const to: Route = { ...route, filters: EMPTY_FILTERS, view: null, location: null, ...above }
    if (historyState()?.from === routeKey(to)) window.history.back()
    else go()
  }
  function pickTab(next: Tab) {
    if (next === 'library' && tab === 'library') return goLibrary()
    clearSearch()
    setView(next === 'library' ? null : next)
  }
  // Searches run in the Search tab, which stays when the last filter goes.
  function phoneFilters(next: Filters) {
    forgetScroll(`search:${filtersToParams(next)}`)
    setView('search')
    setFilters(next)
  }
  // Opens the Search tab ready to type. The keyboard only comes up when the field gets the focus
  // during the tap.
  function startSearch(next: Filters = EMPTY_FILTERS) {
    flushSync(() => phoneFilters(next))
    searchInput.current?.focus()
  }

  // Cameras by stored name, and their display names, for the filter chips and typed filters.
  const cameraLabels = useMemo(
    () => new Map((catalogFacets?.cameras ?? []).map((c) => [c.camera, facetCameraLabel(c)])),
    [catalogFacets],
  )
  const typedContext = useMemo(
    () => ({
      cameras: (catalogFacets?.cameras ?? []).map((c) => ({ camera: c.camera, label: facetCameraLabel(c) })),
      discs: (discs ?? []).map((d) => d.name),
    }),
    [catalogFacets, discs],
  )

  function typeQuery(text: string, complete: boolean) {
    const typed = applyTyped(filters, text, typedContext, complete)
    const change = phone ? phoneFilters : setFilters
    if (typed) change({ ...typed.filters, q: typed.text })
    else change({ ...filters, q: text })
  }

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 6000)
    return () => clearTimeout(t)
  }, [notice])

  const searching = hasCriteria(filters)
  const tab = tabOf(view, searching)
  // A plan needs a folder source. Without a plan in the URL, the first one is shown; one that's gone
  // never turns into another.
  const folderSources = useMemo(() => (discs ?? []).filter((d) => d.kind === 'folder'), [discs])
  const plan = planId === null ? plans?.[0] : plans?.find((p) => p.id === planId)
  const planSource = plan && sourcesById.get(plan.source_id)
  const planPage = view === 'status' || view === 'sets' || view === 'plan' || view === 'disc' ? view : null
  // On a phone a plan and its discs have screens of their own. When the window got narrow with one of these
  // pages open, the page stays mounted under them, to keep what was typed.
  const pageKey = planPage && `${planPage}:${plan?.id}:${discNumber}`
  const [widePage, setWidePage] = useState<string | null>(null)
  const keptPage = !phone || widePage === pageKey ? pageKey : null
  if (widePage !== keptPage) setWidePage(keptPage)
  const activeSaved = searching ? (saved.find((s) => sameFilters(savedToFilters(s.query, s.filters), filters))?.id ?? null) : null
  const fileTotal = discs?.reduce((n, d) => n + d.file_count + d.archive_file_count, 0) ?? 0
  const placeholder = discs?.length
    ? `Search ${fileTotal.toLocaleString()} files on ${countSources(discs)}`
    : 'Search all discs'
  const detailsEntry =
    !searching && !view && location && detailsOpen && selected.size === 1
      ? contents?.find((e) => selected.has(e.id))
      : undefined

  const filterBar = (
    <SearchFilters
      filters={filters}
      onChange={phone ? phoneFilters : setFilters}
      facets={facets}
      cameraLabels={cameraLabels}
      discs={discs ?? []}
      onSave={() => setDialog('save')}
      phone={
        phone
          ? {
              hidden: !searching,
              found:
                searching && search && !search.loading && sameFilters(search.filters, filters)
                  ? `${search.total.toLocaleString()} ${matchNoun(filters, search.total)}`
                  : '',
            }
          : undefined
      }
    />
  )

  const phoneScreen = !phone ? null : tab === 'search' ? (
    <PhoneSearch
      inputRef={searchInput}
      text={filters.q}
      placeholder={hasFilters(filters) ? 'Part of a name' : placeholder}
      searching={searching}
      onText={(text) => typeQuery(text, false)}
      onEnter={() => applyTyped(filters, filters.q, typedContext, true) && typeQuery(filters.q, true)}
      onClear={() => phoneFilters(EMPTY_FILTERS)}
      onSave={() => setDialog('save')}
      filterBar={filterBar}
    >
      {!searching ? (
        <SearchStart
          saved={saved}
          facets={catalogFacets}
          onRun={(s) => phoneFilters(savedToFilters(s.query, s.filters))}
          onFilters={phoneFilters}
        />
      ) : search ? (
        <PhoneResults
          key={filtersToParams(search.filters).toString()}
          id={filtersToParams(search.filters).toString()}
          search={search}
          discs={sourcesById}
          onSort={(sort) => phoneFilters({ ...filters, sort })}
          onMore={loadMore}
          onReveal={reveal}
        />
      ) : null}
    </PhoneSearch>
  ) : view === 'more' ? (
    <PhoneMore
      copies={copies}
      plans={plans ?? []}
      statuses={statuses}
      onPlan={(p) => {
        forgetScroll(`plan:${p.id}`)
        openPage('plan', p.id)
      }}
      saved={saved}
      backup={backup}
      onCopies={(next) => {
        forgetScroll(`copies:${next}`)
        setCopiesTab(next)
        setView('copies')
      }}
      onRun={(s) => phoneFilters(savedToFilters(s.query, s.filters))}
      onBackup={() => setDialog('backup')}
      onSignOut={onSignOut}
    />
  ) : view === 'copies' ? (
    discs && (
      <BackupCopies
        discs={discs}
        summary={copies}
        tab={copiesTab}
        onTab={setCopiesTab}
        onLibrary={() => goUp({ view: 'more' }, () => setView('more'))}
        onOpenEntry={reveal}
        onOpenFolder={openFolder}
      />
    )
  ) : view === 'plan' && plan && planSource ? (
    <PhonePlan
      key={plan.id}
      plan={plan}
      source={planSource}
      status={statuses.get(plan.id)?.data ?? null}
      onBack={() => goUp({ view: 'more' }, () => setView('more'))}
      onDisc={(number) => {
        forgetScroll(`disc:${plan.id}:${number}`)
        openSuggested(plan, number)
      }}
    />
  ) : view === 'disc' && discNumber && plan && planSource ? (
    <PhoneDisc
      key={`${plan.id}:${discNumber}`}
      plan={plan}
      source={planSource}
      number={discNumber}
      onNumber={setDiscNumber}
      onBack={() => goUp({ view: 'plan', planId: plan.id }, () => openPage('plan', plan.id))}
      onAddToPlan={() => setAddingTo({ plan })}
    />
  ) : view ? null : location ? (
    <PhoneFolder
      key={`${location.disc.id}:${folderId ?? ''}`}
      location={location}
      contents={contents}
      error={contentsError}
      revealId={revealId}
      onNavigate={navigate}
      onLibrary={goLibrary}
      onUp={() => {
        const above = location.path.length ? { disc: location.disc, path: location.path.slice(0, -1) } : null
        goUp({ location: above }, () => (above ? navigate(above) : goLibrary()))
      }}
      onOpen={(entry) => {
        forgetScroll(`${location.disc.id}:${entry.id}`)
        open(entry)
      }}
      onSearch={() => startSearch({ ...EMPTY_FILTERS, disc: [location.disc.name] })}
      onEdit={() => setEditing(location.disc)}
      onOpenFolder={(id) => openFolder(location.disc.id, id)}
      onOpenCopy={reveal}
    />
  ) : discs ? (
    <PhoneLibrary
      discs={discs}
      placeholder={placeholder}
      onSearch={() => startSearch()}
      onOpen={(disc) => {
        forgetScroll(`${disc.id}:`)
        navigate({ disc, path: [] })
      }}
      onImport={() => setDialog('import')}
    />
  ) : error ? (
    <p className="p-4 text-destructive">Couldn't load discs: {error}</p>
  ) : null

  return (
    <SourcesContext value={sourcesById}>
    <div className="flex h-dvh flex-col">
      {!phone && <header className="flex h-[60px] shrink-0 items-center gap-4 border-b bg-card px-5">
        <button type="button" className="flex items-center gap-2.5 rounded-lg md:w-[264px]" onClick={goLibrary} title="Library">
          <Logo />
          <span className="hidden text-base font-bold tracking-[-0.01em] sm:inline">Backup Atlas</span>
        </button>
        <label className="flex h-10 max-w-[640px] min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border bg-background px-3 text-muted-foreground focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
          <FindOnDiscIcon className="size-4 shrink-0" />
          <input
            ref={searchInput}
            aria-label="Search all discs"
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
            placeholder={placeholder}
            value={filters.q}
            onChange={(e) => typeQuery(e.target.value, false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                clearSearch()
                e.currentTarget.blur()
              } else if (e.key === 'Enter' && applyTyped(filters, filters.q, typedContext, true)) {
                e.preventDefault()
                typeQuery(filters.q, true)
              } else if ((e.key === 'ArrowDown' || e.key === 'Enter') && search?.items.length) {
                // Hand the keyboard over to the results, which select their first visible match.
                e.preventDefault()
                searchSelectedTarget()?.focus()
              }
            }}
          />
          {searching ? (
            <button
              type="button"
              className="rounded text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
              onClick={clearSearch}
            >
              <X className="size-4" />
            </button>
          ) : (
            <kbd className="rounded-md border border-input bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground/70">/</kbd>
          )}
        </label>
        <div className="ml-auto flex items-center gap-2">
          <Button className="h-10 rounded-[10px] px-4 font-semibold hover:bg-primary-hover" onClick={() => setAdding('disc')}>
            <AddDiscIcon className="size-4" strokeWidth={2} /> <span className="hidden sm:inline">Add disc</span>
          </Button>
          <ThemeMenu />
          {onSignOut && (
            <Button
              variant="outline"
              size="icon"
              className="size-10 rounded-[10px] border-border text-foreground/70"
              aria-label="Sign out"
              title="Sign out"
              onClick={onSignOut}
            >
              <LogOut />
            </Button>
          )}
        </div>
      </header>}

      <div className="flex min-h-0 flex-1">
        {!phone && <aside className="hidden w-[300px] shrink-0 flex-col border-r bg-sidebar md:flex">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && <p className="p-4 text-sm text-destructive">Couldn't load discs: {error}</p>}
            {discs && (
              <DiscTree
                discs={discs}
                folders={folders}
                ensure={ensure}
                expanded={expanded}
                toggle={toggle}
                location={searching || view ? null : location}
                onNavigate={(loc) => {
                  clearSearch()
                  navigate(loc)
                }}
                onEdit={setEditing}
              />
            )}
            {folderSources.length > 0 && plans && (
              <BackupSection
                plans={plans}
                statuses={statuses}
                active={searching ? null : view === 'new-plan' ? view : planPage === 'disc' ? 'plan' : planPage}
                planId={plan?.id ?? null}
                onOpen={openPage}
              />
            )}
            {!!discs?.length && (
              <ToolsSection
                copies={copies?.copy_files ?? null}
                active={view === 'copies' && !searching}
                onOpen={() => openPage('copies')}
              />
            )}
            <SavedSearches
              saved={saved}
              activeId={activeSaved}
              onRun={(s) => {
                setView(null)
                setFilters(savedToFilters(s.query, s.filters))
              }}
              onRename={async (s, name) => {
                try {
                  const updated = await api.renameSavedSearch(s.id, name)
                  setSaved((list) => list.map((x) => (x.id === s.id ? updated : x)))
                } catch (e) {
                  setNotice(`Couldn't rename it: ${(e as Error).message}`)
                }
              }}
              onDelete={async (s) => {
                try {
                  await api.deleteSavedSearch(s.id)
                  setSaved((list) => list.filter((x) => x.id !== s.id))
                } catch (e) {
                  setNotice(`Couldn't delete it: ${(e as Error).message}`)
                }
              }}
            />
          </div>
          <CatalogCard info={backup} onBackup={() => setDialog('backup')} />
        </aside>}

        <main className="flex min-w-0 flex-1">
          {phone ? phoneScreen : searching && search ? (
            <SearchResults
              key={searchKey}
              search={search}
              discCount={discs?.length ?? 0}
              selectedId={searchSelected}
              onSelect={setSearchSelected}
              onOpen={reveal}
              onLoadMore={loadMore}
              onSortChange={(sort) => setFilters({ ...filters, sort })}
              filterBar={filterBar}
            />
          ) : searching ? null : view === 'copies' && discs ? (
            <BackupCopies
              discs={discs}
              summary={copies}
              tab={copiesTab}
              onTab={setCopiesTab}
              onLibrary={goLibrary}
              onOpenEntry={reveal}
              onOpenFolder={openFolder}
            />
          ) : view ? null : location ? (
            <FolderView
              location={location}
              contents={contents}
              error={contentsError}
              selected={selected}
              onSelectedChange={(next) => {
                setSelected(next)
                setRevealId(null)
              }}
              onActivate={open}
              onNavigate={navigate}
              onLibrary={goLibrary}
              onEditDisc={() => setEditing(location.disc)}
              onRescan={() => setRescanning(location.disc)}
              onOpenFolder={openFolder}
              revealId={revealId}
              detailsOpen={detailsOpen}
              onToggleDetails={toggleDetails}
              planButton={
                <DiscPlanButton
                  disc={location.disc}
                  plans={plans ?? []}
                  onOpenPlan={(p) => openPage('plan', p.id)}
                  onAdd={(p) => setAddingTo({ plan: p, first: location.disc.id })}
                  {...discActions}
                />
              }
            />
          ) : discs ? (
            <LibraryOverview
              discs={discs}
              plans={planOfDisc}
              onOpen={(disc) => navigate({ disc, path: [] })}
              onAdd={() => setAdding('disc')}
              onImport={() => setDialog('import')}
            />
          ) : null}
          {/* The plan pages stay mounted while a search covers them, to keep what was typed. */}
          {planPage && (!phoneScreen || keptPage || (planPage !== 'plan' && planPage !== 'disc')) && (
            <div className={searching || phoneScreen ? 'hidden' : 'contents'}>
              {plan && planSource ? (
                planPage === 'status' ? (
                  <BackupStatus
                    key={plan.id}
                    plan={plan}
                    plans={plans ?? []}
                    source={planSource}
                    discs={sourcesById}
                    status={statuses.get(plan.id)}
                    onPlan={(id) => openPage('status', id)}
                    onOpenPlan={() => openPage('plan', plan.id)}
                    onShowNext={() => {
                      openPage('plan', plan.id)
                      setShowNext(true)
                    }}
                    onDisc={(number) => openSuggested(plan, number)}
                    onSets={() => openPage('sets', plan.id)}
                    onOffsite={discActions.onOffsite}
                    onRescan={() => setRescanning(planSource)}
                    onRetry={retryStatuses}
                    onLibrary={goLibrary}
                  />
                ) : planPage === 'disc' && discNumber ? (
                  <SuggestedDisc
                    key={plan.id}
                    plan={plan}
                    source={planSource}
                    number={discNumber}
                    act={discActions.act}
                    onNumber={setDiscNumber}
                    onPlan={() => openPage('plan', plan.id)}
                    onAddDisc={() => setAdding('disc')}
                    onAddToPlan={() => setAddingTo({ plan })}
                    onLibrary={goLibrary}
                  />
                ) : planPage === 'sets' ? (
                  <BackupSets
                    key={plan.id}
                    plan={plan}
                    source={planSource}
                    onChanged={refreshPlans}
                    onError={setNotice}
                    onLibrary={goLibrary}
                    onRescan={() => setRescanning(planSource)}
                  />
                ) : (
                  <PlanSettings
                    key={plan.id}
                    plan={plan}
                    source={planSource}
                    onSaved={refreshPlans}
                    onDeleted={() => {
                      setNotice(`Deleted the plan ${plan.name}.`)
                      setPlans((list) => list && list.filter((p) => p.id !== plan.id))
                      goLibrary()
                      refreshPlans()
                    }}
                    onLibrary={goLibrary}
                    onSets={() => openPage('sets', plan.id)}
                  >
                    <PlanDiscs
                      plan={plan}
                      discs={sourcesById}
                      onAdd={() => setAddingTo({ plan })}
                      onOpenDisc={(disc) => navigate({ disc, path: [] })}
                      {...discActions}
                    />
                    <PlanSuggestions
                      plan={plan}
                      act={discActions.act}
                      onSets={() => openPage('sets', plan.id)}
                      onDisc={(number) => openSuggested(plan, number)}
                      scrollTo={showNext}
                      onScrolled={() => setShowNext(false)}
                    />
                  </PlanSettings>
                )
              ) : plansError ? (
                <div className="p-6">
                  <p className="text-sm text-destructive">Couldn't load the plans: {plansError}</p>
                  <Button variant="outline" className="mt-3" onClick={refreshPlans}>
                    Try again
                  </Button>
                </div>
              ) : plans && discs ? (
                <div className="p-6">
                  <p className="text-muted-foreground">
                    {plans.length ? "This backup plan doesn't exist any more." : "There's no backup plan yet."}
                  </p>
                  <Button className="mt-3" onClick={() => (plans.length ? openPage('sets', plans[0].id) : openPage('new-plan', null))}>
                    {plans.length ? `Open ${plans[0].name}` : 'New plan'}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
          {drafting && discs && (
            <NewPlan
              hidden={view !== 'new-plan' || searching}
              sources={folderSources}
              onScanFolder={(added) => {
                afterAdding.current = added
                setAdding('folder')
              }}
              onCreated={async (created) => {
                await refreshPlans()
                setNotice(`Created the plan ${created.name}.`)
                openPage('sets', created.id)
                setDrafting(false)
              }}
              onClose={() => {
                goLibrary()
                setDrafting(false)
              }}
              onLibrary={goLibrary}
            />
          )}
          {!phone && detailsEntry && location && (
            <DetailsPanel
              entry={detailsEntry}
              disc={location.disc}
              siblings={contents}
              onClose={toggleDetails}
              onOpenCopy={reveal}
              onSelect={(id) => {
                setSelected(new Set([id]))
                setRevealId(id)
              }}
            />
          )}
        </main>
      </div>
      {phone && <TabBar tab={tab} onTab={pickTab} />}

      {notice && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 max-w-[90vw] max-sm:bottom-20 max-sm:w-max -translate-x-1/2 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-lg"
        >
          {notice}
        </div>
      )}

      <AddDiscDialog
        open={adding !== null}
        initialKind={adding ?? 'disc'}
        onOpenChange={(open) => {
          if (open) return
          setAdding(null)
          afterAdding.current = null
        }}
        onAdded={(disc, message) => {
          upsert(disc)
          afterAdding.current?.(disc)
          if (message) setNotice(message)
        }}
      />
      {editing && (
        <EditDiscDialog
          key={editing.id}
          disc={editing}
          plans={plansError ? null : (plans?.filter((p) => p.source_id === editing.id).map((p) => p.name) ?? null)}
          onClose={() => setEditing(null)}
          onSaved={upsert}
          onDeleted={removeDisc}
          onPreviewsAdded={(count) => {
            forget(editing.id)
            setNotice(`Added ${count.toLocaleString()} previews to ${editing.name}.`)
            refreshCatalog()
          }}
          onRescan={() => {
            setEditing(null)
            setRescanning(editing)
          }}
        />
      )}
      {rescanning && (
        <RescanDialog
          key={rescanning.id}
          disc={rescanning}
          onClose={() => setRescanning(null)}
          onRescanned={(disc, message) => {
            // Folders and search results on screen may be gone, so start again from the top.
            forget(disc.id)
            upsert(disc)
            setNotice(message)
            clearSearch()
            // Stay on a backup plan page: it shows the new folders, or holds what was typed.
            if (view && view !== 'copies') {
              setLocation((loc) => (loc?.disc.id === disc.id ? null : loc))
              return
            }
            navigate({ disc, path: [] })
          }}
        />
      )}
      {addingTo && (
        <AddDiscsDialog
          plan={addingTo.plan}
          first={addingTo.first}
          discs={discsToAdd(discs ?? [], plans ?? [])}
          onAdded={(count) => {
            setNotice(`Added ${count === 1 ? 'the disc' : `${count} discs`} to ${addingTo.plan.name}.`)
            plansChanged()
          }}
          onClose={() => setAddingTo(null)}
        />
      )}
      {offsite && <OffsiteDialog plan={offsite.plan} discs={offsite.discs} onSaved={plansChanged} onClose={() => setOffsite(null)} />}
      {dialog === 'save' && (
        <SaveSearchDialog
          filters={filters}
          cameraLabels={cameraLabels}
          onClose={() => setDialog(null)}
          onSaved={(s) => setSaved((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name)))}
        />
      )}
      {dialog === 'backup' && (
        <BackupDialog
          info={backup}
          onClose={() => setDialog(null)}
          onDownloaded={() => api.backupInfo().then(setBackup, () => {})}
          onImport={() => setDialog('import')}
        />
      )}
      {dialog === 'import' && (
        <ImportDialog
          discs={discs ?? []}
          onClose={() => setDialog(null)}
          onImported={(message) => {
            setNotice(message)
            setLocation(null)
            // Plans and sources may have other ids now.
            setDrafting(false)
            if (view !== 'copies') setView(null)
            setPlanId(null)
            setPlans(null)
            setExpanded(new Set())
            clear()
            refreshCatalog()
          }}
        />
      )}
    </div>
    </SourcesContext>
  )
}

// The scrollable results list, which handles arrow keys and Enter once focused.
const searchSelectedTarget = () => document.querySelector<HTMLElement>('[data-search-results]')
