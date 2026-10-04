import { describe, expect, it } from 'vitest'
import { runAdvanceRequest, retryRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, derivedDraft, generationResult, twoStageHandler } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import type { EventInput } from './support/round-fixtures.ts'

function routingJev(options: { derived?: boolean; world?: boolean; autonomous?: string } = {}) {
  return twoStageHandler({ p: 0.8, autonomous: options.autonomous ?? 'evt-a', derived: options.derived, worldGeneration: options.world })
}

const catalog: EventInput[] = [
  { eventId: 'evt-a', text: '一件已有小事', conflictKeys: [], source: 'remake', sourceRef: '940' }
]

describe('LLM 路由控制生成调用', () => {
  it('生成路由均为假时不调用 LLM，事件原文进入记录', async () => {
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
      jev: new FakeJev(routingJev({ autonomous: 'no_event' })),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    expect(llm.requests.length).toBe(0)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.narrative).toBe('这是平淡的 1 年，什么都没发生。')
  })

  it('衍生事件进入后续候选且不新增本次 LLM 调用', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() =>
      generationResult({
        derivedEvents: [
          derivedDraft('有人邀请你长期合作', { relatedCharacters: ['陈舟'], cause: '即兴发挥中展现了可靠的判断', conditions: ['两人仍在同一座城市'] })
        ]
      })
    )
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(routingJev({ derived: true })),
      llm,
      random: sequenceRandom([0.4, 0.4, 0.5])
    })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    // 同一子步只调用一次结构化生成，且自主轮不要求生成当前事件
    expect(llm.requests.length).toBe(1)
    expect(llm.requests[0]!.user).toMatchObject({
      generateCurrentEvent: false,
      generateDerivedEvents: true,
      judgment: { autonomousEventId: 'evt-a', successEventId: null, failureEventId: null, needsDerivedEvents: true, needsWorldGeneration: false },
      selectedEvents: [document.eventCatalog[0]]
    })
    // 衍生事件不在本轮发生，但已进入候选
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['evt-a'])
    const derivedEntry = committed.eventCatalog.find((event) => event.text === '有人邀请你长期合作')
    expect(derivedEntry).toMatchObject({
      relatedCharacters: ['陈舟'],
      cause: '即兴发挥中展现了可靠的判断',
      conditions: '两人仍在同一座城市'
    })
    expect(committed.eventCatalog.some((event) => event.text === '有人邀请你长期合作')).toBe(true)
    expect(committed.nodes.at(-1)!.snapshot.candidateEventIds).not.toContain('有人邀请你长期合作')
  })

  it('只请求即时补全时拒绝越权衍生事件或标签，重试不重算裁决', async () => {
    for (const unauthorized of [
      { derivedEvents: [derivedDraft('未授权的合作机会')] },
      { newLabels: [{ id: 'extra', name: '未授权标签', parentId: 'work' }] }
    ]) {
      const document = roundDocument(catalog)
      let attempts = 0
      const llm = new FakeLlm(() => generationResult({
        currentEvent: { text: '本轮即时事件', conflictKeys: [] },
        ...(attempts++ === 0 ? unauthorized : {})
      }))
      const jev = new FakeJev(routingJev())
      const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3]) })
      await expect(runAdvanceRequest(document, { text: '找点事做', timespanId: 'y1' }, env.env)).rejects.toThrow(/未要求/)
      const pending = env.current().pendingRound!
      expect(pending).toMatchObject({ phase: '补全', check: { p: 0.8, r: 0.3 } })
      expect(env.current().eventCatalog).toEqual(document.eventCatalog)
      expect(env.current().eventLabels).toEqual(document.eventLabels)
      const committed = await retryRound(env.current(), env.env)
      expect(jev.requests).toHaveLength(2)
      expect(committed.eventCatalog).toEqual(document.eventCatalog)
      expect(committed.nodes.at(-1)!.record).toMatchObject({ check: { p: 0.8, r: 0.3 }, derivedEventRefs: [] })
    }
  })

  it('只请求衍生事件时拒绝越权当前事件', async () => {
    const document = roundDocument(catalog)
    const llm = new FakeLlm(() => generationResult({ currentEvent: { text: '未授权当前事件', conflictKeys: [] } }))
    const env = makeRoundEnvironment(document, { jev: new FakeJev(routingJev({ derived: true })), llm, random: sequenceRandom([]) })
    await expect(runAdvanceRequest(document, { timespanId: 'y1' }, env.env)).rejects.toThrow(/未要求/)
    expect(env.current().nodes).toHaveLength(document.nodes.length)
    expect(env.current().pendingRound?.phase).toBe('补全')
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
      jev: new FakeJev(routingJev()),
      llm,
      random: sequenceRandom([0.3, 0.3, 0.3, 0.3])
    })
    await expect(
      runAdvanceRequest(env.current(), { text: '找点事做', timespanId: 'y1' }, env.env)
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
        derivedEvents: [derivedDraft('有人邀请你长期合作', { conditions: ['合作邀请未被拒绝'] })]
      })
    )
    let pickedDerived = false
    const jev = new FakeJev(
      twoStageHandler({
        derived: true,
        autonomous: (ids) => (pickedDerived ? ids.find((id) => id !== 'evt-a' && id !== 'no_event')! : 'evt-a')
      })
    )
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
