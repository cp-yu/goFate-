import { describe, expect, it } from 'vitest'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, derivedDraft, generationResult, twoStageHandler } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import type { EventInput } from './support/round-fixtures.ts'

function jevFor(options: { noul?: number; matchChoice?: string } = {}) {
  return twoStageHandler({ p: options.noul ?? 0.5, success: options.matchChoice, failure: options.matchChoice })
}

const npcEvents: EventInput[] = []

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
    const committed = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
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
    const committed = await startRound(document, { text: '找陈舟聊天', timespanId: 'y1' }, env.env)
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
    await expect(startRound(document2, { text: '自我审视', timespanId: 'y1' }, env2.env)).rejects.toThrow(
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
    const round1 = await startRound(document, { text: '找陈舟聊天', timespanId: 'y1' }, env.env)
    const snapshot1 = round1.nodes.at(-1)!.snapshot
    const round2 = await startRound(round1, { text: '和陈舟大吵一架', timespanId: 'y1' }, env.env)
    const snapshot2 = round2.nodes.at(-1)!.snapshot
    expect(snapshot2.relationships.find((relationship) => relationship.npcName === '陈舟')?.description).toBe('决裂了')
    expect(round1.nodes.at(-1)!.snapshot.relationships.find((relationship) => relationship.npcName === '陈舟')?.description).not.toBe(
      '决裂了'
    )
    expect(snapshot1.history.length).toBeLessThan(snapshot2.history.length)
  })

  it('停止插手后自主轮仍读取旧意图与未兑现影响', async () => {
    const document = roundDocument(npcEvents)
    const llm = new FakeLlm(() => generationResult({ currentEvent: { text: '相遇', conflictKeys: [] }, effects: [{ category: 'fact', description: '欠了人情' }] }))
    const jev = new FakeJev(jevFor())
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3]) })
    await startRound(document, { text: '开工坊，但不能借债', timespanId: 'y1' }, env.env)
    await startRound(env.current(), { timespanId: 'y1' }, env.env)
    // 自主轮两次请求的共享状态都承载旧意图与未兑现影响
    for (const request of jev.requests.slice(2)) {
      expect(JSON.stringify(request.state)).toContain('开工坊，但不能借债')
      expect(JSON.stringify(request.state)).toContain('欠了人情')
    }
  })

  it('衍生事件进入候选但本轮不发生，后续轮可复用', async () => {
    const document = roundDocument([])
    const llm = new FakeLlm(() => {
      return generationResult({
        currentEvent: { text: '摆摊', conflictKeys: [] },
        narrative: '摆摊那天认识了常来买东西的老顾客',
        derivedEvents: [derivedDraft('老顾客邀请你合作摆摊', { relatedCharacters: ['陈舟'], conditions: ['摆摊摊位仍在经营'] })],
        newNpcs: []
      })
    })
    const jev = new FakeJev(twoStageHandler({ derived: true }))
    const env = makeRoundEnvironment(document, { jev, llm, random: sequenceRandom([0.3, 0.5, 0.4, 0.1, 0.5]) })
    const round1 = await startRound(document, { text: '开工坊', timespanId: 'y1' }, env.env)
    const derived = round1.eventCatalog.filter((event) => event.source === 'derived')
    expect(derived).toHaveLength(1)
    const snapshot = round1.nodes.at(-1)!.snapshot
    expect(snapshot.candidateEventIds).toContain(derived[0]!.eventId)
    const record = round1.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.autonomousEventIds).not.toContain(derived[0]!.eventId)

    const jev2 = new FakeJev(twoStageHandler({ p: 0.9, success: derived[0]!.eventId, failure: derived[0]!.eventId }))
    const llm2 = new FakeLlm(() => generationResult({ currentEvent: { text: '一起出摊', conflictKeys: [] }, narrative: '合作开始' }))
    const env2 = makeRoundEnvironment(round1, { jev: jev2, llm: llm2, random: sequenceRandom([0.3, 0.5, 0.2]) })
    const round2 = await startRound(round1, { text: '接受合作邀请', timespanId: 'y1' }, env2.env)
    expect(round2.nodes.at(-1)!.record.kind === 'round' && round2.nodes.at(-1)!.record.check!.failureEvent.eventId).toBe(
      derived[0]!.eventId
    )
  })

  it('即时事件不污染目录：骰中 no_match 只生成本轮文本，衍生事件通过完整画像校验后才成为后续候选', async () => {
    const document = roundDocument([])
    const newLabel = { id: 'market', name: '集市', parentId: 'work' }
    const llm = new FakeLlm(() =>
      generationResult({
        currentEvent: { text: '一次性的即兴事件', conflictKeys: [] },
        derivedEvents: [derivedDraft('集市摊位续约', { labels: ['market'] })],
        newLabels: [newLabel]
      })
    )
    const env = makeRoundEnvironment(document, { jev: new FakeJev(twoStageHandler({ p: 0.5, derived: true })), llm, random: sequenceRandom([0.3]) })
    const committed = await startRound(document, { text: '临场发挥', timespanId: 'y1' }, env.env)
    expect(committed.eventCatalog.filter((event) => event.text === '一次性的即兴事件')).toHaveLength(0)
    const derived = committed.eventCatalog.find((event) => event.text === '集市摊位续约')!
    expect(derived).toMatchObject({ source: 'derived', labels: ['market'], effects: expect.any(Object) })
    expect(committed.eventLabels).toContainEqual(newLabel)
    expect(committed.nodes.at(-1)!.snapshot.candidateEventIds).toContain(derived.eventId)
  })

  it('衍生事件缺少静态画像时拒绝持久化，轮次保留 pending 待重试', async () => {
    const document = roundDocument([])
    const { contextProfile: _c, ...incomplete } = derivedDraft('缺画像的衍生事件')
    const llm = new FakeLlm(() => generationResult({ currentEvent: { text: '即兴', conflictKeys: [] }, derivedEvents: [incomplete] }))
    const env = makeRoundEnvironment(document, { jev: new FakeJev(twoStageHandler({ p: 0.5, derived: true })), llm, random: sequenceRandom([0.3]) })
    await expect(startRound(document, { text: '临场发挥', timespanId: 'y1' }, env.env)).rejects.toThrow(/处境画像/)
    expect(env.current().pendingRound).toMatchObject({ phase: '补全', derivedEvents: null })
    expect(env.current().eventCatalog).toHaveLength(0)
  })
})
