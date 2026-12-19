import type { Context } from 'hono'

// A client error; the API answers it with 400 and the message.
export class BadRequest extends Error {}

export function parseId(raw: string | undefined, what = 'id'): number {
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) throw new BadRequest(`invalid ${what}`)
  return id
}

export async function readJson(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json<unknown>().catch(() => {
    throw new BadRequest('body must be JSON')
  })
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequest('body must be a JSON object')
  return body as Record<string, unknown>
}

export const offsetParam = (raw: string | undefined) => Math.max(0, Math.trunc(Number(raw ?? 0)) || 0)
