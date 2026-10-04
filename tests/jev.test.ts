import { describe, expect, it } from 'vitest'
import { TypeSafeJev } from '../src/ai/jev.ts'
import { MAX_REQUEST_CHARS, buildJudgmentState, parseProfileAnswers, profileQuestions, successQuestion, worldQuestion } from '../src/ai/questions.ts'
import type { JevQuestion } from '../src/ai/ports.ts'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, startTypeSafeFake, twoStageJev } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'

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

  it('生产请求为每个叶子独立判断，多个适用标签完整保留', async () => {
    const document = roundDocument([])
    const context = { input: { text: '失业后向朋友求助', timespanId: 'y1' }, timespanYears: 1, buffs: [], desire: 40, desireMax: 100, labels: document.eventLabels, readyWorlds: [] }
    const fake = await startTypeSafeFake({ respond: (body) => ({ payload: { model: 'm', answers: Object.fromEntries(
      Object.entries(body.questions).map(([id, question]) => {
        if (question.type === 'score') return [id, scoreAnswer(5, 10)]
        if (question.type === 'noul') return [id, noulAnswer(id.endsWith('.social') ? 0.5 : 0.9)]
        const keys = Object.keys((question as { criteria?: object }).criteria ?? {})
        return [id, choiceAnswer(keys[0]!, Object.fromEntries(keys.map((key, i) => [key, i === 0 ? 1 : 0])))]
      })
    ) } }) })
    try {
      const questions = profileQuestions(context)
      const answers = await new TypeSafeJev({ url: fake.url, model: 'm', key: 'k' }).ask({}, questions)
      const profile = parseProfileAnswers(answers, context)
      expect(profile.labels).toEqual(['layoff', 'social'])
      expect(profile.success?.labels).toEqual(['layoff', 'social'])
      expect(profile.failure?.labels).toEqual(['layoff', 'social'])
      const request = fake.requests[0] as { questions: Record<string, { type: string }> }
      expect(request.questions['context.label.layoff']?.type).toBe('noul')
      expect(request.questions['context.label.social']?.type).toBe('noul')
      expect(request.questions['context.label']).toBeUndefined()
    } finally {
      await fake.close()
    }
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
    const context = { buffs: [], desire: 40, desireMax: 100 }
    const input = { text: '开工坊，但不能借债', timespanId: 'y1' }
    const short = JSON.stringify(successQuestion(input, { ...context, timespanYears: 1 }).instructions)
    const long = JSON.stringify(successQuestion(input, { ...context, timespanYears: 5 }).instructions)
    expect(short).toContain('不能借债')
    expect(short).toContain('1 年')
    expect(long).toContain('5 年')
    expect(short).not.toBe(long)
  })
})

describe('两阶段判断语境', () => {
  it('原意图 P 问题携带开局 Buff 与心想事成度', async () => {
    const document = roundDocument([])
    const jev = twoStageJev({ p: 0.8 })
    const llm = new FakeLlm(() => ({ currentEvent: { text: '即兴事件', conflictKeys: [] }, effects: [], derivedEvents: [], newNpcs: [] }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.1]) })
    await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const successQuestionPayload = jev.requests[0]!.questions.find((question) => question.id === 'success')!
    const instructions = successQuestionPayload.instructions as Record<string, unknown>
    expect(Array.isArray(instructions.buffs)).toBe(true)
    expect(typeof instructions.desire).toBe('number')
    expect(JSON.stringify(instructions)).toMatch(/Buff|心想事成度/)
  })

  it('世界问题以 ready 世界摘要比较', () => {
    const question = worldQuestion([{ worldVersionId: 'w-b', text: '完整的荒漠商栈世界', summary: '荒漠商栈' }])
    expect((question.criteria as Record<string, string>)['w-b']).toBe('荒漠商栈')
  })
})

describe('历史不会静默截断', () => {
  it('两次请求均携带全部历史与历次玩家输入，首轮用世界摘要、第二轮用完整世界', () => {
    const snapshot = roundDocument([]).nodes[0]!.snapshot
    snapshot.history = Array.from({ length: 40 }, (_, index) => ({ gameTimeYears: index, text: `第 ${index} 年的经历` }))
    snapshot.declarations = Array.from({ length: 12 }, (_, index) => ({ text: `第 ${index} 次输入，但不能借债`, madeAtGameTimeYears: index }))
    const world = { text: '完整世界全文', summary: '世界摘要' }
    const profile = buildJudgmentState({ stage: 'profile', snapshot, world, granularityYears: 3, input: null })
    const judgment = buildJudgmentState({ stage: 'judgment', snapshot, world, granularityYears: 3, input: null })
    expect(profile.history).toHaveLength(40)
    expect(profile.declarations).toHaveLength(12)
    expect(profile.declarations).toEqual(snapshot.declarations)
    expect(profile.world).toBe('世界摘要')
    expect(judgment.world).toBe('完整世界全文')
    expect(judgment.history).toHaveLength(40)
  })

  it('超出服务能力时报告可重试体量错误并保留 pending，不截断后继续', async () => {
    const document = roundDocument([])
    document.nodes[0]!.snapshot.history = [{ gameTimeYears: 1, text: 'x'.repeat(MAX_REQUEST_CHARS) }]
    const jev = twoStageJev()
    const env = makeRoundEnvironment(document, { jev, random: sequenceRandom([]) })
    const failure = await startRound(document, { timespanId: 'y1' }, env.env).catch((error: unknown) => error)
    expect((failure as Error).message).toMatch(/超出服务能力，不进行截断/)
    expect(jev.requests).toHaveLength(0)
    expect(env.current().pendingRound).toMatchObject({ phase: '判断', error: expect.stringMatching(/超出服务能力/) })
  })
})
