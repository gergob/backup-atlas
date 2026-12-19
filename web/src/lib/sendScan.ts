import { ApiError, api, isPassing, withRetry, type Disc, type ScannedEntry, type ScanTarget } from '@/lib/api'

// Saving a scan on the server. A big source has millions of entries, more than fits in one
// request, so they go in parts; the server saves them all at once when the scan is finished.

const PART_ENTRIES = 50_000
const PART_CHARS = 8 * 1024 * 1024

// The request bodies for a list of entries, made one at a time.
export function* scanParts(
  entries: ScannedEntry[],
  maxEntries: number,
  maxChars: number,
): Generator<{ body: string; count: number }> {
  let part: string[] = []
  let chars = 0
  const cut = () => {
    const made = { body: `{"entries":[${part.join(',')}]}`, count: part.length }
    part = []
    chars = 0
    return made
  }
  for (const entry of entries) {
    const text = JSON.stringify(entry)
    if (part.length && (part.length === maxEntries || chars + text.length > maxChars)) yield cut()
    part.push(text)
    chars += text.length + 1
  }
  if (part.length) yield cut()
}

const FINISH_PATIENCE = 30 * 60 * 1000 // saving millions of files takes minutes on a small server

// Scans whose finish got no answer, by the entries sent: the server may have saved them. Saving the
// same entries again asks about that scan first, so it can't end up in the catalog twice.
const unanswered = new WeakMap<ScannedEntry[], string>()

// Sends a scan and returns the saved source. If it fails, the catalog is as it was, unless the
// error says the server may still be saving.
export async function sendScan(
  target: ScanTarget,
  entries: ScannedEntry[],
  onProgress: (sent: number, total: number) => void,
): Promise<Disc> {
  const earlier = unanswered.get(entries)
  if (earlier) {
    onProgress(entries.length, entries.length)
    try {
      return await withTarget(await finish(earlier, entries), target)
    } catch (e) {
      // Not known any more: start over.
      if (!(e instanceof ApiError && e.status === 404)) throw e
    }
  }

  const { id } = await withRetry(() => api.startScan(target))
  try {
    let sent = 0
    onProgress(sent, entries.length)
    for (const part of scanParts(entries, PART_ENTRIES, PART_CHARS)) {
      await withRetry(() => api.sendScanPart(id, part.body))
      sent += part.count
      onProgress(sent, entries.length)
    }
  } catch (e) {
    // It would expire by itself; this frees the space now.
    api.cancelScan(id).catch(() => {})
    throw e
  }
  return finish(id, entries)
}

async function finish(id: string, entries: ScannedEntry[]): Promise<Disc> {
  try {
    const disc = await withRetry(() => api.finishScan(id), FINISH_PATIENCE)
    unanswered.delete(entries)
    return disc
  } catch (e) {
    if (isPassing(e)) {
      unanswered.set(entries, id)
      throw new Error("the server didn't answer in time and may still be saving. Save again to check; nothing is added twice")
    }
    unanswered.delete(entries)
    if (!(e instanceof ApiError && e.status === 404)) api.cancelScan(id).catch(() => {})
    throw e
  }
}

// The name, notes or kind may have been edited between the two tries.
async function withTarget(disc: Disc, target: ScanTarget): Promise<Disc> {
  if ('disc_id' in target) return disc
  const { name, notes, kind } = target
  return disc.name === name && disc.notes === notes && disc.kind === kind ? disc : api.updateDisc(disc.id, { name, notes, kind })
}
