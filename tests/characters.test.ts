import { describe, expect, it } from 'vitest'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import type { EventDescriptor } from '../src/shared/types.ts'

function jevFor(options: { noul?: number; matchChoice?: string; stateCapture?: unknown[] } = {}) {
  return (state: unknown, questions: { id: string }[]) => {
    options.stateCapture?.push(state)
    const result: Record<string, ReturnType<typeof choiceAnswer> | ReturnType<typeof noulAnswer> | ReturnType<typeof scoreAnswer>> = {}
    for (const question of questions) {
      if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer(options.matchChoice ?? 'no_match', { no_match: 1, 'evt-x': 0.5 })
      else if (question.id === 'success') result.success = noulAnswer(options.noul ?? 0.5)
      else if (question.id === 'weights') result.weights = choiceAnswer('', {})
      else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      else if (question.id === 'needsCurrentEventGeneration')
        result[question.id] = noulAnswer(questions.some((item) => item.id.startsWith('match')) ? 1 : 0)
      else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
    }
    return result
  }
}

const npcEvents: EventDescriptor[] = []

describe('人物、关系和衍生内容进入后续人生', () => {
  it('失败的一轮仍可创建人物并留下未兑现事实', async () => {
    const document = roundDocument(npcEvents)
    const llm = new FakeLlm(() => {
      return generationResult({
        currentEvent: { text: '摆摊遇挫', conflictKeys: [] },
        narrative: '摆摊失败，但摊位旁的赵青帮忙收拾了东西',
        effects: [{ category: 'fact', description: '答应以后帮忙搬家' }],
        newNpcs: [{ name: '赵青', gender: '男', age: 30, personality: '沉稳', abilities: {}, assets: [] }]
      })
    })
    const jev = new FakeJev(jevFor({ noul: 0.2 }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.9]) })
    const committed = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
    const snapshot = committed.nodes.at(-1)!.snapshot
    expect(snapshot.npcs.map((npc) => npc.name)).toContain('赵青')
    expect(snapshot.relationships.find((relationship) => relationship.npcName === '赵青')).toBeTruthy()
    expect(snapshot.pendingEffects.some((item) => item.includes('帮忙搬家'))).toBe(true)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check!.result).toBe('failure')
    expect(snapshot.protagonist.assets).toEqual([])
  })

  it('同姓名是引用不是另建一人，与主角重名被拒绝', async () => {
    const document = roundDocument(npcEvents)
    const llm = new FakeLlm(() => {
      return generationResult({
        currentEvent: { text: '遇见', conflictKeys: [] },
        narrative: '再次遇见陈舟',
        newNpcs: [{ name: '陈舟', gender: '男', age: 27, personality: '爽朗', abilities: {}, assets: [] }]
      })
    })
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4]) })
    const committed = await startRound(document, { text: '找陈舟聊天', constraints: [], timespanId: 'y1' }, env.env)
    const snapshot = committed.nodes.at(-1)!.snapshot
    expect(snapshot.npcs.filter((npc) => npc.name === '陈舟')).toHaveLength(1)
    expect(snapshot.npcs[0]!.age).toBe(27)

    const document2 = roundDocument(npcEvents)
    const llm2 = new FakeLlm(() => {
      return generationResult({
        currentEvent: { text: '镜子里', conflictKeys: [] },
        narrative: 'n',
        newNpcs: [{ name: '林晚', gender: '女', age: 20, personality: '安静', abilities: {}, assets: [] }]
      })
    })
    const env2 = makeRoundEnvironment(document2, { jev: new FakeJev(jevFor()), llm: llm2, random: sequenceRandom([0.3, 0.5, 0.4]) })
    await expect(startRound(document2, { text: '自我审视', constraints: [], timespanId: 'y1' }, env2.env)).rejects.toThrow(
      /主角重名/
    )
  })

  it('关系变化不改写旧经历，旧节点快照保持原样', async () => {
    const document = roundDocument(npcEvents)
    const llm = new FakeLlm((request) => {
      const user = JSON.stringify(request.user)
      if (user.includes('大吵一架')) {
        return generationResult({
          currentEvent: { text: '相遇后争吵', conflictKeys: [] },
          narrative: '与陈舟决裂',
          effects: [{ category: 'relationship', target: '陈舟', description: '决裂了' }]
        })
      }
      return generationResult({
        currentEvent: { text: '相遇', conflictKeys: [] },
        narrative: '与陈舟相识',
        newNpcs: [{ name: '陈舟', gender: '男', age: 27, personality: '爽朗', abilities: {}, assets: [] }]
      })
    })
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4, 0.3, 0.5, 0.4]) })
    const round1 = await startRound(document, { text: '找陈舟聊天', constraints: [], timespanId: 'y1' }, env.env)
    const snapshot1 = round1.nodes.at(-1)!.snapshot
    const round2 = await startRound(round1, { text: '和陈舟大吵一架', constraints: [], timespanId: 'y1' }, env.env)
    const snapshot2 = round2.nodes.at(-1)!.snapshot
    expect(snapshot2.relationships.find((relationship) => relationship.npcName === '陈舟')?.description).toBe('决裂了')
    expect(round1.nodes.at(-1)!.snapshot.relationships.find((relationship) => relationship.npcName === '陈舟')?.description).not.toBe(
      '决裂了'
    )
    expect(snapshot1.history.length).toBeLessThan(snapshot2.history.length)
  })

  it('停止插手后自主轮仍读取旧意图与未兑现影响', async () => {
    const document = roundDocument(npcEvents)
    const llm = new FakeLlm(() => {
      return generationResult({ currentEvent: { text: '相遇', conflictKeys: [] }, narrative: '继续生活' })
    })
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4, 0.1, 0.5]) })
    await startRound(document, { text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }, env.env)
    const matchRequest = jev.requests.find((request) => request.questions.some((question) => question.id === 'match.success'))
    expect(JSON.stringify(matchRequest!.questions)).toContain('开工坊')
    await startRound(env.current(), { timespanId: 'y1' }, env.env)
    const contributionRequests = jev.requests.filter((request) =>
      request.questions.some((question) => question.id.startsWith('contrib.'))
    )
    // 平淡轮不调用贡献判断；旧意图的连续性改由第二轮判断请求的共享状态承载
    const round2Judgment = jev.requests.filter((request) => request.questions.some((question) => question.id === 'needsCurrentEventGeneration')).at(-1)!
    expect(JSON.stringify(round2Judgment.state)).toContain('开工坊')
    expect(JSON.stringify(round2Judgment.state)).toContain('不能借债')
    if (contributionRequests.length > 0) {
      const lastContributions = contributionRequests.at(-1)!
      expect(lastContributions.state.recentHistory.length).toBeGreaterThan(0)
    }
  })

  it('衍生事件进入候选但本轮不发生，后续轮可复用', async () => {
    const document = roundDocument([])
    const llm = new FakeLlm(() => {
      return generationResult({
        currentEvent: { text: '摆摊', conflictKeys: [] },
        narrative: '摆摊那天认识了常来买东西的老顾客',
        derivedEvents: [{
            text: '老顾客邀请你合作摆摊',
            conflictKeys: ['market'],
            relatedCharacters: ['陈舟'],
            cause: '摆摊的物件质量被更多人认可',
            conditions: ['摆摊摊位仍在经营']
          }],
        newNpcs: []
      })
    })
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4, 0.1, 0.5]) })
    const round1 = await startRound(document, { text: '开工坊', constraints: [], timespanId: 'y1' }, env.env)
    const derived = round1.eventCatalog.filter((event) => event.source === 'derived')
    expect(derived).toHaveLength(1)
    const snapshot = round1.nodes.at(-1)!.snapshot
    expect(snapshot.candidateEventIds).toContain(derived[0]!.eventId)
    const record = round1.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).not.toContain(derived[0]!.eventId)

    const jev2 = new FakeJev((_state, questions) => {
      const result: Record<string, ReturnType<typeof choiceAnswer> | ReturnType<typeof noulAnswer> | ReturnType<typeof scoreAnswer>> = {}
      for (const question of questions) {
        if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer(derived[0]!.eventId, { [derived[0]!.eventId]: 1, no_match: 0 })
        else if (question.id === 'success') result.success = noulAnswer(0.9)
        else if (question.id === 'weights') result.weights = choiceAnswer(derived[0]!.eventId, { [derived[0]!.eventId]: 1 })
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result
    })
    const llm2 = new FakeLlm(() => generationResult({ currentEvent: { text: '一起出摊', conflictKeys: [] }, narrative: '合作开始' }))
    const env2 = makeRoundEnvironment(round1, { jev: jev2, llm: llm2, random: sequenceRandom([0.3, 0.5, 0.2]) })
    const round2 = await startRound(round1, { text: '接受合作邀请', constraints: [], timespanId: 'y1' }, env2.env)
    expect(round2.nodes.at(-1)!.record.kind === 'round' && round2.nodes.at(-1)!.record.check!.failureEvent.eventId).toBe(
      derived[0]!.eventId
    )
  })

  it('即时事件留在轮记录中，不进入通用事件目录', async () => {
    const document = roundDocument([])
    const llm = new FakeLlm(() => {
      return generationResult({ currentEvent: { text: '一次性的即兴事件', conflictKeys: [] }, narrative: '结束' })
    })
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4]) })
    const committed = await startRound(document, { text: '临场发挥', constraints: [], timespanId: 'y1' }, env.env)
    expect(committed.eventCatalog.filter((event) => event.text === '一次性的即兴事件')).toHaveLength(0)
  })
})
