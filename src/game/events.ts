import { randomInt, sampleIndex, type RandomSource } from './random.ts'
import type { EventCountOption, EventDescriptor } from '../shared/types.ts'

export interface ScoredCandidate {
  event: EventDescriptor
  probability: number
}

export function sampleCount(
  distribution: Record<string, number>,
  options: EventCountOption[],
  random: RandomSource
): number {
  const usable = options.filter((option) => {
    const probability = distribution[option.id]
    return probability !== undefined && probability > 0
  })
  if (usable.length === 0) {
    throw new Error(`事件数量分布没有可用的合法选项：${JSON.stringify(distribution)}`)
  }
  const index = sampleIndex(
    random,
    usable.map((option) => distribution[option.id]!)
  )
  const option = usable[index]!
  return randomInt(random, option.min, option.max)
}

function sharesConflictKey(left: EventDescriptor, right: EventDescriptor): boolean {
  return left.conflictKeys.some((key) => key !== '' && right.conflictKeys.includes(key))
}

export function resolveConflicts(scored: ScoredCandidate[]): ScoredCandidate[] {
  const ordered = [...scored].sort((left, right) => {
    if (right.probability !== left.probability) return right.probability - left.probability
    return left.event.eventId.localeCompare(right.event.eventId)
  })
  const kept: ScoredCandidate[] = []
  for (const item of ordered) {
    if (!kept.some((existing) => sharesConflictKey(existing.event, item.event))) {
      kept.push(item)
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

export function sampleAutonomous(scored: ScoredCandidate[], slots: number, random: RandomSource): ScoredCandidate[] {
  if (slots <= 0 || scored.length === 0) return []
  if (scored.length <= slots) return [...scored]
  const pool = [...scored]
  const picked: ScoredCandidate[] = []
  while (picked.length < slots && pool.length > 0) {
    const index = sampleIndex(
      random,
      pool.map((item) => item.probability)
    )
    picked.push(...pool.splice(index, 1))
  }
  return picked
}
