import { describe, expect, it } from 'vitest'
import { runAdvanceRequest, retryRound } from '../src/game/round.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import type { JevAnswerLike } from './support/round-fixtures.ts'
import type { EventDescriptor } from '../src/shared/types.ts'

function autoJev(
  options: { eligibility?: Record<string, number>; noul?: number; needsCurrent?: boolean } = {}
) {
  return (_state: unknown, questions: { id: string }[]) => {
    const result: Record<string, JevAnswerLike> = {}
    for (const question of questions) {
      if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
      else if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
      else if (question.id === 'weights') {
        // 只给儿童池事件权重，用于观察成人池事件是否被召回
        result.weights = choiceAnswer('evt-child', { 'evt-child': 1 })
      } else if (question.id === 'success') result.success = noulAnswer(options.noul ?? 0.9)
      else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) {
        const eventId = question.id.slice('elig.'.length)
        result[question.id] = noulAnswer(options.eligibility?.[eventId] ?? 0.9)
      } else if (question.id === 'needsCurrentEventGeneration')
        result[question.id] = noulAnswer(options.needsCurrent ? 1 : 0)
      else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
    }
    return result
  }
}

function autoLlm() {
  return new FakeLlm(() => generationResult({ narrative: '平凡的一年' }))
}

function oneEvent(): EventDescriptor[] {
  return [{ eventId: 'evt-a', text: '一件小事', conflictKeys: [], source: 'remake', sourceRef: '930' }]
}

describe('子步拆分为独立历史节点', () => {
  it('1 年颗粒度 × 5 年单次推进形成五个连续完成节点', async () => {
    const document = roundDocument(oneEvent())
    const env = makeRoundEnvironment(document, { jev: new FakeJev(autoJev()), llm: autoLlm(), random: sequenceRandom(Array.from({ length: 24 }, () => 0.4)) })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1', totalTimespanId: 'y5' }, env.env)

    const nodes = committed.nodes
    expect(nodes.length).toBe(6)
    const ages = nodes.map((node) => node.gameTimeYears)
    expect(ages).toEqual([24, 25, 26, 27, 28, 29])
    for (let index = 1; index < nodes.length; index += 1) {
      expect(nodes[index]!.parentNodeId).toBe(nodes[index - 1]!.nodeId)
      expect(nodes[index]!.snapshot.protagonist.age).toBe(nodes[index - 1]!.snapshot.protagonist.age + 1)
    }
    expect(committed.pendingRound).toBeNull()
  })

  it('省略单次推进时间时退化为单个颗粒度子步', async () => {
    const document = roundDocument(oneEvent())
    const env = makeRoundEnvironment(document, { jev: new FakeJev(autoJev()), llm: autoLlm(), random: sequenceRandom([0.4, 0.4, 0.4, 0.4]) })
    const committed = await runAdvanceRequest(document, { timespanId: 'y1' }, env.env)
    expect(committed.nodes.length).toBe(2)
  })
})

describe('非整除请求先于推进被拒绝', () => {
  it('3 年颗粒度配 5 年单次推进在创建任何 pending 前报错', async () => {
    const document = roundDocument(oneEvent())
    const nodeCount = document.nodes.length
    const env = makeRoundEnvironment(document, { jev: new FakeJev(autoJev()), llm: autoLlm(), random: sequenceRandom([0.4]) })
    await expect(runAdvanceRequest(document, { timespanId: 'y3', totalTimespanId: 'y5' }, env.env)).rejects.toMatchObject({
      code: 'invalid_field'
    })
    expect(env.current().nodes.length).toBe(nodeCount)
    expect(env.current().pendingRound).toBeNull()
  })
})

describe('中途失败与重试边界', () => {
  it('第三子步失败时保留前两个节点与固定结果，重试只补齐该子步', async () => {
    const document = roundDocument(oneEvent())
    let generationCalls = 0
    const llm = new FakeLlm(() => {
      generationCalls += 1
      if (generationCalls === 3) throw new Error('叙事生成失败')
      return generationResult({ currentEvent: { text: `第 ${generationCalls} 件小事`, conflictKeys: [] }, narrative: `第 ${generationCalls} 段经历` })
    })
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(autoJev({ noul: 0.8, needsCurrent: true })),
      llm,
      random: sequenceRandom(Array.from({ length: 24 }, () => 0.4))
    })
    await expect(runAdvanceRequest(document, { timespanId: 'y1', totalTimespanId: 'y5' }, env.env)).rejects.toThrow(
      '叙事生成失败'
    )
    const failed = env.current()
    expect(failed.nodes.length).toBe(3)
    expect(failed.pendingRound).not.toBeNull()
    expect(failed.pendingRound?.error).toContain('叙事生成失败')
    const pendingBefore = failed.pendingRound!

    const retried = await retryRound(failed, env.env)
    expect(retried.nodes.length).toBe(4)
    expect(retried.pendingRound).toBeNull()
    const record = retried.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toBeNull()
    expect(record.kind === 'round' && record.roundId).toBe(pendingBefore.roundId)
    // 未开始的第四、第五子步不执行
    expect(retried.nodes.length).toBeLessThan(6)
  })

  it('重试沿用已固定的骰值，不重新投骰', async () => {
    const document = roundDocument(oneEvent())
    let generationCalls = 0
    const llm = new FakeLlm(() => {
      generationCalls += 1
      if (generationCalls === 1) throw new Error('生成失败')
      return generationResult({ currentEvent: { text: '补齐的小事', conflictKeys: [] }, narrative: '补齐的经历' })
    })
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(autoJev({ noul: 0.6, needsCurrent: true })),
      llm,
      random: sequenceRandom([0.55, 0.55, 0.55, 0.55])
    })
    await expect(startPlayerRound(env)).rejects.toThrow('生成失败')
    const failed = env.current()
    expect(failed.pendingRound).not.toBeNull()
    expect(failed.pendingRound?.check?.r).toBe(0.55)
    const retried = await retryRound(failed, env.env)
    const record = retried.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ r: 0.55, p: 0.6 })
  })

  async function startPlayerRound(env: ReturnType<typeof makeRoundEnvironment>) {
    return runAdvanceRequest(
      env.current(),
      { text: '做一件小事', constraints: [], timespanId: 'y1' },
      env.env
    )
  }
})

describe('请求起始年龄锁定候选池', () => {
  it('5 岁起始的 5 子步请求跨过 9 岁仍不召回成人池事件', async () => {
    const document = createLifeDocument({
      config: { kind: 'birth', name: '小满', personality: '好奇', buffs: [], desire: 30 },
      rules: sampleRules,
      events: [
        { eventId: 'evt-child', text: '儿童小事', conflictKeys: [], source: 'remake', sourceRef: '950' },
        { eventId: 'evt-adult', text: '成年工作事务', conflictKeys: [], source: 'remake', sourceRef: '951' }
      ],
      idGen: deterministicIdGen('b')
    })
    const pools = { 'child-observation': ['evt-child'], intervention: ['evt-adult'] }
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, JevAnswerLike> = {}
      for (const question of questions) {
        if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
        else if (question.id === 'weights') result.weights = choiceAnswer('evt-child', { 'evt-child': 1 })
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const llm = new FakeLlm(() => generationResult({ narrative: '平凡的一年' }))
    const env = makeRoundEnvironment(document, {
      jev,
      llm,
      random: sequenceRandom(Array.from({ length: 60 }, () => 0.4)),
      eventPools: pools
    })

    // 先从出生推进 5 年，使下一次请求的起始年龄为 5 岁（观察期内）
    await runAdvanceRequest(env.current(), { timespanId: 'y1', totalTimespanId: 'y5' }, env.env)
    expect(env.current().nodes.at(-1)!.snapshot.protagonist.age).toBe(5)

    const requestsBefore = jev.requests.length
    await runAdvanceRequest(env.current(), { timespanId: 'y1', totalTimespanId: 'y5' }, env.env)
    const committed = env.current()

    // 5 个子步全部提交；跨过 9 岁的子步也只询问了儿童池事件
    expect(committed.nodes.length).toBe(11)
    const askedInRequest = jev.requests
      .slice(requestsBefore)
      .flatMap((request) => request.questions.filter((question) => question.id.startsWith('elig.')).map((question) => question.id))
    expect(askedInRequest.length).toBe(5)
    expect(askedInRequest.every((id) => id === 'elig.evt-child')).toBe(true)
    const perStep = committed.nodes.slice(6).map((node) =>
      node.record.kind === 'round' ? node.record.autonomousEventIds : null
    )
    expect(perStep).toEqual([
      ['evt-child'],
      ['evt-child'],
      ['evt-child'],
      ['evt-child'],
      ['evt-child']
    ])
    const lastAge = committed.nodes.at(-1)!.snapshot.protagonist.age
    expect(lastAge).toBe(10)
  })
})
