import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { api, type ScannedEntry } from '@/lib/api'
import { scanParts, sendScan } from '@/lib/sendScan'

const entries = (n: number): ScannedEntry[] =>
  Array.from({ length: n }, (_, i) => ({ path: `f${i}.jpg`, is_dir: false, size: i, modified: 1 }))
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// A stand-in for the server. `fail` may answer a request itself, with a response or an error.
let received: ScannedEntry[]
let log: string[]
let fail: (call: string, nth: number) => Response | Error | undefined

beforeEach(() => {
  vi.useFakeTimers()
  received = []
  log = []
  fail = () => undefined
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call = `${init.method} ${url.replace('/api', '')}`
    log.push(call)
    const failure = fail(call, log.filter((c) => c === call).length)
    if (failure instanceof Error) throw failure
    if (failure) return failure
    if (call === 'POST /scans') return json(201, { id: 's1' })
    if (call === 'POST /scans/s1/entries') {
      received.push(...JSON.parse(init.body as string).entries)
      return json(200, { ok: true })
    }
    if (call === 'POST /scans/s1/finish') return json(200, { id: 7 })
    if (call === 'DELETE /scans/s1') return new Response(null, { status: 204 })
    throw new Error(`unexpected ${call}`)
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// Runs to the end, skipping the waits between tries.
async function settle<T>(promise: Promise<T>) {
  const result = promise.then((value) => ({ value, error: null }), (error: Error) => ({ value: null, error }))
  await vi.runAllTimersAsync()
  return result
}
const count = (call: string) => log.filter((c) => c === call).length
const PART = 'POST /scans/s1/entries'

test('a list is cut by number of entries and by size, and nothing is lost', () => {
  const list = entries(10)
  const parse = (parts: Iterable<{ body: string; count: number }>) => [...parts].map((p) => JSON.parse(p.body).entries as ScannedEntry[])
  const byCount = parse(scanParts(list, 4, 1e6))
  expect(byCount.map((p) => p.length)).toEqual([4, 4, 2])
  expect(byCount.flat()).toEqual(list)
  const bySize = [...scanParts(list, 100, 200)]
  expect(bySize.length).toBeGreaterThan(1)
  for (const part of bySize) expect(part.body.length).toBeLessThanOrEqual(250)
  expect(parse(bySize).flat()).toEqual(list)
  expect([...scanParts([], 4, 1e6)]).toEqual([])
})

test('a scan is started, sent and finished, with progress', async () => {
  const list = entries(120_000)
  const progress: [number, number][] = []
  const { value } = await settle(sendScan({ disc_id: 7 }, list, (sent, total) => progress.push([sent, total])))
  expect(value).toEqual({ id: 7 })
  expect(log).toEqual(['POST /scans', PART, PART, PART, 'POST /scans/s1/finish'])
  expect(received).toEqual(list)
  expect(progress).toEqual([[0, 120_000], [50_000, 120_000], [100_000, 120_000], [120_000, 120_000]])
})

test('a part that fails is sent again', async () => {
  fail = (call, nth) => (call === PART && nth === 1 ? new TypeError('network down') : call === PART && nth === 2 ? json(503, {}) : undefined)
  const { value, error } = await settle(sendScan({ disc_id: 7 }, entries(3), () => {}))
  expect(error).toBeNull()
  expect(value).toEqual({ id: 7 })
  expect(count(PART)).toBe(3)
  expect(received).toEqual(entries(3))
})

test('after a few tries it gives up, and tells the server to forget the scan', async () => {
  fail = (call) => (call === PART ? new TypeError('network down') : undefined)
  const { error } = await settle(sendScan({ disc_id: 7 }, entries(3), () => {}))
  expect(error?.message).toBe('network down')
  expect(count(PART)).toBe(4)
  expect(log.at(-1)).toBe('DELETE /scans/s1')
})

test('a refusal is not tried again', async () => {
  fail = (call) => (call === PART ? json(400, { error: 'invalid path: ../x' }) : undefined)
  const { error } = await settle(sendScan({ disc_id: 7 }, entries(3), () => {}))
  expect(error?.message).toBe('invalid path: ../x')
  expect(count(PART)).toBe(1)
})

test('a finish whose answer got lost is asked again', async () => {
  fail = (call, nth) => (call.endsWith('/finish') && nth === 1 ? json(504, {}) : undefined)
  const { value } = await settle(sendScan({ disc_id: 7 }, entries(1), () => {}))
  expect(value).toEqual({ id: 7 })
  expect(count('POST /scans/s1/finish')).toBe(2)
})

test('the last scan is fetched page by page', async () => {
  const list = entries(5)
  fail = (call) =>
    call === 'GET /discs/7/scan?after=0' ? json(200, { entries: list.slice(0, 3), next: 12 })
    : call === 'GET /discs/7/scan?after=12' ? json(200, { entries: list.slice(3), next: null })
    : undefined
  expect((await settle(api.lastScan(7))).value).toEqual(list)
})

const FINISH = 'POST /scans/s1/finish'

test('a finish that outlasts the proxy many times over is waited for', async () => {
  fail = (call, nth) => (call === FINISH && nth <= 8 ? json(nth % 2 ? 504 : 524, {}) : undefined)
  const { value } = await settle(sendScan({ disc_id: 7 }, entries(1), () => {}))
  expect(value).toEqual({ id: 7 })
  expect(count('DELETE /scans/s1')).toBe(0)
})

test('when it stays unknown whether the scan was saved, saving again asks about the same scan', async () => {
  fail = (call) => (call === FINISH ? new TypeError('network down') : undefined)
  const list = entries(3)
  const target = { name: 'NAS', notes: '', kind: 'folder' } as const
  const { error } = await settle(sendScan(target, list, () => {}))
  expect(error?.message).toMatch(/may still be saving/)
  expect(count('DELETE /scans/s1')).toBe(0)

  // Renamed before saving again: the saved source gets the new name.
  fail = (call) =>
    call === FINISH ? json(201, { id: 7, name: 'NAS', notes: '', kind: 'folder' })
    : call === 'PATCH /discs/7' ? json(200, { id: 7, name: 'Big NAS' })
    : undefined
  log = []
  const { value } = await settle(sendScan({ ...target, name: 'Big NAS' }, list, () => {}))
  expect(value).toEqual({ id: 7, name: 'Big NAS' })
  expect(log).toEqual([FINISH, 'PATCH /discs/7'])
})

test('saving again starts over when the server no longer knows the scan', async () => {
  fail = (call) => (call === FINISH ? new TypeError('network down') : undefined)
  const list = entries(3)
  await settle(sendScan({ disc_id: 7 }, list, () => {}))
  log = []
  fail = (call, nth) => (call === FINISH && nth === 1 ? json(404, { error: 'expired' }) : undefined)
  const { value } = await settle(sendScan({ disc_id: 7 }, list, () => {}))
  expect(value).toEqual({ id: 7 })
  expect(log).toEqual([FINISH, 'POST /scans', PART, FINISH])
})

test('a finish the server failed at is reported, and the scan dropped', async () => {
  fail = (call) => (call === FINISH ? json(500, { error: 'Internal server error' }) : undefined)
  const { error } = await settle(sendScan({ disc_id: 7 }, entries(1), () => {}))
  expect(error?.message).toBe('Internal server error')
  expect(log.at(-1)).toBe('DELETE /scans/s1')
})
