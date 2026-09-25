import { describe, expect, it } from 'vitest'
import { serializeEventFile, parseEventFile, importEvents } from '../src/storage/event-files.ts'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import type { EventDescriptor, SaveDocument } from '../src/shared/types.ts'

describe('导出只携带可复用事件语义', () => {
  it('不包含人物、关系、历史、世界、待提交数据或任何秘密', () => {
    const document = roundDocument([
      { eventId: 'evt-1', text: '老顾客邀请合作', conflictKeys: ['market'], source: 'derived' }
    ])
    document.eventCatalog[0]!.conditions = '认识摊主后'
    const file = serializeEventFile(document)
    const raw = JSON.stringify(file)
    for (const forbidden of ['protagonist', 'npcs', 'relationships', 'history', 'worldVersions', 'pendingRound', 'snapshot', 'nodes']) {
      expect(raw).not.toContain(`"${forbidden}"`)
    }
    expect(file.formatVersion).toBe(1)
    expect(file.events).toEqual([{ text: '老顾客邀请合作', conflictKeys: ['market'], conditions: '认识摊主后' }])
  })
})

describe('导入保留全部有效条目', () => {
  it('超过单个 Choice 容量的事件文件完整载入', () => {
    const document = roundDocument([])
    const events = Array.from({ length: 300 }, (_, index) => ({
      text: `导入事件 ${index}`,
      conflictKeys: [`imported-${index}`]
    }))
    let counter = 0
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile({ formatVersion: 1, exportedAt: '2031-01-01T00:00:00.000Z', events }),
      () => `imp-${++counter}`
    )
    expect(assigned).toHaveLength(300)
    expect(imported.eventCatalog).toHaveLength(300)
    expect(imported.nodes[0]!.snapshot.candidateEventIds).toHaveLength(300)
  })

  it('分配目标局标识并保留条件；源文档其余内容不变', () => {
    const document = roundDocument([
      { eventId: 'evt-native', text: '本地事件', conflictKeys: ['local'], source: 'sample' }
    ])
    const before: SaveDocument = JSON.parse(JSON.stringify(document))
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile({ formatVersion: 1, exportedAt: '2031-01-01T00:00:00.000Z', events: [{ text: ' imported ', conflictKeys: [], conditions: '年龄超过一百岁' }] }),
      () => 'imp-x'
    )
    expect(assigned).toHaveLength(1)
    expect(imported.eventCatalog.find((event) => event.eventId === 'imp-x')).toMatchObject({
      source: 'imported',
      conditions: '年龄超过一百岁'
    })
    const strip = (doc: SaveDocument) =>
      doc.nodes.map((node) => ({ ...node, snapshot: { ...node.snapshot, candidateEventIds: [] } }))
    expect(strip(imported)).toEqual(strip(before))
    expect(imported.nodes[0]!.snapshot.candidateEventIds).toEqual(['evt-native', 'imp-x'])
    expect(imported.eventCatalog.find((event) => event.eventId === 'evt-native')).toBeTruthy()
  })

  it('未知格式或缺失文本明确报错且不部分导入', () => {
    const document = roundDocument([])
    expect(() => parseEventFile({ formatVersion: 99, events: [] })).toThrow(/格式版本/)
    expect(() =>
      parseEventFile({ formatVersion: 1, events: [{ text: 'ok', conflictKeys: [] }, { conflictKeys: [] }] })
    ).toThrow(/文本/)
    expect(document.eventCatalog).toHaveLength(0)
  })
})

describe('导入候选经匹配进入后续人生', () => {
  it('后续轮匹配到导入事件并作为玩家事件使用', async () => {
    let importCounter = 0
    const document = roundDocument([])
    const { document: withImport, assigned } = importEvents(
      document,
      parseEventFile({ formatVersion: 1, exportedAt: '2031-01-01T00:00:00.000Z', events: [{ text: '老顾客邀请合作摆摊', conflictKeys: ['market'] }] }),
      () => `imp-${++importCounter}`
    )
    const importedId = assigned[0]!.eventId
    const jev = new FakeJev((_state, questions) => {
      const result: Record<string, unknown> = {}
      for (const question of questions) {
        if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
        else if (question.id === 'match.success' || question.id === 'match.failure') {
          const criteria = (question.criteria ?? {}) as Record<string, unknown>
          expect(Object.keys(criteria)).toContain(importedId)
          result[question.id] = choiceAnswer(importedId, { [importedId]: 1, no_match: 0 })
        } else if (question.id === 'success') result.success = noulAnswer(0.9)
        else if (question.id === 'weights') result.weights = choiceAnswer('', {})
        else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
        else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
        else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
        else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
      }
      return result as never
    })
    const llm = new FakeLlm((request) => {
      if (JSON.stringify(request.user).includes('knownConflictKeys')) return { text: '即兴', conflictKeys: [] }
      return { narrative: '合作开始', effects: [], derivedEvents: [], newNpcs: [] }
    })
    const env = makeRoundEnvironment(withImport, { jev, llm, random: sequenceRandom([0.1, 0.5, 0.2]) })
    const committed = await startRound(withImport, { text: '接受合作', constraints: [], timespanId: 'y1' }, env.env)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check!.successEvent.eventId).toBe(importedId)
  })

  it('导入事件作为候选存在，未被匹配不伪造为已发生', async () => {
    const document = roundDocument([])
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile({ formatVersion: 1, exportedAt: '2031-01-01T00:00:00.000Z', events: [{ text: '从未发生的事件', conflictKeys: [] }] }),
      () => 'imp-1'
    )
    const descriptors: EventDescriptor[] = assigned
    const record = imported.nodes.at(-1)!.record
    expect(record.kind === 'creation').toBe(true)
    expect(imported.nodes[0]!.snapshot.candidateEventIds).toContain(descriptors[0]!.eventId)
    expect(imported.nodes[0]!.snapshot.history).toEqual(document.nodes[0]!.snapshot.history)
  })
})
