import type { EventDescriptor, EventPoolId, EventPools } from '../shared/types.ts'

export function selectEventPool(pools: EventPools, startAge: number): EventPoolId {
  if (startAge <= 8 && pools['child-observation'].length > 0) return 'child-observation'
  return pools.intervention.length > 0 ? 'intervention' : 'child-observation'
}

export function recallByPool(
  catalog: EventDescriptor[],
  candidateEventIds: string[],
  pools: EventPools | undefined,
  poolId: EventPoolId | undefined
): EventDescriptor[] {
  const candidate = new Set(candidateEventIds)
  const pool = pools && poolId ? new Set(pools[poolId]) : null
  // 本人生衍生的候选事件不入年龄池，但始终可召回（当前人生内复用）
  return catalog.filter(
    (event) => candidate.has(event.eventId) && (!pool || pool.has(event.eventId) || event.source === 'derived')
  )
}

export interface ScoredCandidate {
  event: EventDescriptor
  probability: number
}

export function pickMostLikely(scored: ScoredCandidate[]): ScoredCandidate | null {
  if (scored.length === 0) return null
  let best = scored[0]!
  for (const item of scored) {
    if (item.probability > best.probability) best = item
    else if (item.probability === best.probability && item.event.eventId < best.event.eventId) best = item
  }
  return best
}

export function resolveConflicts(scored: ScoredCandidate[]): ScoredCandidate[] {
  const ordered = [...scored].sort((left, right) => {
    if (right.probability !== left.probability) return right.probability - left.probability
    return left.event.eventId.localeCompare(right.event.eventId)
  })
  const kept: ScoredCandidate[] = []
  const usedKeys = new Set<string>()
  for (const item of ordered) {
    if (!item.event.conflictKeys.some((key) => key !== '' && usedKeys.has(key))) {
      kept.push(item)
      for (const key of item.event.conflictKeys) {
        if (key !== '') usedKeys.add(key)
      }
    }
  }
  return kept
}

export function excludeConflictingWithKeys(scored: ScoredCandidate[], conflictKeys: string[]): ScoredCandidate[] {
  const keys = conflictKeys.filter((key) => key !== '')
  return scored.filter((item) => !item.event.conflictKeys.some((key) => keys.includes(key)))
}

export function excludeEventId(scored: ScoredCandidate[], eventId: string): ScoredCandidate[] {
  return scored.filter((item) => item.event.eventId !== eventId)
}

export function filterEligible(
  scored: ScoredCandidate[],
  eligibility: Record<string, number>,
  threshold: number
): ScoredCandidate[] {
  return scored.filter((item) => (eligibility[item.event.eventId] ?? 0) >= threshold)
}

export function eligibleWeightTotal(scored: ScoredCandidate[]): number {
  return scored.reduce((sum, item) => sum + Math.max(0, item.probability), 0)
}
