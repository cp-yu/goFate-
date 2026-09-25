import { describe, expect, it } from 'vitest'
import {
  eligibleWeightTotal,

  filterEligible,
  pickMostLikely,
  recallByPool,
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
