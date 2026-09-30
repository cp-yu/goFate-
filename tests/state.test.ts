import { describe, expect, it } from 'vitest'
import { synthesizeSnapshot } from '../src/game/state.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import { sampleBirth, sampleRules, testLabels } from './support/samples.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import type { RoundSynthesisPlan } from '../src/game/state.ts'
import type { LlmEffect } from '../src/shared/types.ts'

function baseSnapshot() {
  return createLifeDocument({
    config: sampleBirth,
    rules: sampleRules,
    events: [],
    labels: testLabels,
    idGen: deterministicIdGen('s')
  }).nodes[0]!.snapshot
}

function plan(overrides: Partial<RoundSynthesisPlan> = {}): RoundSynthesisPlan {
  return {
    timespanYears: 1,
    gameTimeYears: 25,
    effects: {},
    llmEffects: [],
    newNpcs: [],
    narrative: '推进了一年',
    input: null,
    ...overrides
  }
}

describe('事件效果只应用一次', () => {
  it('多维静态整数效果各维一次结算，并按维度边界钳制', () => {
    const snapshot = baseSnapshot()
    snapshot.protagonist.abilities.intellect = 9
    const synthesized = synthesizeSnapshot(snapshot, sampleRules, plan({ effects: { intellect: 3, wealth: -2, joy: 1 } }))
    expect(synthesized.protagonist.abilities).toMatchObject({
      intellect: 10,
      wealth: snapshot.protagonist.abilities.wealth! - 2,
      joy: snapshot.protagonist.abilities.joy! + 1,
      physique: snapshot.protagonist.abilities.physique
    })
    expect(() => synthesizeSnapshot(snapshot, sampleRules, plan({ effects: { luck: 1 } }))).toThrow(/luck/)
  })

  it('资源、关系与未兑现事实按类别落地，不重复计入能力', () => {
    const snapshot = baseSnapshot()
    const effects: LlmEffect[] = [
      { category: 'resource', description: '收到一笔稿费' },
      { category: 'relationship', target: '陈舟', description: '成了无话不谈的朋友' },
      { category: 'fact', description: '答应了以后帮忙搬家' }
    ]
    const synthesized = synthesizeSnapshot(snapshot, sampleRules, plan({
      llmEffects: effects,
      newNpcs: [{ name: '陈舟', gender: '男', age: 26, personality: '爽朗', abilities: {}, assets: [] }]
    }))
    expect(synthesized.protagonist.assets).toContain('收到一笔稿费')
    expect(synthesized.relationships.find((relationship) => relationship.npcName === '陈舟')?.description).toBe(
      '成了无话不谈的朋友'
    )
    expect(synthesized.pendingEffects).toContain('答应了以后帮忙搬家')
    expect(synthesized.protagonist.abilities).toEqual(snapshot.protagonist.abilities)
  })

  it('人物与主角随时间变老，历史只追加且声明保留', () => {
    const snapshot = baseSnapshot()
    const synthesized = synthesizeSnapshot(
      snapshot,
      sampleRules,
      plan({
        timespanYears: 3,
        gameTimeYears: 27,
        narrative: '三年过去',
        input: { text: '开工坊', timespanId: 'y3' }
      })
    )
    expect(synthesized.protagonist.age).toBe(snapshot.protagonist.age + 3)
    expect(synthesized.npcs.map((npc) => npc.age)).toEqual(snapshot.npcs.map((npc) => npc.age + 3))
    expect(synthesized.history.at(-1)).toMatchObject({ text: '三年过去' })
    expect(synthesized.declarations.at(-1)).toMatchObject({ text: '开工坊' })
    expect(synthesized.history.slice(0, -1)).toEqual(snapshot.history)
  })
})

describe('适配 Buff 的能力调整进入开局', () => {
  it('buildProtagonist 按既有能力维度应用 Buff 调整并夹紧上下限', async () => {
    const { buildProtagonist } = await import('../src/game/state.ts')
    const rules = {
      ...sampleRules,
      buffs: [
        ...sampleRules.buffs,
        { id: 'rmk-talent-1', name: '神童', description: '智力超群', adjustments: { intellect: 3 } },
        { id: 'rmk-talent-2', name: '病弱', description: '体质羸弱', adjustments: { physique: -3 } },
        { id: 'rmk-talent-3', name: '越界', description: '超出上限', adjustments: { intellect: 99 } }
      ]
    }
    const config = {
      kind: 'birth' as const,
      name: '小满',
      personality: '好奇',
      buffs: ['rmk-talent-1', 'rmk-talent-2', 'rmk-talent-3'],
      desire: 30
    }
    const protagonist = buildProtagonist(config, rules)
    // 神童 +3 与越界 +99 顺序应用，最终夹紧到维度上限 10
    expect(protagonist.abilities.intellect).toBe(10)
    expect(protagonist.abilities.physique).toBe(2)
  })
})
