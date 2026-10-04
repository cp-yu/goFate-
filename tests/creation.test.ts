import { describe, expect, it } from 'vitest'
import { readdir } from 'node:fs/promises'
import { createLifeDocument } from '../src/game/creation.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { validateSaveDocument } from '../src/shared/schema.ts'
import { copyLife } from '../src/game/branches.ts'
import { deterministicIdGen, withTempDir } from './support/fixtures.ts'
import type { RuleConfig } from '../src/shared/types.ts'
import { sampleEvents, sampleLabels, sampleRules, staticData, testLabels } from './support/samples.ts'

const birthConfig = {
  kind: 'birth' as const,
  name: '小满',
  gender: '女',
  personality: '好奇',
  buffs: ['lucky'],
  desire: 30
}

describe('出生开局', () => {
  it('保留性格、Buff、心想事成度并从观察期起步', () => {
    const document = createLifeDocument({
      config: birthConfig,
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('b')
    })
    const snapshot = validateSaveDocument(document).nodes[0]!.snapshot
    expect(snapshot.protagonist.name).toBe('小满')
    expect(snapshot.protagonist.gender).toBe('女')
    expect(snapshot.protagonist.personality).toBe('好奇')
    expect(snapshot.protagonist.buffs).toEqual(['lucky'])
    expect(snapshot.protagonist.desire).toBe(30)
    expect(snapshot.protagonist.age).toBeLessThanOrEqual(8)
    expect(snapshot.history).toEqual([])
    for (const dimension of sampleRules.dimensions) {
      expect(snapshot.protagonist.abilities[dimension.id]).toBe(dimension.start)
    }
  })

  it('样例事件成为初始候选，起始世界可用', () => {
    const document = createLifeDocument({
      config: birthConfig,
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('b')
    })
    expect(document.eventCatalog.map((event) => event.eventId)).toEqual(sampleEvents.map((event) => event.eventId))
    const node = document.nodes[0]!
    expect(node.worldVersionId).toBe(document.worldVersions[0]!.worldVersionId)
    expect(document.worldVersions[0]!.text).toBe(sampleRules.startWorld.text)
    expect(document.worldVersions[0]!.summary).toBe(sampleRules.startWorld.summary)
    expect(document.eventLabels).toEqual(sampleLabels())
    expect(node.snapshot.candidateEventIds).toEqual(sampleEvents.map((event) => event.eventId))
    expect(node.snapshot.reachableWorldVersionIds).toEqual([document.worldVersions[0]!.worldVersionId])
    expect(node.record).toMatchObject({ kind: 'creation', origin: 'birth' })
  })
})

describe('开局世界与导入文本', () => {
  it('导入的世界文本成为本局第一个生效版本，摘要使用稳定派生规则', () => {
    const long = `  ${'荒漠商队'.repeat(40)}，水源稀缺。  `
    const document = createLifeDocument({
      config: birthConfig,
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('w'),
      worldText: long
    })
    const node = document.nodes[0]!
    expect(node.worldVersionId).toBe(document.worldVersions[0]!.worldVersionId)
    expect(document.worldVersions[0]!.text).toBe(long)
    // 摘要派生：先去首尾空白，超过 120 字符截断并加省略号
    expect(document.worldVersions[0]!.summary).toBe(`${long.trim().slice(0, 120)}…`)
    const short = createLifeDocument({
      config: birthConfig,
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('w'),
      worldText: '边境荒漠中的商栈，水源稀缺，商队路线刚刚改变。'
    })
    expect(short.worldVersions[0]!.summary).toBe('边境荒漠中的商栈，水源稀缺，商队路线刚刚改变。')
    expect(node.snapshot.reachableWorldVersionIds).toEqual([document.worldVersions[0]!.worldVersionId])
  })

  it('未导入时使用默认世界文本', () => {
    const document = createLifeDocument({
      config: birthConfig,
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('w')
    })
    expect(document.worldVersions[0]!.text).toBe(sampleRules.startWorld.text)
  })
})

describe('保存后读取一致', () => {
  it('写入再读取得到相同文档', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = createLifeDocument({
        config: birthConfig,
        rules: sampleRules,
        events: sampleEvents,
      labels: sampleLabels(),
        idGen: deterministicIdGen('b')
      })
      await repository.create(document)
      const restored = await repository.read(document.saveId)
      expect(restored).toEqual(document)
      expect((await repository.list()).map((summary) => summary.saveId)).toEqual([document.saveId])
    })
  })
})

describe('非法输入不产生损坏存档', () => {
  it('越界心想事成度、超量 Buff、未知 Buff、缺性别都被拒绝且不写文件', async () => {
    await withTempDir(async (dir) => {
      const base = { rules: sampleRules, events: sampleEvents, labels: sampleLabels(), idGen: deterministicIdGen('bad') }
      expect(() =>
        createLifeDocument({ ...base, config: { ...birthConfig, desire: sampleRules.desireMax + 1 } })
      ).toThrow(/心想事成度/)
      expect(() =>
        createLifeDocument({ ...base, config: { ...birthConfig, buffs: ['lucky', 'strong', 'wealthy', 'resilient'] } })
      ).toThrow(/至多选择 3 个/)
      expect(() => createLifeDocument({ ...base, config: { ...birthConfig, buffs: ['nope'] } })).toThrow(/Buff/)
      expect(() => createLifeDocument({ ...base, config: { ...birthConfig, gender: '' } })).toThrow(/性别/)
      expect(await readdir(dir)).toEqual([])
    })
  })

  it('开局 Buff 候选池必须恰好 10 个', () => {
    const broken = { ...sampleRules, buffs: sampleRules.buffs.slice(0, 9) } as unknown as RuleConfig
    expect(() =>
      createLifeDocument({
        config: birthConfig,
        rules: broken,
        events: sampleEvents,
      labels: sampleLabels(),
        idGen: deterministicIdGen('bad')
      })
    ).toThrow(/恰好 10 个/)
  })

  it('固定列表之外的自由文本性格被接受并原样进入快照', () => {
    const document = createLifeDocument({
      config: { ...birthConfig, personality: '神秘而反复无常' },
      rules: sampleRules,
      events: sampleEvents,
      labels: sampleLabels(),
      idGen: deterministicIdGen('b')
    })
    const snapshot = validateSaveDocument(document).nodes[0]!.snapshot
    expect(snapshot.protagonist.personality).toBe('神秘而反复无常')
  })

  it('规则配置缺少维度定义时明确报错', () => {
    const broken = { ...sampleRules, dimensions: [] } as unknown as RuleConfig
    expect(() =>
      createLifeDocument({
        config: birthConfig,
        rules: broken,
        events: sampleEvents,
      labels: sampleLabels(),
        idGen: deterministicIdGen('bad')
      })
    ).toThrow(/维度/)
  })
})

describe('静态事件带完整语义', () => {
  const base = { config: birthConfig, rules: sampleRules, labels: testLabels, idGen: deterministicIdGen('s') }
  const event = { eventId: 'evt-a', text: '新事件', conflictKeys: [], source: 'sample' as const }

  it('六轴、叶子标签与完整整数效果齐备的事件可建局，缺失任一项被拒绝', () => {
    expect(createLifeDocument({ ...base, events: [{ ...event, ...staticData({ labels: ['layoff', 'social'] }) }] }).eventCatalog).toHaveLength(1)
    const { outcomeProfile: _o, ...noOutcome } = { ...event, ...staticData() }
    const { labels: _l, ...noLabels } = { ...event, ...staticData() }
    for (const broken of [noOutcome, noLabels, { ...event, ...staticData({ effects: { intellect: 1 } }) }]) {
      expect(() => createLifeDocument({ ...base, events: [broken as never] })).toThrow()
    }
  })

  it('空标签事件不能作为新的可复用事件建局', () => {
    expect(() =>
      createLifeDocument({ ...base, events: [{ ...event, ...staticData({ labels: [] }) }] })
    ).toThrow()
  })
})

describe('恢复点只接受当前格式', () => {
  it('缺少静态字段的存档不能复制为新分支', () => {
    const document = createLifeDocument({ ...{ config: birthConfig, rules: sampleRules, labels: testLabels, idGen: deterministicIdGen('o') }, events: [{ eventId: 'evt-old', text: '旧事件', conflictKeys: [], source: 'sample', ...staticData() }] })
    const legacy = JSON.parse(JSON.stringify(document)) as Record<string, unknown>
    delete legacy.eventLabels
    legacy.worldVersions = (legacy.worldVersions as Record<string, unknown>[]).map(({ summary: _s, ...world }) => world)
    legacy.eventCatalog = (legacy.eventCatalog as Record<string, unknown>[]).map(
      ({ contextProfile: _c, outcomeProfile: _o, labels: _l, effects: _e, ...rest }) => rest
    )
    expect(() => copyLife({ source: legacy as never, idGen: deterministicIdGen('c') })).toThrow()
  })
})
