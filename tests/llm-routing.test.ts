import { describe, expect, it } from 'vitest'
import { runAdvanceRequest, retryRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import type { JevAnswerLike } from './support/round-fixtures.ts'
import type { EventDescriptor } from '../src/shared/types.ts'

function routingJev(options: {
  current?: boolean
  derived?: boolean
  world?: boolean
  eligibility?: Record<string, number>
}) {
  return (_state: unknown, questions: { id: string }[]) => {
    const result: Record<string, JevAnswerLike> = {}
    for (const question of questions) {
      if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
      else if (question.id === 'match') result.match = choiceAnswer('no_match', { no_match: 1 })
      else if (question.id === 'success') result.success = noulAnswer(0.8)
      else if (question.id === 'weights') result.weights = choiceAnswer('evt-a', { 'evt-a': 1 })
      else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) {
        const eventId = question.id.slice('elig.'.length)
        result[question.id] = noulAnswer(options.eligibility?.[eventId] ?? 0.9)
      } else if (question.id === 'needsCurrentEventGeneration') result[question.id] = noulAnswer(options.current ? 1 : 0)
      else if (question.id === 'needsDerivedEvents') result[question.id] = noulAnswer(options.derived ? 1 : 0)
      else if (question.id === 'needsWorldGeneration') result[question.id] = noulAnswer(options.world ? 1 : 0)
    }
    return result
  }
}

const catalog: EventDescriptor[] = [
  { eventId: 'evt-a', text: '一件已有小事', conflictKeys: [], source: 'remake', sourceRef: '940' }
]

describe('LLM 路由控制生成调用', () => {
  it('三个路由均为假时不调用 LLM，事件原文进入记录', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() => {
      throw new Error('不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({})),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    expect(llm.requests.length).toBe(0)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.narrative).toBe('一件已有小事')
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['evt-a'])
  })

  it('零事件且无生成路由时记录平淡模板', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() => {
      throw new Error('不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({ eligibility: { 'evt-a': 0.01 } })),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    expect(llm.requests.length).toBe(0)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.narrative).toBe('这是平淡的 1 年，什么都没发生。')
  })

  it('当前事件生成是本子步必选事件且 N=0 时提升为一', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '命运安排的偶遇', conflictKeys: [] },
        narrative: '偶遇发生了'
      })
    )
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({ current: true, eligibility: { 'evt-a': 0.01 } })),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.generatedEvent).toMatchObject({ text: '命运安排的偶遇' })
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(record.kind === 'round' && record.actualEventCount).toBe(1)
    expect(record.kind === 'round' && record.narrative).toBe('偶遇发生了')
    expect(llm.requests.length).toBe(1)
  })

  it('衍生事件进入后续候选且不新增本次 LLM 调用', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '一次即兴发挥', conflictKeys: [] },
        narrative: '即兴发挥带来后续可能',
        derivedEvents: [{ text: '有人邀请你长期合作', conflictKeys: ['market'] }]
      })
    )
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({ current: true, derived: true })),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    // 同一子步只调用一次结构化生成
    expect(llm.requests.length).toBe(1)
    // 衍生事件不在本轮发生，但已进入候选
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(committed.eventCatalog.some((event) => event.text === '有人邀请你长期合作')).toBe(true)
    expect(committed.nodes.at(-1)!.snapshot.candidateEventIds).not.toContain('有人邀请你长期合作')
  })

  it('生成失败后重试沿用固定检定结果', async () => {
    const document = roundDocument(catalog)
    let generationCalls = 0
    const llm = new FakeLlm(() => {
      generationCalls += 1
      if (generationCalls === 1) throw new Error('生成服务不可用')
      return generationResult({ currentEvent: { text: '重试后的偶遇', conflictKeys: [] }, narrative: '偶遇达成' })
    })
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({ current: true })),
      llm,
      random: sequenceRandom([0.3, 0.3, 0.3, 0.3])
    })
    await expect(
      runAdvanceRequest(env.current(), { text: '找点事做', constraints: [], timespanId: 'y1' }, env.env)
    ).rejects.toThrow('生成服务不可用')
    const failed = env.current()
    expect(failed.pendingRound).not.toBeNull()
    expect(failed.pendingRound?.playerEvent).toMatchObject({ p: 0.8, r: 0.3 })

    const committed = await retryRound(failed, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.playerEvent).toMatchObject({ p: 0.8, r: 0.3 })
    expect(record.kind === 'round' && record.generatedEvent).toMatchObject({ text: '重试后的偶遇' })
  })
})
