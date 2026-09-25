import { describe, expect, it } from 'vitest'
import {
  eligibleWeightTotal,
  excludeConflictingWithKeys,
  excludeEventId,
  filterEligible,
  pickMostLikely,
  recallByPool,
  resolveConflicts,
  selectEventPool
} from '../src/game/events.ts'

import type { EventDescriptor, EventPools } from '../src/shared/types.ts'

function candidate(eventId: string, probability: number, conflictKeys: string[] = []) {
  return { event: { eventId, text: `事件 ${eventId}`, conflictKeys, source: 'sample' } as EventDescriptor, probability }
}

describe('单件最可能项选取', () => {
  it('多个合格候选取权重最高的一件', () => {
    const picked = pickMostLikely([candidate('e-a', 0.3), candidate('e-b', 0.9), candidate('e-c', 0.6)])
    expect(picked?.event.eventId).toBe('e-b')
  })

  it('权重并列时按事件标识稳定取一', () => {
    expect(pickMostLikely([candidate('e-b', 0.5), candidate('e-a', 0.5)])?.event.eventId).toBe('e-a')
  })

  it('空候选集返回空', () => {
    expect(pickMostLikely([])).toBeNull()
  })
})

describe('自主候选冲突消解', () => {
  it('高概率优先保留，被冲突者排除，无关候选保留', () => {
    const resolved = resolveConflicts([
      candidate('e-d', 0.1),
      candidate('e-c', 0.3, ['y']),
      candidate('e-b', 0.4, ['x']),
      candidate('e-a', 0.5, ['x'])
    ])
    expect(resolved.map((item) => item.event.eventId)).toEqual(['e-a', 'e-c', 'e-d'])
  })

  it('概率相同按事件标识稳定排序', () => {
    const resolved = resolveConflicts([candidate('e-b', 0.5, ['x']), candidate('e-a', 0.5, ['x'])])
    expect(resolved.map((item) => item.event.eventId)).toEqual(['e-a'])
  })
})

describe('玩家事件冲突排除', () => {
  it('补全后才得知的冲突标记仍排除共享标记的自主候选', () => {
    const remaining = excludeConflictingWithKeys([candidate('e-a', 0.5, ['x']), candidate('e-c', 0.3, ['y'])], ['x'])
    expect(remaining.map((item) => item.event.eventId)).toEqual(['e-c'])
  })

  it('排除玩家事件本身，避免同一事件重复入选', () => {
    const remaining = excludeEventId([candidate('evt-1', 0.9), candidate('e-c', 0.3)], 'evt-1')
    expect(remaining.map((item) => item.event.eventId)).toEqual(['e-c'])
  })
})

describe('单件选取的候选过滤', () => {
  it('低前提候选即使权重最高也被排除，合格候选中取最可能项', () => {
    const scored = filterEligible(
      [candidate('e-low', 0.9), candidate('e-ok', 0.4)],
      { 'e-low': 0.1, 'e-ok': 0.9 },
      0.5
    )
    expect(pickMostLikely(scored)?.event.eventId).toBe('e-ok')
  })
})

describe('发生前提过滤', () => {
  it('低于阈值的候选被排除，等于阈值保留', () => {
    const eligibility = { 'e-low': 0.2, 'e-edge': 0.5, 'e-high': 0.9 }
    const scored = [candidate('e-low', 0.9), candidate('e-edge', 0.05), candidate('e-high', 0.05)]
    const kept = filterEligible(scored, eligibility, 0.5)
    expect(kept.map((item) => item.event.eventId)).toEqual(['e-edge', 'e-high'])
    expect(eligibleWeightTotal(kept)).toBeCloseTo(0.1, 8)
  })

  it('缺失前提判断的候选视为不可发生', () => {
    const scored = [candidate('e-a', 0.9), candidate('e-b', 0.1)]
    expect(filterEligible(scored, { 'e-b': 0.8 }, 0.5).map((item) => item.event.eventId)).toEqual(['e-b'])
  })

  it('过滤不改变同轮去重与冲突消解结果', () => {
    const eligibility = { 'e-a': 0.9, 'e-b': 0.1, 'e-c': 0.9 }
    const scored = [candidate('e-a', 0.5, ['x']), candidate('e-b', 0.9, ['x']), candidate('e-c', 0.2)]
    const kept = resolveConflicts(filterEligible(scored, eligibility, 0.5))
    expect(kept.map((item) => item.event.eventId)).toEqual(['e-a', 'e-c'])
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
