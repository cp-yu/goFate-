import { describe, expect, it } from 'vitest'
import { createLifeDocument } from '../src/game/creation.ts'
import { startRound, retryRound, RoundError } from '../src/game/round.ts'
import { copyLife } from '../src/game/branches.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, generationResult, twoStageHandler, twoStageJev } from './support/ai.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import { sampleRules, testLabels } from './support/samples.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import type { EventInput } from './support/round-fixtures.ts'

function answersFor(config: {
  match?: { choice: string; probabilities?: Record<string, number> }
  matchSuccess?: { choice: string; probabilities?: Record<string, number> }
  matchFailure?: { choice: string; probabilities?: Record<string, number> }
  noul?: number
  autonomous?: string
}) {
  return twoStageHandler({
    p: config.noul ?? 0.7,
    success: (config.matchSuccess ?? config.match)?.choice,
    failure: (config.matchFailure ?? config.match)?.choice,
    autonomous: config.autonomous ?? 'no_event'
  })
}

describe('玩家轮不含自主事件', () => {
  it('玩家输入轮事件仅为尝试对应事件，自主候选不进入本轮执行', async () => {
    const events: EventInput[] = [
      { eventId: 'evt-job', text: '你接下一个艰难的项目', conflictKeys: ['career-crisis'], source: 'sample' },
      { eventId: 'evt-cat', text: '巷口的流浪猫', conflictKeys: ['animal'], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, 'evt-cat': 0, no_match: 0 } },
        noul: 0.9
      })
    )
    const llm = new FakeLlm(() => generationResult({ narrative: '项目推进' }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.95, 0.6, 0.95]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      intent: '开工坊',
      result: 'failure',
      successEvent: { eventId: 'evt-job' },
      failureEvent: { eventId: 'evt-job' },
      p: 0.9,
      r: 0.95
    })
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，但是失败了。你接下一个艰难的项目')
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    // 玩家轮第二轮只含双侧匹配与路由，不含自主选择
    expect(jev.requests[1]!.questions.some((question) => question.id === 'pick.autonomous')).toBe(false)
  })

  it('自主轮取最可能一件，不抽取数量也不追加候选', async () => {
    const events: EventInput[] = [
      { eventId: 'e-a', text: 'A', conflictKeys: ['x'], source: 'sample' },
      { eventId: 'e-b', text: 'B', conflictKeys: ['x'], source: 'sample' },
      { eventId: 'e-c', text: 'C', conflictKeys: [], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        autonomous: 'e-a'
      })
    )
    const llm = new FakeLlm(() => generationResult({ narrative: '生活继续' }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1, 0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['e-a'])
    expect(record.kind === 'round' && record.check).toBeNull()
  })

  it('骰子失败时只采用失败对应事件，成功对应事件不执行', async () => {
    const document = roundDocument([
      { eventId: 'evt-good', text: '工坊顺利开张', conflictKeys: [], source: 'sample' },
      { eventId: 'evt-bad', text: '工坊无人问津', conflictKeys: [], source: 'sample' }
    ])
    const jev = new FakeJev(
      answersFor({
        matchSuccess: { choice: 'evt-good', probabilities: { 'evt-good': 1, 'evt-bad': 0, no_match: 0 } },
        matchFailure: { choice: 'evt-bad', probabilities: { 'evt-bad': 1, 'evt-good': 0, no_match: 0 } },
        noul: 0.6
      })
    )
    const llm = new FakeLlm(() => {
      throw new Error('两侧都已匹配，不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.7, 0.5, 0.7]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      result: 'failure',
      successEvent: { eventId: 'evt-good', text: '工坊顺利开张' },
      failureEvent: { eventId: 'evt-bad', text: '工坊无人问津' }
    })
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，但是失败了。工坊无人问津')
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(llm.requests.length).toBe(0)
  })

  it('失败侧无候选且补全为空时，叙事省略事件句', async () => {
    const document = roundDocument([
      { eventId: 'evt-good', text: '工坊顺利开张', conflictKeys: [], source: 'sample' }
    ])
    const jev = new FakeJev(
      answersFor({
        matchSuccess: { choice: 'evt-good', probabilities: { 'evt-good': 1, no_match: 0 } },
        matchFailure: { choice: 'no_match', probabilities: { no_match: 1, 'evt-good': 0 } },
        noul: 0.6
      })
    )
    const llm = new FakeLlm(() => ({ currentEvent: null, effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.7, 0.5, 0.7]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      result: 'failure',
      failureEvent: { source: 'none', text: null }
    })
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，但是失败了。')
  })

  it('玩家 no_match 时即时补全承接本轮，不另选自主事件', async () => {
    const events: EventInput[] = [
      { eventId: 'evt-layoff', text: '裁员风声', conflictKeys: ['career-crisis'], source: 'sample' },
      { eventId: 'evt-cat', text: '流浪猫', conflictKeys: ['animal'], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'no_match', probabilities: { no_match: 1, 'evt-layoff': 0, 'evt-cat': 0 } },
        noul: 0.8
      })
    )
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '你在夜市摆开工坊摊位', conflictKeys: ['career-crisis'] },
        narrative: '摊位开张了'
      })
    )
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.2]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ result: 'success', successEvent: { source: 'llm' } })
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
  })
})

describe('介入检定保持原目标', () => {
  it('R 等于 P 时通过，失败不会被叙事改写', async () => {
    const document = roundDocument([
      { eventId: 'evt-job', text: '项目', conflictKeys: ['career'], source: 'sample' }
    ])
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, no_match: 0 } },
        noul: 0.7
      })
    )
    const llm = new FakeLlm(() => ({
      narrative: '其实他成功了（叙事试图翻案）',
      effects: [],
      derivedEvents: [],
      newNpcs: []
    }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.7, 0.5, 0.7]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ p: 0.7, r: 0.7, result: 'success' })
    // 固定句式由程序拼接，不得借生成文本改写检定结果
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，成功了。项目')

    const document2 = roundDocument([
      { eventId: 'evt-job', text: '项目', conflictKeys: ['career'], source: 'sample' }
    ])
    const jev2 = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, no_match: 0 } },
        noul: 0.7
      })
    )
    const llm2 = new FakeLlm(() => generationResult({ narrative: '叙事声称成功' }))
    const env2 = makeRoundEnvironment(document2, { jev: jev2, llm: llm2, random: sequenceRandom([0.71, 0.5, 0.71]) })
    const committed2 = await startRound(document2, { text: '开工坊', timespanId: 'y1' }, env2.env)
    const record2 = committed2.nodes.at(-1)!.record
    expect(record2.kind === 'round' && record2.check).toMatchObject({ p: 0.7, r: 0.71, result: 'failure' })
    expect(record2.kind === 'round' && record2.narrative).toBe('林晚尝试了开工坊，但是失败了。项目')
  })

  it('no_match 即时补全沿用同一次 P，不重新裁定', async () => {
    const document = roundDocument([])
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'no_match', probabilities: { no_match: 1 } },
        noul: 0.6
      })
    )
    const llm = new FakeLlm(() => generationResult({ currentEvent: { text: '摆摊的第一天', conflictKeys: [] }, narrative: '第一天结束了' }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.6, 0.5, 0.6]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      p: 0.6,
      r: 0.6,
      result: 'success',
      successEvent: { source: 'llm', text: '摆摊的第一天' },
      failureEvent: { source: 'none', text: null }
    })
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，成功了。摆摊的第一天')
    const noulRequests = jev.requests.filter((request) => request.questions.some((question) => question.id === 'success'))
    expect(noulRequests).toHaveLength(1)
  })

  it('非法 P 不产生检定也不写节点', async () => {
    const document = roundDocument([])
    const jev = twoStageJev({ p: 1.5 })
    const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5, 0.5]) })
    await expect(startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)).rejects.toThrow(
      /非法成功概率/
    )
    expect(env.current().pendingRound).not.toBeNull()
    expect(env.current().pendingRound!.check).toBeNull()
    expect(env.current().nodes).toHaveLength(1)
  })

  it('玩家输入的意图与限制作为同一段文本进入两次判断，自主轮无输入', async () => {
    const document = roundDocument([{ eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }])
    const jev = new FakeJev(answersFor({ match: { choice: 'evt-job' }, noul: 0.5 }))
    const llm = new FakeLlm(() => ({ narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.4, 0.5, 0.4]) })
    await startRound(document, { text: '开工坊，但不能借债', timespanId: 'y1' }, env.env)
    expect(jev.requests).toHaveLength(2)
    for (const request of jev.requests) expect((request.state as { input: string }).input).toBe('开工坊，但不能借债')
    const matchQuestion = jev.requests[1]!.questions.find((question) => question.id === 'match.success')
    expect(JSON.stringify(matchQuestion!.instructions)).toContain('不能借债')

    const document2 = roundDocument([])
    const jev2 = new FakeJev(answersFor({}))
    const llm2 = new FakeLlm(() => ({ narrative: '平静的一轮', effects: [], derivedEvents: [], newNpcs: [] }))
    const env2 = makeRoundEnvironment(document2, { jev: jev2, llm: llm2, random: sequenceRandom([0.1, 0.5]) })
    const autonomous = await startRound(document2, { timespanId: 'y1' }, env2.env)
    expect(autonomous.nodes.at(-1)!.record.kind === 'round' && autonomous.nodes.at(-1)!.record.input).toBeNull()
  })
})

describe('新分支只为新尝试投骰', () => {
  it('复制后新轮重新抽样，历史骰值保持不变', async () => {
    const document = roundDocument([{ eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }])
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, no_match: 0 } },
        noul: 0.5
      })
    )
    const llm = new FakeLlm(() => ({ narrative: '第一轮', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.4, 0.5, 0.4]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const originalRecord = committed.nodes.at(-1)!.record
    expect(originalRecord.kind === 'round' && originalRecord.check!.r).toBe(0.4)

    const branch = copyLife({ source: committed, idGen: deterministicIdGen('c') })
    const jev2 = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, no_match: 0 } },
        noul: 0.5
      })
    )
    const llm2 = new FakeLlm(() => ({ narrative: '新分支一轮', effects: [], derivedEvents: [], newNpcs: [] }))
    const env2 = makeRoundEnvironment(branch, { jev: jev2, llm: llm2, random: sequenceRandom([0.9, 0.5, 0.9]) })
    const branchCommitted = await startRound(branch, { text: '再试一次', timespanId: 'y1' }, env2.env)
    const branchRecord = branchCommitted.nodes.at(-1)!.record
    expect(branchRecord.kind === 'round' && branchRecord.check!.r).toBe(0.9)
    expect(originalRecord.kind === 'round' && originalRecord.check!.r).toBe(0.4)
  })

  it('观察期不能介入但可以纯自主推进', async () => {
    const document = createLifeDocument({
      config: { kind: 'birth', name: '小满', gender: '女', personality: '好奇', buffs: [], desire: 10 },
      rules: sampleRules,
      events: [],
      labels: testLabels,
      idGen: deterministicIdGen('b')
    })
    const jev = new FakeJev(answersFor({}))
    const llm = new FakeLlm(() => ({ narrative: '婴儿的生活', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1, 0.5, 0.5]) })
    await expect(
      startRound(document, { text: '学走路', timespanId: 'y1' }, env.env)
    ).rejects.toMatchObject({ phase: '判断' })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    expect(committed.nodes.at(-1)!.record.kind === 'round' && committed.nodes.at(-1)!.record.input).toBeNull()
  })

  it('已有进行中轮次时不能开新一轮，无 pending 时不能重试', async () => {
    const document = roundDocument([])
    const jev = new FakeJev(() => {
      throw new Error('Jev 不可用')
    })
    const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5]) })
    await expect(startRound(document, { timespanId: 'y1' }, env.env)).rejects.toBeInstanceOf(Error)
    expect(env.current().pendingRound).not.toBeNull()
    await expect(
      startRound(
        env.current(),
        { timespanId: 'y1' },
        makeRoundEnvironment(env.current(), { jev: new FakeJev(answersFor({})), random: sequenceRandom([0.5, 0.5]) }).env
      )
    ).rejects.toThrow(/进行中的一轮/)
    await expect(retryRound(roundDocument([]), makeRoundEnvironment(roundDocument([]), { jev: new FakeJev(answersFor({})), random: sequenceRandom([0.5]) }).env)).rejects.toBeInstanceOf(RoundError)
  })
})

describe('玩家首轮同时得到 P 和双侧画像', () => {
  it('首轮返回 P 与处境、成功、失败画像；第二轮只做匹配，不改变已固定 P', async () => {
    const document = roundDocument([{ eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }])
    const jev = twoStageJev({ p: 0.3, success: 'evt-job', failure: 'no_match' })
    const llm = new FakeLlm(() => ({ currentEvent: null, effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.2]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const [first, second] = jev.requests.map((request) => request.questions.map((question) => question.id))
    expect(first).toContain('success')
    expect(first!.filter((id) => id.startsWith('context.'))).toHaveLength(8)
    expect(first!.filter((id) => id.startsWith('outcome.success.'))).toHaveLength(8)
    expect(first!.filter((id) => id.startsWith('outcome.failure.'))).toHaveLength(8)
    expect(second!.sort()).toEqual(['match.failure', 'match.success', 'needsDerivedEvents', 'needsWorldGeneration'])
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ p: 0.3, r: 0.2, result: 'success', successEvent: { eventId: 'evt-job' } })
  })
})

describe('骰中侧才即时补全', () => {
  it('双侧 no_match 且骰子失败时只为失败侧调用补全，不改变已固定 P/R', async () => {
    const document = roundDocument([])
    const jev = twoStageJev({ p: 0.4 })
    const llm = new FakeLlm(() => ({ currentEvent: { text: '被拒之门外', conflictKeys: [] }, effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.9]) })
    const committed = await startRound(document, { text: '去大城市闯荡', timespanId: 'y1' }, env.env)
    expect(llm.requests).toHaveLength(1)
    expect(llm.requests[0]!.user).toMatchObject({ completionSide: 'failure', generateCurrentEvent: true, fixedCheck: { p: 0.4, r: 0.9 } })
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      p: 0.4,
      r: 0.9,
      result: 'failure',
      successEvent: { source: 'none' },
      failureEvent: { source: 'llm', text: '被拒之门外' }
    })
  })
})

describe('事件效果只应用一次', () => {
  it('采用事件的完整整数效果各维一次结算并钳制，不发起任何贡献问题', async () => {
    const effects = { intellect: 0, physique: 0, wealth: 2, charm: 0, joy: -9 }
    const document = roundDocument([{ eventId: 'evt-good', text: '工坊顺利开张', conflictKeys: [], source: 'sample', effects }])
    const before = document.nodes[0]!.snapshot.protagonist.abilities
    const jev = twoStageJev({ p: 0.9, success: 'evt-good', failure: 'no_match' })
    const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.1]) })
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const node = committed.nodes.at(-1)!
    expect(node.record.kind === 'round' && node.record.appliedEffects).toEqual(effects)
    expect(node.snapshot.protagonist.abilities).toMatchObject({ wealth: before.wealth! + 2, joy: 0, intellect: before.intellect })
    // 能力效果来自事件静态数据：Score 只用于首轮画像轴，第二轮不含任何能力评分问题
    expect(jev.requests[1]!.questions.some((question) => question.type === 'score')).toBe(false)
  })
})

describe('自主轮允许平淡时间', () => {
  it('第二轮 no_event 记录平淡时间，不生成事件、不抽样替代，也不调用 LLM', async () => {
    const document = roundDocument([
      { eventId: 'evt-a', text: '升学', conflictKeys: [], source: 'sample' },
      { eventId: 'evt-b', text: '搬家', conflictKeys: [], source: 'sample' }
    ])
    const jev = twoStageJev({ autonomous: 'no_event' })
    const llm = new FakeLlm(() => {
      throw new Error('平淡轮不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(record.kind === 'round' && record.narrative).toBe('这是平淡的 1 年，什么都没发生。')
    expect(jev.requests).toHaveLength(2)
    const pick = jev.requests[1]!.questions.find((question) => question.id === 'pick.autonomous')!
    expect(Object.keys(pick.criteria as Record<string, string>).sort()).toEqual(['evt-a', 'evt-b', 'no_event'])
  })

  it('第二轮候选受可配置 K 限制', async () => {
    const document = roundDocument(Array.from({ length: 40 }, (_, index) => ({ eventId: `evt-${index}`, text: `事件 ${index}`, conflictKeys: [], source: 'sample' as const })))
    for (const k of [undefined, 5]) {
      const jev = twoStageJev()
      const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([]) })
      await startRound(document, { timespanId: 'y1' }, { ...env.env, recallK: k })
      const pick = jev.requests[1]!.questions.find((question) => question.id === 'pick.autonomous')!
      expect(Object.keys(pick.criteria as Record<string, string>)).toHaveLength((k ?? 32) + 1)
    }
  })
})
