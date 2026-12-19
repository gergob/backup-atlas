import { useCallback, useEffect, useState } from 'react'
import { api, type PlanStatus, type PlanSummary } from '@/lib/api'
import { keepStatuses, type LoadedStatus } from '@/lib/planStatus'

// The status of every plan, for the sidebar and the Backup status page. Worked out again whenever the
// plans are fetched; until then, and if that fails, the last one stays.
export function usePlanStatuses(plans: PlanSummary[] | null) {
  const [statuses, setStatuses] = useState<Map<number, LoadedStatus>>(new Map())
  const kept = keepStatuses(statuses, plans)
  if (kept !== statuses) setStatuses(kept)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const save = (plan: PlanSummary, data: PlanStatus | null, error: string | null) =>
      setStatuses((old) => new Map(old).set(plan.id, { plan, data: data ?? old.get(plan.id)?.data ?? null, error }))
    for (const plan of plans ?? []) {
      api.planStatus(plan.id, controller.signal).then(
        (data) => !controller.signal.aborted && save(plan, data, null),
        (e: Error) => !controller.signal.aborted && save(plan, null, e.message),
      )
    }
    return () => controller.abort()
  }, [plans, attempt])
  return { statuses, retry: useCallback(() => setAttempt((n) => n + 1), []) }
}
