import { AXIS_MAX, PROFILE_AXES, labelLineage } from '../shared/schema.ts'
import type { AxisRange, EventDescriptor, EventLabel, EventPoolId, EventPools, PointProfile, RangeProfile } from '../shared/types.ts'
import { randomInt, type RandomSource } from './random.ts'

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

export const DEFAULT_RECALL_K = 32

/** 当前值到事件轴区间的归一化距离：不限或落在区间内为零，区间外取到最近边界 */
export function axisDistance(range: AxisRange, value: number): number {
  if (range === null) return 0
  const [min, max] = range
  return value < min ? (min - value) / AXIS_MAX : value > max ? (value - max) / AXIS_MAX : 0
}

export function profileDistance(profile: RangeProfile, point: PointProfile): number {
  let sum = 0
  for (const axis of PROFILE_AXES) {
    const value = point[axis]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > AXIS_MAX) {
      throw new Error(`当前画像轴 ${axis} 缺失或越界，本次召回失败`)
    }
    sum += axisDistance(profile[axis], value) ** 2
  }
  return Math.sqrt(sum / PROFILE_AXES.length)
}

export interface RecallQuery {
  context: PointProfile
  labels: string[]
  /** 玩家轮某一侧的意图结果画像与标签；缺省为自主轮 */
  outcome?: PointProfile
  outcomeLabels?: string[]
}

export interface RecalledCandidate {
  event: EventDescriptor
  labelFallback: boolean
  distance: number
}

/** 事件标签（含推导祖先）覆盖当前全部标签即为全覆盖 */
function coversAll(event: EventDescriptor, labels: ReadonlyMap<string, EventLabel>, current: string[]): boolean {
  return current.every((label) => labelLineage(labels, label).some((ancestor) => event.labels.includes(ancestor)))
}

function shuffleTies(items: RecalledCandidate[], random: RandomSource): RecalledCandidate[] {
  const sorted = [...items].sort((a, b) => a.distance - b.distance)
  const result: RecalledCandidate[] = []
  for (let start = 0; start < sorted.length; ) {
    let end = start + 1
    while (end < sorted.length && sorted[end]!.distance === sorted[start]!.distance) end += 1
    const group = sorted.slice(start, end)
    for (let index = group.length - 1; index > 0; index -= 1) {
      const swap = randomInt(random, 0, index)
      ;[group[index], group[swap]] = [group[swap]!, group[index]!]
    }
    result.push(...group)
    start = end
  }
  return result
}

/** 标签优先、数值补位的有限候选召回；只缩小第二轮候选集，不决定发生 */
export function recallCandidates(
  pool: EventDescriptor[],
  labels: ReadonlyMap<string, EventLabel>,
  query: RecallQuery,
  options: { k?: number; random: RandomSource }
): RecalledCandidate[] {
  const k = options.k ?? DEFAULT_RECALL_K
  const current = [...query.labels, ...(query.outcomeLabels ?? [])]
  const covered: RecalledCandidate[] = []
  const partial: RecalledCandidate[] = []
  for (const event of pool) {
    const context = profileDistance(event.contextProfile, query.context)
    const distance = query.outcome
      ? Math.sqrt((context ** 2 + profileDistance(event.outcomeProfile, query.outcome) ** 2) / 2)
      : context
    const full = event.labels.length > 0 && coversAll(event, labels, current)
    ;(full ? covered : partial).push({ event, labelFallback: !full, distance })
  }
  const regular = shuffleTies(covered, options.random).slice(0, k)
  const fallback = regular.length < k ? shuffleTies(partial, options.random).slice(0, k - regular.length) : []
  return [...regular, ...fallback]
}
