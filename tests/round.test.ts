import { describe, expect, it } from 'vitest'
import { createLifeDocument } from '../src/game/creation.ts'
import { startRound, retryRound, RoundError } from '../src/game/round.ts'
import { copyLife } from '../src/game/branches.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import { sampleRules } from './support/samples.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import type { EventDescriptor, JevAnswerLike } from './support/round-fixtures.ts'

function answersFor(config: {
  match?: { choice: string; probabilities: Record<string, number> }
  matchSuccess?: { choice: string; probabilities: Record<string, number> }
  matchFailure?: { choice: string; probabilities: Record<string, number> }
  noul?: number
  weights?: Record<string, number>
  score?: number
}): (state: unknown, questions: { id: string }[]) => Record<string, JevAnswerLike> {
  const score = config.score ?? 2
  return (_state, questions) => {
    const result: Record<string, JevAnswerLike> = {}
    for (const question of questions) {
      if (question.id === 'match.success')
        result[question.id] = choiceAnswer(
          (config.matchSuccess ?? config.match)!.choice,
          (config.matchSuccess ?? config.match)!.probabilities
        )
      else if (question.id === 'match.failure')
        result[question.id] = choiceAnswer(
          (config.matchFailure ?? config.match)!.choice,
          (config.matchFailure ?? config.match)!.probabilities
        )
      else if (question.id === 'success') result.success = noulAnswer(config.noul ?? 0.7)
      else if (question.id === 'weights') result.weights = choiceAnswer(Object.keys(config.weights ?? {})[0] ?? '', config.weights ?? {})
      else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(score, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      else if (question.id === 'needsCurrentEventGeneration')
        result[question.id] = noulAnswer(
          questions.some((item) => item.id.startsWith('match')) && config.match?.choice === 'no_match' ? 1 : 0
        )
      else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
    }
    return result
  }
}

describe('玩家轮不含自主事件', () => {
  it('玩家输入轮事件仅为尝试对应事件，自主候选不进入本轮执行', async () => {
    const events: EventDescriptor[] = [
      { eventId: 'evt-job', text: '你接下一个艰难的项目', conflictKeys: ['career-crisis'], source: 'sample' },
      { eventId: 'evt-cat', text: '巷口的流浪猫', conflictKeys: ['animal'], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, 'evt-cat': 0, no_match: 0 } },
        noul: 0.9,
        weights: { 'evt-cat': 1, 'evt-job': 0 }
      })
    )
    const llm = new FakeLlm(() => generationResult({ narrative: '项目推进' }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.95, 0.6, 0.95]) })
    const committed = await startRound(document, { text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }, env.env)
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
    // 玩家轮不消费候选权重：判定阶段只发 match/success/路由问题
    const weightQuestions = jev.requests.flatMap((request) => request.questions.filter((question) => question.id === 'weights'))
    expect(weightQuestions).toHaveLength(0)
  })

  it('自主轮取最可能一件，不抽取数量也不追加候选', async () => {
    const events: EventDescriptor[] = [
      { eventId: 'e-a', text: 'A', conflictKeys: ['x'], source: 'sample' },
      { eventId: 'e-b', text: 'B', conflictKeys: ['x'], source: 'sample' },
      { eventId: 'e-c', text: 'C', conflictKeys: [], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        weights: { 'e-a': 0.9, 'e-b': 0.6, 'e-c': 0.1 }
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
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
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
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({
      result: 'failure',
      failureEvent: { source: 'none', text: null }
    })
    expect(record.kind === 'round' && record.narrative).toBe('林晚尝试了开工坊，但是失败了。')
  })

  it('玩家 no_match 时即时补全承接本轮，不另选自主事件', async () => {
    const events: EventDescriptor[] = [
      { eventId: 'evt-layoff', text: '裁员风声', conflictKeys: ['career-crisis'], source: 'sample' },
      { eventId: 'evt-cat', text: '流浪猫', conflictKeys: ['animal'], source: 'sample' }
    ]
    const document = roundDocument(events)
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'no_match', probabilities: { no_match: 1, 'evt-layoff': 0, 'evt-cat': 0 } },
        noul: 0.8,
        weights: { 'evt-layoff': 0.9, 'evt-cat': 0.1 }
      })
    )
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '你在夜市摆开工坊摊位', conflictKeys: ['career-crisis'] },
        narrative: '摊位开张了'
      })
    )
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.2]) })
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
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
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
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
    const committed2 = await startRound(document2, { text: '开工坊', constraints: [], timespanId: 'y1' }, env2.env)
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
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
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
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
        else if (question.id === 'success') result.success = noulAnswer(1.5)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([0.5, 0.5]) })
    await expect(startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)).rejects.toThrow(
      /非法成功概率/
    )
    expect(env.current().pendingRound).not.toBeNull()
    expect(env.current().pendingRound!.check).toBeNull()
    expect(env.current().nodes).toHaveLength(1)
  })

  it('玩家限制进入判断上下文，自主轮不受限制输入', async () => {
    const document = roundDocument([{ eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }])
    const jev = new FakeJev(
      answersFor({
        match: { choice: 'evt-job', probabilities: { 'evt-job': 1, no_match: 0 } },
        noul: 0.5
      })
    )
    const llm = new FakeLlm(() => ({ narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.4, 0.5, 0.4]) })
    await startRound(document, { text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }, env.env)
    const firstIds = jev.requests[0]!.questions.map((question) => question.id)
    expect(firstIds).toContain('match.success')
    expect(firstIds).toContain('match.failure')
    const matchQuestion = jev.requests[0]!.questions.find((question) => question.id === 'match.success')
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
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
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
    const branchCommitted = await startRound(branch, { text: '再试一次', constraints: [], timespanId: 'y1' }, env2.env)
    const branchRecord = branchCommitted.nodes.at(-1)!.record
    expect(branchRecord.kind === 'round' && branchRecord.check!.r).toBe(0.9)
    expect(originalRecord.kind === 'round' && originalRecord.check!.r).toBe(0.4)
  })

  it('观察期不能介入但可以纯自主推进', async () => {
    const document = createLifeDocument({
      config: { kind: 'birth', name: '小满', gender: '女', personality: '好奇', buffs: [], desire: 10 },
      rules: sampleRules,
      events: [],
      idGen: deterministicIdGen('b')
    })
    const jev = new FakeJev(answersFor({}))
    const llm = new FakeLlm(() => ({ narrative: '婴儿的生活', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1, 0.5, 0.5]) })
    await expect(
      startRound(document, { text: '学走路', constraints: [], timespanId: 'y1' }, env.env)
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

describe('发生前提过滤与平淡记录', () => {
  function scriptedJev(script: { eligibility: Record<string, number>; weights: Record<string, number>[] }): {
    jev: FakeJev
  } {
    let weightsCall = 0
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'weights') {
          const distribution = script.weights[Math.min(weightsCall, script.weights.length - 1)]!
          weightsCall += 1
          result.weights = choiceAnswer('', distribution)
        } else if (question.id.startsWith('elig.')) {
          const eventId = question.id.slice('elig.'.length)
          result[question.id] = noulAnswer(script.eligibility[eventId] ?? 0)
        } else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    return { jev }
  }

  it('前提不足的高权重事件不能进入抽样池', async () => {
    const document = roundDocument([
      { eventId: 'evt-job', text: '公司裁员风声', conflictKeys: [], source: 'remake', sourceRef: '900' },
      { eventId: 'evt-cat', text: '巷口流浪猫', conflictKeys: [], source: 'remake', sourceRef: '901' }
    ])
    const { jev } = scriptedJev({
      eligibility: { 'evt-job': 0.1, 'evt-cat': 0.9 },
      weights: [{ 'evt-job': 0.99, 'evt-cat': 0.01 }]
    })
    const llm = new FakeLlm(() => generationResult({ narrative: '生活继续' }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.6, 0.3, 0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['evt-cat'])
  })

  it('合格候选总权重为零时只对合格候选补问 Choice', async () => {
    const document = roundDocument([
      { eventId: 'evt-bad', text: '不可能事件', conflictKeys: [], source: 'remake', sourceRef: '910' },
      { eventId: 'evt-ok', text: '平淡小事', conflictKeys: [], source: 'remake', sourceRef: '911' }
    ])
    const { jev } = scriptedJev({
      eligibility: { 'evt-bad': 0.1, 'evt-ok': 0.9 },
      weights: [
        { 'evt-bad': 1, 'evt-ok': 0 },
        { 'evt-ok': 1 }
      ]
    })
    const llm = new FakeLlm(() => ({ narrative: '小事发生', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.2, 0.4, 0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual(['evt-ok'])

    const weightsCalls = jev.requests.filter((request) => request.questions.some((question) => question.id === 'weights'))
    expect(weightsCalls.length).toBe(2)
    const reaskQuestion = weightsCalls[1]!.questions[0]!
    expect(reaskQuestion.id).toBe('weights')
    expect(Object.keys((reaskQuestion.criteria ?? {}) as Record<string, unknown>)).toEqual(['evt-ok'])
  })

  it('补问后权重仍为零则零事件并记录平淡模板', async () => {
    const document = roundDocument([
      { eventId: 'evt-ok', text: '平淡小事', conflictKeys: [], source: 'remake', sourceRef: '912' }
    ])
    const { jev } = scriptedJev({
      eligibility: { 'evt-ok': 0.9 },
      weights: [
        { 'evt-ok': 0 },
        { 'evt-ok': 0 }
      ]
    })
    const llm = new FakeLlm(() => {
      throw new Error('不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.2, 0.4, 0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(record.kind === 'round' && record.narrative).toBe('这是平淡的 1 年，什么都没发生。')
    const weightsCalls = jev.requests.filter((request) => request.questions.some((question) => question.id === 'weights'))
    expect(weightsCalls.length).toBe(2)
  })

  it('无合格事件且无生成路由时记录平淡模板且不调用 LLM', async () => {
    const document = roundDocument([
      { eventId: 'evt-impossible', text: '完全不可能的事', conflictKeys: [], source: 'remake', sourceRef: '920' }
    ])
    const { jev } = scriptedJev({
      eligibility: { 'evt-impossible': 0.01 },
      weights: [{ 'evt-impossible': 1 }]
    })
    const llm = new FakeLlm(() => {
      throw new Error('平淡轮不应调用 LLM')
    })
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.4, 0.6, 0.5]) })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).toEqual([])
    expect(record.kind === 'round' && record.narrative).toBe('这是平淡的 1 年，什么都没发生。')
    expect(llm.requests.length).toBe(0)
  })
})
