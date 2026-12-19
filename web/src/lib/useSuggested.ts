import { useEffect, useState } from 'react'
import { api, ApiError, type DiscPage, type PlanSummary, type Suggestions } from '@/lib/api'

// What to burn next, for the plan's pages on a computer and on a phone. `plan` is a new object after every
// change to the catalog or the plans, so both are fetched again then. Until that's done the old answer
// stays, as `stale`.

export function useSuggestions(plan: PlanSummary) {
  const [result, setResult] = useState<{ plan: PlanSummary; data: Suggestions } | null>(null)
  const [failed, setFailed] = useState<{ plan: PlanSummary; message: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    api.suggestions(plan.id, controller.signal).then(
      (data) => setResult({ plan, data }),
      (e: Error) => !controller.signal.aborted && setFailed({ plan, message: e.message }),
    )
    return () => controller.abort()
  }, [plan])
  return { data: result?.data, stale: result?.plan !== plan, error: failed?.plan === plan ? failed.message : null }
}

export function useSuggestedDisc(plan: PlanSummary, number: number) {
  type Key = { plan: PlanSummary; number: number }
  const [result, setResult] = useState<(Key & { data: DiscPage }) | null>(null)
  const [failed, setFailed] = useState<(Key & { gone: boolean; message: string }) | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api.suggestedDisc(plan.id, number, controller.signal).then(
      (data) => {
        setResult({ plan, number, data })
        setFailed(null)
      },
      (e: Error) =>
        !controller.signal.aborted && setFailed({ plan, number, gone: e instanceof ApiError && e.status === 404, message: e.message }),
    )
    return () => controller.abort()
  }, [plan, number, attempt])
  const error = failed?.plan === plan && failed.number === number ? failed : null
  return {
    data: !error && result?.number === number ? result.data : null,
    stale: result?.plan !== plan,
    error: error && {
      gone: error.gone, // it isn't suggested any more
      message: error.gone
        ? `Disc ${number} isn’t suggested any more. Suggestions are worked out again after every change, such as adding a burned disc.`
        : `Couldn’t work out the disc: ${error.message}`,
    },
    retry: () => setAttempt((n) => n + 1),
  }
}
