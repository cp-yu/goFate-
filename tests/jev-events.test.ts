import { describe, expect, it } from 'vitest'
import {
  askCandidateWeights,
  buildStateContext,
  eventEligibilityQuestion,
  generationRoutingQuestions,
  routingFromAnswers,
  successQuestion
} from '../src/ai/questions.ts'
import type { JevQuestion } from '../src/ai/ports.ts'
import type { EventDescriptor } from '../src/shared/types.ts'
import { FakeJev, choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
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
  it('判断批包含逐候选前提问题且指令携带事件文本与年龄语境', () => {
    const candidates = [candidate('evt-layoff', '公司传出裁员的消息'), candidate('evt-cat', '巷口有一只受伤的流浪猫')]
    const questions: JevQuestion[] = candidates.map(eventEligibilityQuestion)
    expect(questions.map((question) => question.id)).toEqual(['elig.evt-layoff', 'elig.evt-cat'])
    for (const question of questions) {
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
        if (question.id === 'weights') result.weights = choiceAnswer('evt-a', { 'evt-a': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, 5)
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
    // 路由要求生成当前事件：生成事件是必选事件，同批前提与权重不消费
    expect(pending!.eventEligibility).toEqual({})
    expect(pending!.eventWeights).toEqual({})
  })
})

describe('大量候选单请求全覆盖', () => {
  it('全部候选一次性提问、逐候选覆盖、缺失答案报原错误', async () => {
    const { startRound } = await import('../src/game/round.ts')
    const { makeRoundEnvironment } = await import('./support/round-fixtures.ts')
    const { sequenceRandom } = await import('../src/game/random.ts')
    const candidates = Array.from({ length: 250 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    const document = roundDocument(candidates)
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'weights') result.weights = choiceAnswer('evt-0', { 'evt-0': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.5)
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, 5)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const { env } = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env)
    // SystemOne 同一上下文支持多问题单次提问：判断批单请求覆盖全部候选前提
    expect(jev.requests.length).toBe(1)
    const askedIds = jev.requests[0]!.questions.map((question) => question.id)
    for (const candidateEvent of candidates) {
      expect(askedIds).toContain(`elig.${candidateEvent.eventId}`)
    }
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['evt-0'])
  })

  it('任一候选缺失答案时明确拒绝且文案不变', async () => {
    const { startRound } = await import('../src/game/round.ts')
    const { makeRoundEnvironment } = await import('./support/round-fixtures.ts')
    const { sequenceRandom } = await import('../src/game/random.ts')
    const candidates = Array.from({ length: 30 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    const document = roundDocument(candidates)
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'elig.evt-7') continue
        if (question.id === 'weights') result.weights = choiceAnswer('evt-0', { 'evt-0': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.5)
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, 5)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const { env } = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5]) })
    await expect(startRound(document, { timespanId: 'y1' }, env)).rejects.toThrow('缺少 evt-7 的发生前提判断')
  })
})

describe('状态体量断言记忆化', () => {
  it('同一 state 引用重复断言结果一致且超限文案不变', async () => {
    const { buildStateContext, MAX_STATE_CHARS } = await import('../src/ai/questions.ts')
    const state = buildStateContext(childSnapshot(), '小城', 1)
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'weights') result.weights = choiceAnswer('evt-0', { 'evt-0': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      }
      return result
    })
    const candidates = Array.from({ length: 200 }, (_, index) =>
      candidate(`evt-${index}`, `事件 ${index}`)
    )
    // 同一引用跨多次请求复用：结果稳定
    await askCandidateWeights(state, jev, candidates)
    const second = await askCandidateWeights(state, jev, candidates)
    expect(second['evt-0']).toBe(1)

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
