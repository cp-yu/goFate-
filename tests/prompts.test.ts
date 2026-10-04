import { describe, expect, it } from 'vitest'
import { generationPrompt, parseGenerationResult } from '../src/ai/prompts.ts'
import { roundDocument } from './support/round-fixtures.ts'

const allowed = { generateCurrentEvent: true, generateDerivedEvents: true, requireCurrentEvent: true }
const derivedOnly = { generateCurrentEvent: false, generateDerivedEvents: true, requireCurrentEvent: false }
import { sampleRules, staticData, testLabels } from './support/samples.ts'
import type { Snapshot } from '../src/shared/types.ts'

function snapshot(): Snapshot {
  return roundDocument([]).nodes[0]!.snapshot
}

const knownKeys = ['career-crisis', 'social']
const known = { conflictKeys: knownKeys, labels: testLabels, dimensionIds: sampleRules.dimensions.map((dimension) => dimension.id), usedLabelIds: ['layoff', 'social'] }

describe('结构化生成提示词携带完整语境', () => {
  it('提示词包含年龄、时间范围、人物关系、历史、世界、限制与固定 P/R', () => {
    const prompt = generationPrompt({
      input: { text: '和朋友开工坊，但不能借债', timespanId: 'y1' },
      success: true,
      p: 0.62,
      r: 0.41,
      generateCurrentEvent: true,
      generateDerivedEvents: false,
      completionSide: 'failure',
      gameTimeYears: 24,
      granularityYears: 1,
      protagonist: snapshot().protagonist,
      npcs: [{ name: '陈舟', age: 26 }],
      relationships: [{ npcName: '陈舟', description: '大学同学', sinceGameTimeYears: 24 }],
      history: Array.from({ length: 30 }, (_, index) => ({ gameTimeYears: index, text: index === 0 ? '大学毕业，独自来到港口城市' : `第 ${index} 年` })),
      declarations: [{ text: '第一次想开店', madeAtGameTimeYears: 20 }, { text: '再试一次', madeAtGameTimeYears: 22 }],
      world: '港口城市的老城区',
      knownConflictKeys: knownKeys.map((key) => ({ key, meaning: key })),
      eventLabels: testLabels,
      dimensions: [{ id: 'intellect', name: '智力' }]
    })

    const user = prompt.user as Record<string, unknown>
    expect(user.gameTimeYears).toBe(24)
    expect(user.granularityYears).toBe(1)
    expect(user.fixedCheck).toEqual({ p: 0.62, r: 0.41 })
    expect(user.intent).toBe('和朋友开工坊，但不能借债')
    expect('constraints' in user).toBe(false)
    expect(JSON.stringify(user.npcs)).toContain('陈舟')
    expect(JSON.stringify(user.relationships)).toContain('大学同学')
    expect(user.history).toHaveLength(30)
    expect(JSON.stringify(user.history)).toContain('大学毕业')
    expect(user.declarations).toEqual([{ text: '第一次想开店', madeAtGameTimeYears: 20 }, { text: '再试一次', madeAtGameTimeYears: 22 }])
    expect(user.world).toBe('港口城市的老城区')
    // 效果模板逐一列出全部能力维度，衍生事件不得省略未变化的维度
    expect(user.effectsTemplate).toEqual({ intellect: 0 })
    expect(prompt.system).toContain('effectsTemplate')
    expect(JSON.stringify(prompt.system)).toContain('不可改写')
    expect(JSON.stringify(prompt.system)).toContain('不自行扩大范围')
  })

  it('5 岁上下文不会缺省成年身份', () => {
    const child = { ...snapshot().protagonist, name: '小满', age: 5 }
    const prompt = generationPrompt({
      input: null,
      success: null,
      p: null,
      r: null,
      generateCurrentEvent: true,
      generateDerivedEvents: false,
      gameTimeYears: 5,
      granularityYears: 1,
      protagonist: child,
      npcs: [],
      relationships: [],
      history: [],
      declarations: [],
      world: '南方小城',
      knownConflictKeys: [],
      eventLabels: [],
      dimensions: []
    })
    const user = prompt.user as Record<string, unknown>
    expect((user.protagonist as { age: number }).age).toBe(5)
    expect(JSON.stringify(prompt.system)).toMatch(/实际年龄/)
  })
})

describe('生成结果结构校验', () => {
  it('要求生成当前事件时缺失即报错', () => {
    expect(() =>
      parseGenerationResult({ currentEvent: null, narrative: 'n', effects: [], derivedEvents: [], newNpcs: [] }, known, { ...allowed, generateCurrentEvent: false })
    ).toThrow(/缺少新事件/)
  })

  it('冲突标记必须来自受控词表', () => {
    expect(() =>
      parseGenerationResult(
        {
          currentEvent: { text: '事件', conflictKeys: ['unknown-key'] },
          narrative: 'n',
          effects: [],
          derivedEvents: [],
          newNpcs: []
        },
        known,
        allowed
      )
    ).toThrow(/未知冲突标记/)
  })

  it('合法结果通过解析且保留各字段', () => {
    const draft = parseGenerationResult(
      {
        currentEvent: { text: '摆摊遇挫', conflictKeys: ['career-crisis'] },
        narrative: '摆摊失败',
        effects: [{ category: 'fact', description: '答应帮忙' }],
        derivedEvents: [{
          text: '下次一起摆摊',
          conflictKeys: [],
          relatedCharacters: [],
          cause: '本子步的即兴发挥留下了合作机会',
          conditions: [],
          ...staticData()
        }],
        newNpcs: [{ name: '赵青', gender: '男', age: 30, personality: '沉稳', abilities: {}, assets: [] }]
      },
      known,
      allowed
    )
    expect(draft.currentEvent).toEqual({ text: '摆摊遇挫', conflictKeys: ['career-crisis'] })
    expect(draft.newNpcs).toEqual([{ name: '赵青', gender: '男', age: 30, personality: '沉稳', abilities: {}, assets: [] }])

    expect(draft.derivedEvents[0]).toMatchObject({ labels: ['social'], effects: staticData().effects })
    // 新人物缺少性别/性格/能力/资产时明确报错
    expect(() =>
      parseGenerationResult(
        { currentEvent: null, narrative: 'n', effects: [], derivedEvents: [], newNpcs: [{ name: '缺资料', age: 20 }] },
        known,
        false
      )
    ).toThrow(/新人物/)
    // 衍生事件缺少保留字段时明确报错
    expect(() =>
      parseGenerationResult(
        { currentEvent: null, narrative: 'n', effects: [], derivedEvents: [{ text: '缺字段', conflictKeys: [] }], newNpcs: [] },
        known,
        false
      )
    ).toThrow(/衍生事件/)
  })
})

describe('生成契约不含叙事字段', () => {
  it('系统提示词与用户载荷不再包含 narrative 输出契约，侧别标注进入载荷', () => {
    const prompt = generationPrompt({
      input: { text: '开工坊', timespanId: 'y1' },
      success: false,
      p: 0.35,
      r: 0.8,
      generateCurrentEvent: true,
      generateDerivedEvents: false,
      completionSide: 'failure',
      gameTimeYears: 24,
      granularityYears: 1,
      protagonist: snapshot().protagonist,
      npcs: [],
      relationships: [],
      history: [],
      declarations: [],
      world: '港口城市',
      knownConflictKeys: [],
      eventLabels: [],
      dimensions: [{ id: 'joy', name: '快乐' }]
    })
    // JSON 契约只含 currentEvent/effects/derivedEvents/newNpcs
    expect(prompt.system).not.toMatch(/"narrative"/)
    expect(prompt.system).toContain('currentEvent')
    const user = prompt.user as Record<string, unknown>
    expect(user.completionSide).toBe('failure')
    expect('narrative' in user).toBe(false)
  })
})

describe('衍生事件的静态完备性', () => {
  const base = { currentEvent: null, effects: [], newNpcs: [] }
  const derived = (extra: Record<string, unknown>) => ({ text: '后续', conflictKeys: [], relatedCharacters: [], cause: '伏笔', conditions: [], ...staticData(), ...extra })

  it('越界轴、倒置区间、非叶子标签、父链无效或非整数效果都拒绝持久化', () => {
    const open = staticData().contextProfile
    const broken = [
      derived({ contextProfile: { ...open, stage: [0, 12] } }),
      derived({ outcomeProfile: { ...open, pressure: [6, 1] } }),
      derived({ labels: ['life', 'work'] }),
      derived({ labels: ['work'] }),
      derived({ labels: ['ghost'] }),
      derived({ effects: { ...staticData().effects, joy: 1.5 } })
    ]
    for (const item of broken) {
      expect(() => parseGenerationResult({ ...base, derivedEvents: [item] }, known, derivedOnly)).toThrow()
    }
    expect(() =>
      parseGenerationResult({ ...base, derivedEvents: [], newLabels: [{ id: 'orphan', name: '孤儿', parentId: 'missing' }] }, known, derivedOnly)
    ).toThrow(/新标签/)
  })

  it('新增子标签不能使目录已用叶子失效', () => {
    expect(() => parseGenerationResult(
      { ...base, derivedEvents: [derived({ labels: ['friends'] })], newLabels: [{ id: 'friends', name: '友谊', parentId: 'layoff' }] },
      known,
      derivedOnly
    )).toThrow(/叶子/)
  })

  it('确有必要的新标签带父位置随衍生事件一起返回', () => {
    const draft = parseGenerationResult(
      { ...base, derivedEvents: [derived({ labels: ['market'] })], newLabels: [{ id: 'market', name: '集市', parentId: 'work' }] },
      known,
      derivedOnly
    )
    expect(draft.newLabels).toEqual([{ id: 'market', name: '集市', parentId: 'work' }])
    expect(draft.derivedEvents[0]!.labels).toEqual(['market'])
  })
})
