import { describe, expect, it } from 'vitest'
import { startRound, retryRound } from '../src/game/round.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import { withTempDir } from './support/fixtures.ts'
import type { RoundEnvironment } from './support/round-fixtures.ts'

function jevAnswers(options: { noul?: number; failAt?: 'none' } = {}) {
  return (_state: unknown, questions: { id: string }[]) => {
    const result: Record<string, ReturnType<typeof choiceAnswer> | ReturnType<typeof noulAnswer> | ReturnType<typeof scoreAnswer>> = {}
    for (const question of questions) {
      if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
      else if (question.id === 'success') result.success = noulAnswer(options.noul ?? 0.8)
      else if (question.id === 'weights') result.weights = choiceAnswer('', {})
      else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      else if (question.id === 'needsCurrentEventGeneration') result[question.id] = noulAnswer(1)
      else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
    }
    return result
  }
}

function narrationLlm(options: { failNarrationTimes?: number } = {}) {
  let narrationCalls = 0
  let immediateDone = false
  const llm = new FakeLlm(() => {
    narrationCalls += 1
    if (narrationCalls <= (options.failNarrationTimes ?? 0)) {
      throw new Error('LLM 叙事服务不可用')
    }
    if (!immediateDone) {
      immediateDone = true
      return generationResult({ currentEvent: { text: '摆摊第一天', conflictKeys: [] }, narrative: '摆摊开始了' })
    }
    return generationResult({
      narrative: `第 ${narrationCalls} 次叙事`,
      effects: [{ category: 'resource', description: '赚到一点钱' }]
    })
  })
  return {
    llm,
    counts: () => ({ narrationCalls, immediateCalls: immediateDone ? 1 : 0 })
  }
}

describe('失败后从缺失阶段继续', () => {
  it('即时补全失败后重试沿用原 P/R，恰好提交一次', async () => {
    const document = roundDocument([])
    let failGeneration = true
    const llm = new FakeLlm(() => {
      if (failGeneration) {
        failGeneration = false
        throw new Error('补全服务不可用')
      }
      return generationResult({ currentEvent: { text: '摆摊第一天', conflictKeys: [] }, narrative: '完成叙事' })
    })
    const jev = new FakeJev(jevAnswers({ noul: 0.8 }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.2, 0.5, 0.2]) })
    await expect(startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)).rejects.toThrow(
      /补全服务/
    )
    const pendingAfterFail = env.current().pendingRound!
    expect(pendingAfterFail.phase).toBe('补全')
    expect(pendingAfterFail.check).toMatchObject({ p: 0.8 })
    expect(env.current().nodes).toHaveLength(1)

    const committed = await retryRound(env.current(), env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check).toMatchObject({ p: 0.8, r: 0.2, result: 'success' })
    expect(committed.nodes).toHaveLength(2)
    const successRequests = jev.requests.filter((request) => request.questions.some((question) => question.id === 'success'))
    expect(successRequests).toHaveLength(1)
  })

  it('演绎失败后重试只补叙事，判断不重复执行', async () => {
    const document = roundDocument([])
    const llm = narrationLlm({ failNarrationTimes: 1 })
    const jev = new FakeJev(jevAnswers())
    const env = makeRoundEnvironment(document, { jev, llm: llm.llm, random: sequenceRandom([0.3, 0.5, 0.4]) })
    await expect(startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)).rejects.toThrow(
      /叙事服务/
    )
    expect(env.current().pendingRound!.phase).toBe('补全')
    expect(env.current().pendingRound!.selectedAutonomousIds).toEqual([])
    expect(env.current().pendingRound!.narration).toBeNull()
    const jevCallsBeforeRetry = jev.requests.length
    const committed = await retryRound(env.current(), env.env)
    expect(committed.nodes).toHaveLength(2)
    // 选择已在判断批消费；补全后重试只需补叙事，无需再请求 Jev
    expect(jev.requests.length - jevCallsBeforeRetry).toBe(0)
    expect(llm.counts().narrationCalls).toBe(2)
  })

  it('提交失败保留合成结果，重试恰好追加一个节点', async () => {
    const document = roundDocument([])
    let failCommit = true
    const llm = narrationLlm()
    const env = makeRoundEnvironment(document, {
      jev: new FakeJev(jevAnswers()),
      llm: llm.llm,
      random: sequenceRandom([0.3, 0.5, 0.4])
    })
    const failingEnv: RoundEnvironment = {
      ...env.env,
      persist: async (mutator) => {
        if (env.current().pendingRound?.phase === '提交' && failCommit) {
          failCommit = false
          throw new Error('底层文件替换失败')
        }
        return env.env.persist(mutator)
      }
    }
    await expect(
      startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, failingEnv)
    ).rejects.toThrow(/底层文件/)
    const pending = env.current().pendingRound!
    expect(pending.phase).toBe('提交')
    expect(pending.snapshotB).not.toBeNull()
    const before = env.current().nodes.length
    const committed = await retryRound(env.current(), env.env)
    expect(committed.nodes.length).toBe(before + 1)
    expect(env.current().pendingRound).toBeNull()
  })

  it('重新打开已落盘 pending 后仍能继续且不重复', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const llm = narrationLlm({ failNarrationTimes: 1 })
      const env = makeRoundEnvironment(document, {
        jev: new FakeJev(jevAnswers()),
        llm: llm.llm,
        random: sequenceRandom([0.3, 0.5, 0.4])
      })
      const persistRoundEnv: RoundEnvironment = {
        ...env.env,
        persist: (mutator) => repository.update(document.saveId, mutator)
      }
      await expect(
        startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, persistRoundEnv)
      ).rejects.toThrow()
      const reopened = await repository.read(document.saveId)
      expect(reopened.pendingRound).not.toBeNull()
      const committed = await retryRound(reopened, { ...env.env, persist: (mutator) => repository.update(document.saveId, mutator) })
      expect(committed.pendingRound).toBeNull()
      expect(committed.nodes).toHaveLength(2)
    })
  })
})

describe('贡献判断失败不产骰', () => {
  it('主批贡献答案缺失时判断失败、不落骰值，重试重跑判断', async () => {
    const document = roundDocument([
      { eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }
    ])
    let omitContrib = true
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, unknown> = {}
      for (const question of questions) {
        if (question.id.startsWith('contrib.')) {
          if (omitContrib) continue
          result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        } else if (question.id === 'match.success' || question.id === 'match.failure') {
          result[question.id] = choiceAnswer('evt-job', { 'evt-job': 1, no_match: 0 })
        } else if (question.id === 'success') result.success = noulAnswer(0.8)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const llm = new FakeLlm(() => ({ narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]) })
    await expect(startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)).rejects.toThrow(
      /贡献判断/
    )
    const pending = env.current().pendingRound!
    expect(pending.phase).toBe('判断')
    expect(pending.check).toBeNull()
    expect(pending.error).toContain('贡献判断')

    omitContrib = false
    const committed = await retryRound(env.current(), env.env)
    expect(committed.pendingRound).toBeNull()
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check?.r).toBeTypeOf('number')
  })
})
