import { describe, expect, it } from 'vitest'
import {
  DEFAULT_RECALL_K,
  axisDistance,
  profileDistance,
  recallCandidates,
  recallByPool,
  selectEventPool
} from '../src/game/events.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { staticData, testLabels } from './support/samples.ts'
import type { EventDescriptor, EventPools, PointProfile, RangeProfile } from '../src/shared/types.ts'

const labels = new Map(testLabels.map((label) => [label.id, label]))
const here: PointProfile = { stage: 5, capability: 5, resources: 5, relations: 5, pressure: 5, change: 5 }

function profiled(eventId: string, eventLabels: string[], context: Partial<RangeProfile> = {}, outcome: Partial<RangeProfile> = {}): EventDescriptor {
  const base = staticData({ labels: eventLabels })
  return {
    eventId,
    text: `事件 ${eventId}`,
    conflictKeys: [],
    source: 'sample',
    ...base,
    contextProfile: { ...base.contextProfile, ...context },
    outcomeProfile: { ...base.outcomeProfile, ...outcome }
  }
}

describe('区间距离', () => {
  it('区间内或不限为零，区间外取到最近边界的归一化差，总距离为六轴 RMS', () => {
    expect(axisDistance(null, 9)).toBe(0)
    expect(axisDistance([3, 6], 4)).toBe(0)
    expect(axisDistance([3, 6], 8)).toBeCloseTo(0.2, 10)
    expect(axisDistance([3, 6], 0)).toBeCloseTo(0.3, 10)
    const event = profiled('e', ['life'], { stage: [0, 3], pressure: [9, 10] })
    expect(profileDistance(event.contextProfile, here)).toBeCloseTo(Math.sqrt((0.2 ** 2 + 0.4 ** 2) / 6), 10)
  })

  it('当前轴缺失或越界时召回失败，不以零距离替代', () => {
    const event = profiled('e', ['life'])
    expect(() => profileDistance(event.contextProfile, { ...here, change: 11 })).toThrow(/change/)
    const { stage: _s, ...partial } = here
    expect(() => profileDistance(event.contextProfile, partial as PointProfile)).toThrow(/stage/)
  })
})

describe('全覆盖优先于更近的部分覆盖', () => {
  const pool = [
    profiled('e-full', ['work', 'social'], { stage: [0, 1] }),
    profiled('e-near', ['layoff']),
    profiled('e-far', ['social'], { stage: [9, 10] })
  ]
  const query = { context: here, labels: ['layoff', 'social'] }

  it('全覆盖事件先进入常规候选，部分覆盖只在不足 K 时作为 fallback 补位', () => {
    expect(
      recallCandidates(pool, labels, query, { k: 1, random: sequenceRandom([0.5]) }).map((item) => [item.event.eventId, item.labelFallback])
    ).toEqual([['e-full', false]])
    expect(
      recallCandidates(pool, labels, query, { k: 2, random: sequenceRandom([0.5]) }).map((item) => [item.event.eventId, item.labelFallback])
    ).toEqual([['e-full', false], ['e-near', true]])
  })

  it('候选不足 K 时保持不足数量，默认 K 为 32', () => {
    expect(DEFAULT_RECALL_K).toBe(32)
    expect(recallCandidates(pool, labels, query, { random: sequenceRandom([0.5]) })).toHaveLength(3)
  })

  it('空标签兼容事件只能作为 fallback，不伪装全覆盖', () => {
    const compat = { ...profiled('e-compat', []), compat: true as const }
    const result = recallCandidates([compat, pool[0]!], labels, query, { k: 2, random: sequenceRandom([0.5]) })
    expect(result.map((item) => [item.event.eventId, item.labelFallback])).toEqual([['e-full', false], ['e-compat', true]])
  })

  it('完全相同距离由注入的随机源打散，而非按事件 id 固定', () => {
    const ties = [profiled('e-a', ['life']), profiled('e-b', ['life']), profiled('e-c', ['life'])]
    const pick = (value: number) =>
      recallCandidates(ties, labels, { context: here, labels: ['life'] }, { k: 1, random: sequenceRandom([value, value, value]) })[0]!.event.eventId
    expect(new Set([pick(0), pick(0.99)]).size).toBe(2)
  })
})

describe('玩家两侧分别检索', () => {
  it('成功、失败以各自结果画像与标签独立召回，距离为处境与意图距离的 RMS', () => {
    const pool = [
      profiled('e-win', ['work'], {}, { resources: [8, 10] }),
      profiled('e-lose', ['layoff'], {}, { resources: [0, 2] })
    ]
    const success = { ...here, resources: 9 }
    const failure = { ...here, resources: 1 }
    const pickSide = (outcome: PointProfile, sideLabels: string[]) =>
      recallCandidates(pool, labels, { context: here, labels: [], outcome, outcomeLabels: sideLabels }, { k: 1, random: sequenceRandom([0.5]) })
    expect(pickSide(success, ['work'])[0]!.event.eventId).toBe('e-win')
    expect(pickSide(failure, ['layoff'])[0]!.event.eventId).toBe('e-lose')
    // 距离组合：Dcontext=0，Dintent=到 [8,10] 的差 0.7/√6 ⇒ Dplayer=Dintent/√2
    const distance = recallCandidates([pool[0]!], labels, { context: here, labels: [], outcome: { ...here, resources: 1 }, outcomeLabels: [] }, { random: sequenceRandom([0.5]) })[0]!
    expect(distance.distance).toBeCloseTo(Math.sqrt((0 + (0.7 / Math.sqrt(6)) ** 2) / 2), 10)
  })
})

function event(id: string): EventDescriptor {
  return { eventId: id, text: `事件 ${id}`, conflictKeys: [], source: 'remake', sourceRef: '1' }
}

const pools: EventPools = {
  'child-observation': ['evt-child', 'evt-sample'],
  intervention: ['evt-adult', 'evt-shared', 'evt-sample']
}

describe('年龄粗召回池', () => {
  it('按请求起始年龄选池：观察期选儿童池，9 岁起选 9 岁以上池', () => {
    expect(selectEventPool(pools, 0)).toBe('child-observation')
    expect(selectEventPool(pools, 8)).toBe('child-observation')
    expect(selectEventPool(pools, 9)).toBe('intervention')
    expect(selectEventPool(pools, 40)).toBe('intervention')
  })

  it('池召回只保留候选目录与所选池的交集', () => {
    const catalog = [event('evt-child'), event('evt-adult'), event('evt-shared'), event('evt-sample')]
    const candidateIds = ['evt-child', 'evt-adult', 'evt-shared', 'evt-sample']
    expect(recallByPool(catalog, candidateIds, pools, 'child-observation').map((item) => item.eventId)).toEqual([
      'evt-child',
      'evt-sample'
    ])
    expect(recallByPool(catalog, candidateIds, pools, 'intervention').map((item) => item.eventId)).toEqual([
      'evt-adult',
      'evt-shared',
      'evt-sample'
    ])
    // 未提供池时退回全量候选（兼容无池环境）
    expect(recallByPool(catalog, candidateIds, undefined, undefined)).toHaveLength(4)
  })
})
