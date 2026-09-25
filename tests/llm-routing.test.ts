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
      if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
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

  it('当前事件生成是本子步必选事件，不做候选选取', async () => {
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
    // 无玩家输入：叙事为生成事件原文
    expect(record.kind === 'round' && record.narrative).toBe('命运安排的偶遇')
    expect(llm.requests.length).toBe(1)
  })

  it('衍生事件进入后续候选且不新增本次 LLM 调用', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '一次即兴发挥', conflictKeys: [] },
        narrative: '即兴发挥带来后续可能',
        derivedEvents: [{
          text: '有人邀请你长期合作',
          conflictKeys: ['market'],
          relatedCharacters: ['陈舟'],
          cause: '即兴发挥中展现了可靠的判断',
          conditions: ['两人仍在同一座城市']
        }]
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
    const derivedEntry = committed.eventCatalog.find((event) => event.text === '有人邀请你长期合作')
    expect(derivedEntry).toMatchObject({
      relatedCharacters: ['陈舟'],
      cause: '即兴发挥中展现了可靠的判断',
      conditions: '两人仍在同一座城市'
    })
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
    expect(failed.pendingRound?.check).toMatchObject({ p: 0.8, r: 0.3 })

    const committed = await retryRound(failed, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ p: 0.8, r: 0.3 })
    expect(record.kind === 'round' && record.generatedEvent).toMatchObject({ text: '重试后的偶遇' })
  })
})

describe('衍生事件召回', () => {
  it('池过滤下本人生衍生候选仍可被后续轮召回复用', async () => {
    const catalog = [
      { eventId: 'evt-a', text: 'A 事件', conflictKeys: [], source: 'sample' as const }
    ]
    const pools = {
      'child-observation': [] as string[],
      intervention: ['evt-a']
    }
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() =>
      generationResult({
        narrative: '即兴发挥留下后续可能',
        derivedEvents: [{
          text: '有人邀请你长期合作',
          conflictKeys: [],
          relatedCharacters: [],
          cause: '即兴发挥中建立了信任',
          conditions: ['合作邀请未被拒绝']
        }]
      })
    )
    let pickedDerived = false
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, unknown> = {}
      for (const question of questions) {
        if (question.id === 'weights') {
          const criteria = Object.keys((question.criteria ?? {}) as Record<string, unknown>)
          const derived = criteria.find((id) => id !== 'evt-a')
          if (derived && pickedDerived) {
            result.weights = choiceAnswer(derived, { [derived]: 1 })
          } else {
            result.weights = choiceAnswer('evt-a', { 'evt-a': 1 })
          }
        } else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id === 'needsDerivedEvents') result[question.id] = noulAnswer(1)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.5, 0.5, 0.5, 0.5]), eventPools: pools })
    const round1 = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    const derivedEntry = round1.eventCatalog.find((event) => event.text === '有人邀请你长期合作')
    expect(derivedEntry?.source).toBe('derived')
    expect(round1.nodes.at(-1)!.snapshot.candidateEventIds).toContain(derivedEntry!.eventId)

    pickedDerived = true
    const round2 = await runAdvanceRequest(env.current(), { timespanId: 'y1' }, env.env)
    const record = round2.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([derivedEntry!.eventId])
  })
})
