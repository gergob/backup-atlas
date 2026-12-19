import { api } from './app.js'
import type { Disc } from './discs.js'

// Calls the API the way the web app does. For tests.
export async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await api.request(path, {
    method,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  })
  return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T }
}

// Sends a whole scan: start, each part, finish. Stops at the first refusal and returns it.
export async function sendScan(target: object, parts: unknown[]) {
  type Reply = { status: number; body: Disc & { error?: string } }
  const start = await call<{ id: string }>('POST', '/scans', target)
  if (start.status !== 201) return start as unknown as Reply
  for (const entries of parts) {
    const part = await call('POST', `/scans/${start.body.id}/entries`, { entries })
    if (part.status !== 200) return part as Reply
  }
  return (await call('POST', `/scans/${start.body.id}/finish`)) as Reply
}

// What the Node server passes along with a request: who is connected.
export const from = (remoteAddress: string) => ({ incoming: { socket: { remoteAddress, remotePort: 1, remoteFamily: 'IPv4' } } })
