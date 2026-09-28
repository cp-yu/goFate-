import { describe, expect, it } from 'vitest'
import { synthesizeSnapshot } from '../src/game/state.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import { sampleBirth, sampleRules } from './support/samples.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import type { RoundSynthesisPlan } from '../src/game/state.ts'
import type { ContributionAnswer, LlmEffect } from '../src/shared/types.ts'

function baseSnapshot() {
  return createLifeDocument({
    config: sampleBirth,
    rules: sampleRules,
    events: [],
    idGen: deterministicIdGen('s')
  }).nodes[0]!.snapshot
}

function plan(overrides: Partial<RoundSynthesisPlan> = {}): RoundSynthesisPlan {
  return {
    timespanYears: 1,
    gameTimeYears: 25,
    contributions: [],
    llmEffects: [],
    newNpcs: [],
    narrative: '推进了一年',
    input: null,
    ...overrides
  }
}

describe('能力贡献与本轮效果统一合成', () => {
  it('贡献映射只应用一次，P/R 与能力变化互不覆盖', () => {
    const snapshot = baseSnapshot()
    const contributions: ContributionAnswer[] = [
      { dimensionId: 'intellect', score: 4, appliedDelta: sampleRules.contributionDeltas[4]! }
    ]
    const synthesized = synthesizeSnapshot(snapshot, sampleRules, plan({ contributions }))
    expect(synthesized.protagonist.abilities.intellect).toBe(snapshot.protagonist.abilities.intellect + 2)
  })

  it('越界贡献被夹取到维度边界', () => {
    const snapshot = baseSnapshot()
    const maxed = baseSnapshot()
    maxed.protagonist.abilities.intellect = 10
    const contributions: ContributionAnswer[] = [{ dimensionId: 'intellect', score: 4, appliedDelta: 2 }]
    const synthesized = synthesizeSnapshot(maxed, sampleRules, plan({ contributions }))
    expect(synthesized.protagonist.abilities.intellect).toBe(10)
    void snapshot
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
        input: { text: '开工坊', constraints: ['不能借债'], timespanId: 'y3' }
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
