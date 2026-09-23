import { describe, expect, it } from 'vitest'
import { sequenceRandom } from '../src/game/random.ts'
import {
  excludeConflictingWithKeys,
  excludeEventId,
  resolveConflicts,
  sampleAutonomous,
  sampleCount
} from '../src/game/events.ts'
import type { EventDescriptor, EventCountOption } from '../src/shared/types.ts'

function candidate(eventId: string, probability: number, conflictKeys: string[] = []) {
  return { event: { eventId, text: `事件 ${eventId}`, conflictKeys, source: 'sample' } as EventDescriptor, probability }
}

describe('本轮数量抽样', () => {
  const options: EventCountOption[] = [
    { id: 'few', name: '一两件事', min: 1, max: 2 },
    { id: 'busy', name: '多事之秋', min: 2, max: 4 }
  ]
  const distribution = { few: 0.2, busy: 0.8 }

  it('按分布抽样而不是始终取最高概率项', () => {
    expect(sampleCount(distribution, options, sequenceRandom([0.1, 0.9]))).toBe(2)
    expect(sampleCount(distribution, options, sequenceRandom([0.5, 0.9]))).toBe(4)
    expect(sampleCount(distribution, options, sequenceRandom([0.35, 0.2]))).toBe(2)
  })

  it('在选项范围内确定具体件数', () => {
    expect(sampleCount({ few: 1 }, options, sequenceRandom([0.0, 0.0]))).toBe(1)
    expect(sampleCount({ few: 1 }, options, sequenceRandom([0.0, 0.999]))).toBe(2)
    expect(sampleCount({ busy: 1 }, options, sequenceRandom([0.0, 0.0]))).toBe(2)
    expect(sampleCount({ busy: 1 }, options, sequenceRandom([0.0, 0.999]))).toBe(4)
  })

  it('分布不完整或非法时明确报错', () => {
    expect(() => sampleCount({}, options, sequenceRandom([0.5]))).toThrow(/数量/)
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

describe('无放回加权抽取', () => {
  it('不总是取概率最高项且同轮不重复', () => {
    const scored = [candidate('e-a', 0.5), candidate('e-b', 0.3), candidate('e-c', 0.2)]
    const first = sampleAutonomous(scored, 2, sequenceRandom([0.6, 0.9]))
    expect(first.map((item) => item.event.eventId)).toEqual(['e-b', 'e-c'])
  })

  it('候选不足时全选，不生成补足', () => {
    const scored = [candidate('e-a', 0.5), candidate('e-b', 0.5)]
    const picked = sampleAutonomous(scored, 4, sequenceRandom([]))
    expect(picked.map((item) => item.event.eventId)).toEqual(['e-a', 'e-b'])
  })

  it('空候选集允许零自主事件且不死循环', () => {
    expect(sampleAutonomous([], 3, sequenceRandom([0.1, 0.2, 0.3]))).toEqual([])
  })

  it('全部权重为零时等价均匀抽取并保留候选顺序', () => {
    const scored = [candidate('e-a', 0), candidate('e-b', 0), candidate('e-c', 0)]
    const picked = sampleAutonomous(scored, 1, sequenceRandom([0.9]))
    expect(picked.map((item) => item.event.eventId)).toEqual(['e-c'])
  })

  it('零名额直接返回空集', () => {
    expect(sampleAutonomous([candidate('e-a', 0.5)], 0, sequenceRandom([0.5]))).toEqual([])
  })
})
