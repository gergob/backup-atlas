import { expect, test } from 'vitest'
import type { Disc, Entry } from '@/lib/api'
import { EMPTY_FILTERS } from '@/lib/filters'
import { forLayout, historyStep, parseRoute, routeKey, routeUrl, tabOf, type Route } from '@/lib/route'

const route = (more: Partial<Route> = {}): Route => ({
  filters: EMPTY_FILTERS, view: null, tab: 'several', planId: null, discNumber: null, location: null, ...more,
})
const disc = { id: 1, name: 'pictures' } as Disc
const folder = (id: number) => ({ id, name: `f${id}` }) as Entry

test('pages and searches survive a trip through the URL', () => {
  for (const r of [
    route(),
    route({ view: 'copies', tab: 'single' }),
    route({ view: 'disc', planId: 3, discNumber: 2 }),
    route({ view: 'search' }),
    route({ view: 'more' }),
    route({ filters: { ...EMPTY_FILTERS, q: 'summer', kind: ['photo'] } }),
  ])
    expect(parseRoute(routeUrl(r, '/').replace('/', ''))).toEqual(r)
})

test('a search hides the page under it, so the URL leaves the page out', () => {
  expect(routeUrl(route({ view: 'search', filters: { ...EMPTY_FILTERS, q: 'a' } }), '/')).toBe('?q=a')
})

test('a new page or filter is a new history entry, typing is not', () => {
  const typed = (q: string) => route({ filters: { ...EMPTY_FILTERS, q } })
  expect(historyStep(route(), route({ view: 'copies' }), false)).toBe('push')
  expect(historyStep(route(), typed('a'), false)).toBe('push')
  expect(historyStep(typed('a'), typed('ab'), false)).toBe('replace')
  expect(historyStep(typed('ab'), route({ filters: { ...EMPTY_FILTERS, q: 'ab', kind: ['photo'] } }), false)).toBe('push')
  expect(historyStep(route({ view: 'copies' }), route({ view: 'copies' }), true)).toBe(null)
})

test('on a phone every folder is a step back; on a computer it only updates the entry', () => {
  const top = route({ location: { disc, path: [] } })
  const inside = route({ location: { disc, path: [folder(7)] } })
  expect(historyStep(route(), top, true)).toBe('push')
  expect(historyStep(top, inside, true)).toBe('push')
  expect(historyStep(inside, route(), true)).toBe('push')
  expect(historyStep(inside, route({ location: { disc: { ...disc, name: 'renamed' }, path: [folder(7)] } }), true)).toBe(null)
  expect(historyStep(top, inside, false)).toBe('replace')
})

test('the folder under a search or a page does not count as a step', () => {
  const copies = route({ view: 'copies' })
  expect(historyStep(copies, { ...copies, location: { disc, path: [] } }, true)).toBe(null)
})

test('the phone pages show the Library on a computer', () => {
  expect(forLayout('search', false)).toBe(null)
  expect(forLayout('more', false)).toBe(null)
  expect(forLayout('more', true)).toBe('more')
  expect(forLayout('copies', false)).toBe('copies')
})

test('each page belongs to a tab', () => {
  expect(tabOf(null, false)).toBe('library')
  expect(tabOf(null, true)).toBe('search')
  expect(tabOf('copies', true)).toBe('search')
  expect(tabOf('search', false)).toBe('search')
  expect(tabOf('more', false)).toBe('more')
  expect(tabOf('copies', false)).toBe('more')
  expect(tabOf('status', false)).toBe('more')
})

test('a screen is known by its page and folder, whatever else is remembered', () => {
  const inside = route({ location: { disc, path: [folder(7)] } })
  expect(routeKey(inside)).not.toBe(routeKey(route()))
  expect(routeKey(inside)).not.toBe(routeKey(route({ location: { disc, path: [] } })))
  expect(routeKey({ ...inside, planId: 4, tab: 'single' })).toBe(routeKey(inside))
  expect(routeKey({ ...inside, view: 'more' })).toBe(routeKey(route({ view: 'more' })))
})
