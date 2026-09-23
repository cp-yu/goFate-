import { describe, expect, it } from 'vitest'
import {
  ELIGIBILITY_CHUNK_SIZE,
  ELIGIBILITY_CONCURRENCY,
  askCandidateWeights,
  askEventEligibility,
  buildStateContext,
  generationRoutingQuestions,
  routingFromAnswers,
  successQuestion
} from '../src/ai/questions.ts'
import type { EventDescriptor } from '../src/shared/types.ts'
import { FakeJev, choiceAnswer, noulAnswer } from './support/ai.ts'
import { roundDocument } from './support/round-fixtures.ts'
import type { JevAnswerLike } from './support/round-fixtures.ts'
import type { Snapshot } from '../src/shared/types.ts'

function childSnapshot(): Snapshot {
  const snapshot = roundDocument([]).nodes[0]!.snapshot
  return {
    ...snapshot,
    protagonist: { ...snapshot.protagonist, name: '小满', age: 5 },
    npcs: [{ name: '妈妈', age: 30 }],
    relationships: [{ npcName: '妈妈', description: '母女', sinceGameTimeYears: 0 }]
  }
}

function candidate(eventId: string, text: string): EventDescriptor {
  return { eventId, text, conflictKeys: [], source: 'remake', sourceRef: eventId.replace('evt-', '') }
}

describe('候选事件问题覆盖完整上下文', () => {
  it('前提问题携带儿童年龄、人物、关系、世界与颗粒度', async () => {
    const state = buildStateContext(childSnapshot(), '一座南方小城', 1)
    const candidates = [candidate('evt-layoff', '公司传出裁员的消息'), candidate('evt-cat', '巷口有一只受伤的流浪猫')]
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.1)
      }
      return result
    })
    const eligibility = await askEventEligibility(state, jev, candidates)

    expect(eligibility).toEqual({ 'evt-layoff': 0.1, 'evt-cat': 0.1 })
    expect(jev.requests.length).toBe(1)
    const request = jev.requests[0]!
    expect(request.state).toMatchObject({
      protagonist: { age: 5, name: '小满' },
      npcs: [{ name: '妈妈' }],
      relationships: [{ npcName: '妈妈' }],
      world: '一座南方小城',
      granularityYears: 1
    })
    const ids = request.questions.map((question) => question.id)
    expect(ids).toEqual(['elig.evt-layoff', 'elig.evt-cat'])
    for (const question of request.questions) {
      expect(question.type).toBe('noul')
      expect(JSON.stringify(question.instructions)).toMatch(/裁员|流浪猫/)
      expect(JSON.stringify(question.instructions)).toMatch(/年龄|granularityYears|world/)
    }
  })

  it('事件权重 Choice 与行动成功 P 是不同的问题和字段', async () => {
    const success = successQuestion({ text: '开一家小店', constraints: [], timespanId: 'y1' }, 1)
    expect(success.id).toBe('success')
    expect(success.type).toBe('noul')

    const state = buildStateContext(childSnapshot(), '小城', 1)
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'weights') result.weights = choiceAnswer('evt-a', { 'evt-a': 1 })
      }
      return result
    })
    await askCandidateWeights(state, jev, [candidate('evt-a', 'A 事件')])
    const weightsQuestion = jev.requests[0]!.questions[0]!
    expect(weightsQuestion.id).toBe('weights')
    expect(weightsQuestion.type).toBe('choice')
  })
})

describe('三类生成路由独立可消费', () => {
  it('路由问题为三个独立 Noul 且程序分别消费', () => {
    const questions = generationRoutingQuestions({
      candidateCount: 327,
      candidateSamples: ['你在摇篮里咿呀学语', '家人轮流抱着你看窗外的雪']
    })
    expect(questions.map((question) => question.id)).toEqual([
      'needsCurrentEventGeneration',
      'needsDerivedEvents',
      'needsWorldGeneration'
    ])
    for (const question of questions) {
      expect(question.type).toBe('noul')
    }
    const routing = routingFromAnswers({
      needsCurrentEventGeneration: noulAnswer(0.8),
      needsDerivedEvents: noulAnswer(0.2),
      needsWorldGeneration: noulAnswer(0.5)
    })
    expect(routing).toEqual({
      needsCurrentEventGeneration: true,
      needsDerivedEvents: false,
      needsWorldGeneration: true
    })
  })

  it('缺少路由答案时明确失败而不是伪造', () => {
    expect(() => routingFromAnswers({})).toThrow(/needsCurrentEventGeneration/)
  })

  it('轮次判断把三个路由独立写入待提交轮次', async () => {
    const { startRound } = await import('../src/game/round.ts')
    const { makeRoundEnvironment } = await import('./support/round-fixtures.ts')
    const { sequenceRandom } = await import('../src/game/random.ts')
    const document = roundDocument([candidate('evt-a', 'A 事件')])
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
        else if (question.id === 'weights') result.weights = choiceAnswer('evt-a', { 'evt-a': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id === 'needsCurrentEventGeneration') result[question.id] = noulAnswer(0.9)
        else if (question.id === 'needsDerivedEvents') result[question.id] = noulAnswer(0.1)
        else if (question.id === 'needsWorldGeneration') result[question.id] = noulAnswer(0)
      }
      return result
    })
    const { env, current } = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5, 0.5, 0.5, 0.5, 0.5]) })
    // 让轮次在判断后失败，读取 pending 中的路由结果
    let failed: unknown = null
    try {
      await startRound(document, { timespanId: 'y1' }, env)
    } catch (error) {
      failed = error
    }
    expect(failed).not.toBeNull()
    const pending = current().pendingRound
    expect(pending).not.toBeNull()
    expect(pending!.needsCurrentEventGeneration).toBe(true)
    expect(pending!.needsDerivedEvents).toBe(false)
    expect(pending!.needsWorldGeneration).toBe(false)
    expect(pending!.eventEligibility).toEqual({ 'evt-a': 0.9 })
    expect(pending!.eventWeights).toEqual({ 'evt-a': 1 })
  })
})

describe('候选超限仍保持覆盖', () => {
  it('超过分块大小的候选分多次询问且全部覆盖', async () => {
    const state = buildStateContext(childSnapshot(), '小城', 1)
    const candidates = Array.from({ length: ELIGIBILITY_CHUNK_SIZE * 2 + 50 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.5)
      }
      return result
    })
    const eligibility = await askEventEligibility(state, jev, candidates)
    expect(jev.requests.length).toBe(3)
    const askedIds = jev.requests.flatMap((request) => request.questions.map((question) => question.id)).sort()
    expect(askedIds.length).toBe(candidates.length)
    expect(new Set(askedIds).size).toBe(candidates.length)
    for (const candidateEvent of candidates) {
      expect(eligibility[candidateEvent.eventId]).toBe(0.5)
    }
  })
})

describe('前提分块的并发调度', () => {
  it('中间块失败时以最低失败块的原错误拒绝、停止派发且不产出部分结果', async () => {
    const state = buildStateContext(childSnapshot(), '小城', 1)
    // 5 块且并发上限 3：初始领取窗口确定性为块 {0,1,2}；第 0 块先失败后不得派发块 3/4
    const candidates = Array.from({ length: ELIGIBILITY_CHUNK_SIZE * 5 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    const askedChunks: number[] = []
    const jev = new FakeJev((_state, questions) => {
      const firstIndex = Number((questions[0]?.id ?? '').replace('elig.evt-', ''))
      const chunkIndex = Math.floor(firstIndex / ELIGIBILITY_CHUNK_SIZE)
      askedChunks.push(chunkIndex)
      // 第 0 块与第 1 块同时失败（不同文案）：最低块序号的错误必须胜出
      if (chunkIndex === 0) throw new Error('第零块供应商失败')
      if (chunkIndex === 1) throw new Error('第一块供应商失败')
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.7)
      }
      return result
    })
    await expect(askEventEligibility(state, jev, candidates)).rejects.toThrow('第零块供应商失败')
    // 停止派发：失败后不会领取窗口之外的块 3/4
    expect(Math.max(...askedChunks)).toBe(2)
  })

  it('并发上限不改变分块划分与逐候选覆盖', async () => {
    const state = buildStateContext(childSnapshot(), '小城', 1)
    const candidates = Array.from({ length: ELIGIBILITY_CHUNK_SIZE * 2 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    const seen: string[][] = []
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      seen.push(questions.map((question) => question.id))
      for (const question of questions) {
        if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.6)
      }
      return result
    })
    const eligibility = await askEventEligibility(state, jev, candidates)
    // 分块大小不变；每块请求数与串行基线一致（上限 3 不产生额外请求）
    expect(seen.length).toBe(Math.ceil(candidates.length / ELIGIBILITY_CHUNK_SIZE))
    expect(Object.keys(eligibility).length).toBe(candidates.length)
    expect(ELIGIBILITY_CONCURRENCY).toBe(3)
  })
})

describe('状态体量断言记忆化', () => {
  it('同一 state 引用重复断言结果一致且超限文案不变', async () => {
    const { buildStateContext, MAX_STATE_CHARS } = await import('../src/ai/questions.ts')
    const state = buildStateContext(childSnapshot(), '小城', 1)
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      }
      return result
    })
    const candidates = Array.from({ length: ELIGIBILITY_CHUNK_SIZE * 2 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    // 同一引用跨多次请求复用：结果稳定
    await askEventEligibility(state, jev, candidates)
    const second = await askEventEligibility(state, jev, candidates)
    expect(Object.keys(second).length).toBe(candidates.length)

    const oversized = { bulk: 'x'.repeat(MAX_STATE_CHARS + 1) }
    const { JevError } = await import('../src/ai/ports.ts')
    const { assertStateSize } = await import('../src/ai/questions.ts')
    const capture = async (): Promise<string> => {
      try {
        await Promise.resolve(assertStateSize(oversized))
        return '<no-throw>'
      } catch (error) {
        return error instanceof JevError ? error.message : `<wrong-type: ${String(error)}>`
      }
    }
    const expectedMessage = `本轮状态约 ${JSON.stringify(oversized).length} 字符，超出服务能力，不进行截断`
    const first = await capture()
    expect(first).toBe(expectedMessage)
    // 第二次走记忆化命中路径：仍必须以逐字相同的文案抛出
    const secondCall = await capture()
    expect(secondCall).toBe(expectedMessage)
  })
})

describe('生成路由题携带候选证据', () => {
  it('指令包含候选数量、样例与保守默认措辞', () => {
    const questions = generationRoutingQuestions({ candidateCount: 327, candidateSamples: ['你在摇篮里咿呀学语'] })
    const current = questions.find((question) => question.id === 'needsCurrentEventGeneration')!
    expect(String(current.instructions)).toContain('327 个候选事件')
    expect(String(current.instructions)).toContain('摇篮里咿呀学语')
    expect(String(current.instructions)).toContain('不应生成')
    const derived = questions.find((question) => question.id === 'needsDerivedEvents')!
    expect(String(derived.instructions)).toContain('候选证据')
    // 无候选时仍能构造
    const empty = generationRoutingQuestions()
    expect(String(empty[0]!.instructions)).toContain('没有任何候选事件')
  })
})
