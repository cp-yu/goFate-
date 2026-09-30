import { describe, expect, it } from 'vitest'
import { serializeEventFile, parseEventFile, importEvents } from '../src/storage/event-files.ts'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, twoStageHandler } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { staticData, testLabels } from './support/samples.ts'
import type { EventDescriptor, SaveDocument } from '../src/shared/types.ts'

function eventFile(events: Record<string, unknown>[], labels: unknown[] = testLabels) {
  return { formatVersion: 1, exportedAt: '2031-01-01T00:00:00.000Z', labels, events }
}

function exported(text: string, extra: Record<string, unknown> = {}) {
  return { text, conflictKeys: [], ...staticData(), ...extra }
}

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
    expect(file.labels).toEqual(testLabels)
    expect(file.events).toEqual([{ text: '老顾客邀请合作', conflictKeys: ['market'], conditions: '认识摊主后', ...staticData() }])
  })
})

describe('旧存档事件往返', () => {
  it('兼容默认事件不进入导出文件，导出结果可在另一人生完整导入', () => {
    const source = roundDocument([{ eventId: 'evt-real', text: '可复用事件', conflictKeys: [], source: 'derived' }])
    source.eventCatalog.push({ eventId: 'evt-legacy', text: '旧存档事件', conflictKeys: [], source: 'sample', ...staticData({ labels: [] }), compat: true })
    const file = serializeEventFile(source)
    expect(file.events.map((event) => event.text)).toEqual(['可复用事件'])
    const { assigned } = importEvents(roundDocument([]), parseEventFile(JSON.parse(JSON.stringify(file))), () => 'imp-1')
    expect(assigned.map((event) => event.text)).toEqual(['可复用事件'])
  })
})

describe('静态事件带完整语义', () => {
  it('六轴、叶子标签、父链与完整整数效果齐备的事件被接受，并带入新标签层级', () => {
    const document = roundDocument([])
    const labels = [...testLabels, { id: 'market', name: '集市', parentId: 'work' }]
    const effects = { ...staticData().effects, wealth: 2, joy: -1 }
    const contextProfile = { ...staticData().contextProfile, stage: [3, 6] as [number, number] }
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile(eventFile([exported('摊位被占', { labels: ['market'], effects, contextProfile })], labels)),
      () => 'imp-1'
    )
    expect(assigned[0]).toMatchObject({ labels: ['market'], effects, contextProfile })
    expect(imported.eventLabels).toContainEqual({ id: 'market', name: '集市', parentId: 'work' })
  })

  it('缺少画像、标签或效果的新事件被拒绝', () => {
    const document = roundDocument([])
    const { contextProfile: _c, ...noContext } = exported('缺处境')
    const { effects: _e, ...noEffects } = exported('缺效果')
    for (const event of [noContext, noEffects, exported('空标签', { labels: [] })]) {
      expect(() => importEvents(document, parseEventFile(eventFile([event])), () => 'imp-x')).toThrow()
    }
  })
})

describe('无效画像不能导入', () => {
  it('越界轴、倒置区间、缺失标签、循环父链与不完整效果均拒绝且不部分导入', () => {
    const document = roundDocument([])
    const open = staticData().contextProfile
    const cycle = [{ id: 'a', name: 'A', parentId: 'b' }, { id: 'b', name: 'B', parentId: 'a' }]
    const cases: [Record<string, unknown>[], unknown[]][] = [
      [[exported('越界', { contextProfile: { ...open, stage: [0, 11] } })], testLabels],
      [[exported('倒置', { outcomeProfile: { ...open, pressure: [7, 2] } })], testLabels],
      [[exported('缺标签', { labels: ['ghost'] })], testLabels],
      [[exported('循环', { labels: ['a'] })], cycle],
      [[exported('缺维度', { effects: { intellect: 1 } })], testLabels],
      [[exported('非整数', { effects: { ...staticData().effects, joy: 0.5 } })], testLabels],
      [[exported('合法'), exported('非叶子', { labels: ['life', 'work'] })], testLabels],
      [[exported('单个非叶子', { labels: ['work'] })], testLabels]
    ]
    for (const [events, labels] of cases) {
      expect(() => importEvents(document, parseEventFile(eventFile(events, labels)), () => 'imp-x')).toThrow()
    }
    expect(document.eventCatalog).toHaveLength(0)
  })
})

describe('导入保留全部有效条目', () => {
  it('超过单个 Choice 容量的事件文件完整载入', () => {
    const document = roundDocument([])
    const events = Array.from({ length: 300 }, (_, index) => exported(`导入事件 ${index}`, { conflictKeys: [`imported-${index}`] }))
    let counter = 0
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile(eventFile(events)),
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
      parseEventFile(eventFile([exported(' imported ', { conditions: '年龄超过一百岁' })])),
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
    expect(() => parseEventFile({ formatVersion: 99, labels: [], events: [] })).toThrow(/格式版本/)
    expect(() =>
      parseEventFile(eventFile([exported('ok'), { ...exported('ok2'), text: undefined }]))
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
      parseEventFile(eventFile([exported('老顾客邀请合作摆摊', { conflictKeys: ['market'] })])),
      () => `imp-${++importCounter}`
    )
    const importedId = assigned[0]!.eventId
    const jev = new FakeJev(twoStageHandler({ p: 0.9, success: importedId, failure: importedId }))
    const llm = new FakeLlm((request) => {
      if (JSON.stringify(request.user).includes('knownConflictKeys')) return { text: '即兴', conflictKeys: [] }
      return { narrative: '合作开始', effects: [], derivedEvents: [], newNpcs: [] }
    })
    const env = makeRoundEnvironment(withImport, { jev, llm, random: sequenceRandom([0.1, 0.5, 0.2]) })
    const committed = await startRound(withImport, { text: '接受合作', timespanId: 'y1' }, env.env)
    const offered = jev.requests[1]!.questions.find((question) => question.id === 'match.success')!
    expect(Object.keys(offered.criteria as Record<string, string>)).toContain(importedId)
    const record = committed.nodes.at(-1)!.record
    expect(record.kind === 'round' && record.check!.successEvent.eventId).toBe(importedId)
  })

  it('导入事件作为候选存在，未被匹配不伪造为已发生', async () => {
    const document = roundDocument([])
    const { document: imported, assigned } = importEvents(
      document,
      parseEventFile(eventFile([exported('从未发生的事件')])),
      () => 'imp-1'
    )
    const descriptors: EventDescriptor[] = assigned
    const record = imported.nodes.at(-1)!.record
    expect(record.kind === 'creation').toBe(true)
    expect(imported.nodes[0]!.snapshot.candidateEventIds).toContain(descriptors[0]!.eventId)
    expect(imported.nodes[0]!.snapshot.history).toEqual(document.nodes[0]!.snapshot.history)
  })
})
