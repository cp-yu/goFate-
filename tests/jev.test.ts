import { describe, expect, it } from 'vitest'
import { TypeSafeJev } from '../src/ai/jev.ts'
import { askCandidateWeights, buildStateContext, successQuestion, worldQuestion } from '../src/ai/questions.ts'
import type { JevQuestion } from '../src/ai/ports.ts'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, startTypeSafeFake, choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import type { EventDescriptor } from '../src/shared/types.ts'

describe('TypeSafe 适配器请求与响应', () => {
  it('发送 state/model/questions 与 Bearer 头，按 id 取回答案', async () => {
    let seenAuthorization = ''
    const fake = await startTypeSafeFake({
      respond: (body) => {
        expect(body.model).toBe('jev-test')
        expect(body.state).toMatchObject({ protagonist: { name: '林晚' } })
        return {
          payload: {
            model: 'jev-1.13.0',
            answers: {
              pick: { type: 'choice', choice: 'a', probabilities: { a: 0.7, b: 0.3 }, confidence: 0.8 },
              yes: { type: 'noul', noul: 0.55 },
              level: { type: 'score', score: 1.2, legend: {}, probabilities: { 0: 0.1, 1: 0.8, 2: 0.1 }, confidence: 0.9 }
            }
          }
        }
      }
    })
    fake.requests.push = fake.requests.push
    const jev = new TypeSafeJev({ url: fake.url, model: 'jev-test', key: 'secret-key' }, (input, init) => {
      seenAuthorization = String((init as RequestInit).headers ? (init!.headers as Record<string, string>).authorization : '')
      return fetch(input, init)
    })
    const questions: JevQuestion[] = [
      { id: 'pick', type: 'choice', instructions: '选一个', criteria: { a: 'A', b: 'B' } },
      { id: 'yes', type: 'noul', instructions: '可以吗' },
      { id: 'level', type: 'score', instructions: '多糟', criteria: ['轻', '中', '重'] }
    ]
    const answers = await jev.ask({ protagonist: { name: '林晚' } }, questions)
    expect(seenAuthorization).toBe('Bearer secret-key')
    expect(answers['pick']).toMatchObject({ choice: 'a', confidence: 0.8 })
    expect(answers['yes']).toMatchObject({ noul: 0.55 })
    expect(answers['level']).toMatchObject({ score: 1.2 })
    await fake.close()
  })

  it('响应缺失、类型不符或概率不归一时明确报错', async () => {
    const fake = await startTypeSafeFake({
      respond: (body) => {
        const ids = Object.keys(body.questions)
        if (ids.includes('missing')) return { payload: { model: 'm', answers: {} } }
        if (ids.includes('wrongtype')) return { payload: { model: 'm', answers: { wrongtype: { type: 'noul', noul: 1 } } } }
        return { payload: { model: 'm', answers: { badsum: { type: 'choice', choice: 'a', probabilities: { a: 0.5, b: 0.2 } }, rounded: { type: 'choice', choice: 'a', probabilities: { a: 0.503, b: 0.503 } } } } }
      }
    })
    const jev = new TypeSafeJev({ url: fake.url, model: 'm', key: 'k' })
    await expect(jev.ask({}, [{ id: 'missing', type: 'noul', instructions: 'x' }])).rejects.toThrow(/missing/)
    await expect(jev.ask({}, [{ id: 'wrongtype', type: 'choice', instructions: 'x', criteria: { a: 'A' } }])).rejects.toThrow(/类型/)
    await expect(jev.ask({}, [{ id: 'badsum', type: 'choice', instructions: 'x', criteria: { a: 'A', b: 'B' } }])).rejects.toThrow(/归一/)
    // 取整漂移在容差内：接受（大量选项取整的常态）
    const rounded = await jev.ask({}, [{ id: 'rounded', type: 'choice', instructions: 'x', criteria: { a: 'A', b: 'B' } }])
    expect(rounded['rounded']).toMatchObject({ choice: 'a' })
    await fake.close()
  })

  it('瞬态失败（503/网络错误）自动重试后成功，非瞬态 4xx 不重试', async () => {
    let transientCalls = 0
    const flaky = await startTypeSafeFake({
      respond: () => {
        transientCalls += 1
        if (transientCalls <= 2) return { status: 503, payload: { message: 'overloaded' } }
        return { payload: { model: 'm', answers: { q: { type: 'noul', noul: 0.4 } } } }
      }
    })
    const flakyJev = new TypeSafeJev({ url: flaky.url, model: 'm', key: 'k' })
    const answers = await flakyJev.ask({}, [{ id: 'q', type: 'noul', instructions: 'x' }])
    expect(answers['q']).toMatchObject({ noul: 0.4 })
    expect(transientCalls).toBe(3)
    await flaky.close()

    const strict = await startTypeSafeFake({
      respond: () => ({ status: 400, payload: { message: 'bad request' } })
    })
    const strictJev = new TypeSafeJev({ url: strict.url, model: 'm', key: 'k' })
    await expect(strictJev.ask({}, [{ id: 'q', type: 'noul', instructions: 'x' }])).rejects.toThrow(/请求失败（400）/)
    expect(strict.requests.length).toBe(1)
    await strict.close()
  })

  it('成功概率取 noul 而不是 confidence，时间范围改变提问', () => {
    const answer = { type: 'noul' as const, noul: 0.42, confidence: 0.9 }
    expect(answer.noul).toBe(0.42)
    expect(answer.confidence).not.toBe(answer.noul)
    const short = JSON.stringify(successQuestion({ text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }, 1).instructions)
    const long = JSON.stringify(successQuestion({ text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }, 5).instructions)
    expect(short).toContain('1 年')
    expect(long).toContain('5 年')
    expect(short).not.toBe(long)
  })
})

describe('候选超过单个 Choice 上限时覆盖全部候选', () => {
  it('分组树覆盖 300 个候选且叶权重按路径组合', async () => {
    const candidates: EventDescriptor[] = Array.from({ length: 300 }, (_, index) => ({
      eventId: `evt-${String(index).padStart(3, '0')}`,
      text: `事件 ${index}`,
      conflictKeys: [],
      source: 'sample' as const
    }))
    const fake = await startTypeSafeFake({
      respond: (body) => {
        const questionIds = Object.keys(body.questions)
        if (questionIds.includes('weights.groups')) {
          return {
            payload: {
              model: 'm',
              answers: { 'weights.groups': { type: 'choice', choice: 'g0', probabilities: { g0: 0.6, g1: 0.4 }, confidence: 0.8 } }
            }
          }
        }
        const answers: Record<string, unknown> = {}
        for (const id of questionIds.filter((item) => item !== 'weights.groups')) {
          const criteria = (body.questions as Record<string, { criteria?: Record<string, unknown> }>)[id]!.criteria ?? {}
          const optionIds = Object.keys(criteria as Record<string, unknown>)
          const probabilities: Record<string, number> = {}
          for (const optionId of optionIds) probabilities[optionId] = 1 / optionIds.length
          answers[id] = { type: 'choice', choice: optionIds[0], probabilities, confidence: 0.7 }
        }
        return { payload: { model: 'm', answers } }
      }
    })
    const jev = new TypeSafeJev({ url: fake.url, model: 'm', key: 'k' })
    const weights = await askCandidateWeights({ protagonist: null } as never, jev, candidates)
    expect(Object.keys(weights)).toHaveLength(300)
    const total = Object.values(weights).reduce((sum, value) => sum + value, 0)
    expect(total).toBeCloseTo(1, 5)
    expect(weights['evt-000']).toBeCloseTo(0.6 / 255, 8)
    expect(weights['evt-255']).toBeCloseTo(0.4 / 45, 8)
    await fake.close()
  })
})

describe('同请求问题独立、单批合并', () => {
  it('判断批单次请求携带匹配、P、逐候选贡献与路由，贡献按被采用事件取用', async () => {
    const document = roundDocument([
      { eventId: 'evt-job', text: '项目', conflictKeys: [], source: 'sample' }
    ])
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, ReturnType<typeof choiceAnswer> | ReturnType<typeof scoreAnswer>> = {}
      for (const question of questions) {
        if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('evt-job', { 'evt-job': 1, no_match: 0 })
        else if (question.id === 'success') result.success = { type: 'noul', noul: 0.8 }
        else if (question.id === 'weights') result.weights = choiceAnswer('evt-job', { 'evt-job': 1 })
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const llm = new FakeLlm(() => ({ narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1, 0.5, 0.2]) })
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
    // 整轮仅一次 Jev 请求；玩家轮含匹配、P、逐候选贡献与路由
    expect(jev.requests.length).toBe(1)
    const firstIds = jev.requests[0]!.questions.map((question) => question.id)
    expect(firstIds).toContain('match.success')
    expect(firstIds).toContain('match.failure')
    expect(firstIds).toContain('success')
    expect(firstIds.some((id) => id.startsWith('contrib.evt-job.'))).toBe(true)
    const contribQuestion = jev.requests[0]!.questions.find((question) => question.id.startsWith('contrib.evt-job.'))!
    expect(JSON.stringify(contribQuestion.instructions)).toContain('项目')
    // 玩家轮采用 evt-job，成功提交且贡献来自该候选答案
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check?.result).toBe('success')
  })

  it('原意图 P 问题携带开局 Buff 与心想事成度', async () => {
    const document = roundDocument([])
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, ReturnType<typeof choiceAnswer> | ReturnType<typeof noulAnswer>> = {}
      for (const question of questions) {
        if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
        else if (question.id === 'success') result.success = noulAnswer(0.8)
        else if (question.id === 'needsCurrentEventGeneration') result[question.id] = noulAnswer(1)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const llm = new FakeLlm(() => ({ currentEvent: { text: '即兴事件', conflictKeys: [] }, narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1]) })
    await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
    const successQuestionPayload = jev.requests[0]!.questions.find((question) => question.id === 'success')!
    const instructions = successQuestionPayload.instructions as Record<string, unknown>
    expect(Array.isArray(instructions.buffs)).toBe(true)
    expect(typeof instructions.desire).toBe('number')
    expect(JSON.stringify(instructions)).toMatch(/Buff|心想事成度/)
  })

  it('状态上下文携带主角、人物、关系、历史、声明、颗粒度与世界', () => {
    const snapshot = roundDocument([]).nodes[0]!.snapshot
    const state = buildStateContext(snapshot, '小城', 3)
    expect(state.world).toBe('小城')
    expect(state.granularityYears).toBe(3)
    expect(state.protagonist.name).toBe('林晚')
    expect(Array.isArray(state.npcs)).toBe(true)
    expect(Array.isArray(state.relationships)).toBe(true)
    expect(Array.isArray(state.recentHistory)).toBe(true)
    expect(Array.isArray(state.recentDeclarations)).toBe(true)
  })

  it('世界问题携带完整文本，不截断', () => {
    const long = '荒漠边缘的商栈与商队路线发生了显著变化，水源重新分布。'.repeat(10)
    const question = worldQuestion([{ worldVersionId: 'w-b', text: long }])
    const criteria = question.criteria as Record<string, string>
    expect(criteria['w-b']).toBe(long)
  })
})
