import { describe, expect, it } from 'vitest'
import { AutomationController } from '../src/game/automation.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import type { JevPort, JevQuestion } from '../src/ai/ports.ts'
import type { RoundEnvironment } from '../src/game/round.ts'
import type { RuleConfig, SaveDocument } from '../src/shared/types.ts'

function jevSlowRelease(release: () => void): { jev: JevPort; called: () => number } {
  let calls = 0
  const jev: JevPort = {
    async ask(_state, questions: JevQuestion[]) {
      calls += 1
      release()
      const result: Record<string, unknown> = {}
      for (const question of questions) {
        if (question.id === 'weights') result.weights = choiceAnswer('', {})
        else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result as never
    }
  }
  return { jev, called: () => calls }
}

function baseEnv(document: SaveDocument, rules: RuleConfig = sampleRules, maxJudgmentAsks = Infinity): { env: RoundEnvironment; current: () => SaveDocument } {
  let judgmentAsks = 0
  return makeRoundEnvironment(document, {
    jev: new FakeJev((_state, questions) => {
      // 自主轮不再消耗随机数；用判断请求数上限模拟旧的终止边界，避免 promise 链饿死宏任务
      if (questions.some((question) => question.id === 'needsCurrentEventGeneration')) {
        judgmentAsks += 1
        if (judgmentAsks > maxJudgmentAsks) throw new Error('自动推进达到测试上限')
      }
      const result: Record<string, unknown> = {}
      for (const question of questions) {
        if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
        else if (question.id === 'success') result.success = noulAnswer(0.8)
        else if (question.id === 'weights') result.weights = choiceAnswer('', {})
        else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result as never
    }),
    llm: new FakeLlm((request) => {
      if (JSON.stringify(request.user).includes('knownConflictKeys')) return { text: '即兴', conflictKeys: [] }
      return { narrative: '自主生活', effects: [], derivedEvents: [], newNpcs: [] }
    }),
    random: sequenceRandom([0.1, 0.5, 0.2, 0.3, 0.5, 0.2, 0.3, 0.5, 0.2, 0.3, 0.5, 0.2]),
    rules
  })
}

describe('自动推进的停止边界', () => {
  it('停止时仍有在途轮次：当前轮完成提交，之后不再开始新轮', async () => {
    const document = roundDocument([])
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { jev, called } = jevSlowRelease(() => release())
    const env = makeRoundEnvironment(document, {
      jev,
      llm: new FakeLlm(() => ({ narrative: '自动轮', effects: [], derivedEvents: [], newNpcs: [] })),
      random: sequenceRandom([0.1, 0.5, 0.2, 0.3, 0.5, 0.2])
    })
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env
    })
    automation.bindBranch('branch-a', 'y1')
    automation.start('branch-a', 'session-a')
    await gate
    expect(called()).toBe(1)
    automation.stop('branch-a')
    await automation.waitIdle('branch-a')
    expect(env.current().nodes.length).toBe(2)
    expect(automation.isEnabled('branch-a')).toBe(false)
    expect(called()).toBeGreaterThanOrEqual(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(env.current().nodes.length).toBe(2)
  })

  it('判定失败后自动停止并保留待重试轮次', async () => {
    const document = roundDocument([])
    const jev: JevPort = {
      ask: async () => {
        throw new Error('判断服务不可用')
      }
    }
    const env = makeRoundEnvironment(document, {
      jev,
      llm: new FakeLlm(() => ({})),
      random: sequenceRandom([0.5])
    })
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env
    })
    automation.bindBranch('branch-a', 'y1')
    automation.start('branch-a', 'session-a')
    await automation.waitIdle('branch-a')
    expect(automation.isEnabled('branch-a')).toBe(false)
    expect(env.current().pendingRound).not.toBeNull()
    expect(env.current().nodes).toHaveLength(1)
  })

  it('提交与重连不会恢复已停止的自动模式', async () => {
    const document = roundDocument([])
    const env = baseEnv(document, sampleRules, 2)
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env
    })
    automation.bindBranch('branch-a', 'y1')
    automation.start('branch-a', 'session-a')
    await automation.waitIdle('branch-a')
    automation.stop('branch-a')
    const stopped = automation.isEnabled('branch-a')
    await automation.notifyReconnect('branch-a')
    expect(automation.isEnabled('branch-a')).toBe(false)
    expect(stopped).toBe(false)
    automation.stop('branch-a')
  })
})

describe('出生文档用于自动推进', () => {
  it('观察期内的自主轮照常推进', async () => {
    const document = createLifeDocument({
      config: { kind: 'birth', name: '小满', gender: '女', personality: '好奇', buffs: [], desire: 10 },
      rules: sampleRules,
      events: [],
      idGen: deterministicIdGen('b')
    })
    const env = baseEnv(document, sampleRules, 2)
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env
    })
    automation.bindBranch('branch-b', 'y1')
    automation.start('branch-b', 'session-b')
    await automation.waitIdle('branch-b')
    expect(env.current().nodes.length).toBeGreaterThanOrEqual(2)
  })
})

describe('自动推进的颗粒度与错误上报', () => {
  it('自动推进使用绑定的玩家颗粒度（y3），不回退默认档', async () => {
    const document = roundDocument([])
    const startYears = document.nodes[0]!.gameTimeYears
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { jev } = jevSlowRelease(() => release())
    const env = makeRoundEnvironment(document, {
      jev,
      llm: new FakeLlm(() => ({ narrative: '自动轮', effects: [], derivedEvents: [], newNpcs: [] })),
      random: sequenceRandom([0.1, 0.5, 0.2, 0.3, 0.5, 0.2])
    })
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env
    })
    automation.bindBranch('branch-a', 'y3')
    automation.start('branch-a', 'session-a')
    await gate
    automation.stop('branch-a')
    await automation.waitIdle('branch-a')
    const last = env.current().nodes.at(-1)!
    expect(last.gameTimeYears - startYears).toBe(3)
  })

  it('轮次失败时上报错误并停止自动推进', async () => {
    const document = roundDocument([])
    const jev: JevPort = {
      ask: async () => {
        throw new Error('判断服务不可用')
      }
    }
    const env = makeRoundEnvironment(document, {
      jev,
      llm: new FakeLlm(() => ({ narrative: '自动轮', effects: [], derivedEvents: [], newNpcs: [] })),
      random: sequenceRandom([0.1, 0.5, 0.2])
    })
    const errors: string[] = []
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env,
      onError: (_branchId, error) => errors.push(error.message)
    })
    automation.bindBranch('branch-a', 'y1')
    automation.start('branch-a', 'session-a')
    await automation.waitIdle('branch-a')
    expect(errors).toEqual(['判断服务不可用'])
    expect(automation.isEnabled('branch-a')).toBe(false)
  })

  it('未绑定颗粒度时报错而不回退默认档', async () => {
    const document = roundDocument([])
    const env = baseEnv(document, sampleRules, 2)
    const errors: string[] = []
    const automation = new AutomationController({
      read: async () => env.current(),
      environment: () => env.env,
      onError: (_branchId, error) => errors.push(error.message)
    })
    automation.start('branch-a', 'session-a')
    await automation.waitIdle('branch-a')
    expect(errors.length).toBe(1)
    expect(errors[0]).toContain('颗粒度')
    expect(env.current().nodes.length).toBe(1)
  })
})
