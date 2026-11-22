import { describe, expect, it } from 'vitest'
import { applyEvent, candidatesFor, flatOf, triggerTalents, CANDIDATE_CAP, FILLER_IDS } from '../../src/gameplay/catalog.ts'
import { loadCatalog } from '../../src/server/catalog-file.ts'
import { check } from '../../src/gameplay/condition.ts'
import { rngFor } from '../../src/gameplay/rng.ts'
import { makeCatalog, makeLife } from './helpers.ts'

const many = (from: number, count: number): [number, number][] => Array.from({ length: count }, (_, i) => [from + i, 1])
const eventsOf = (ids: number[]) => Object.fromEntries(ids.map((id) => [id, { text: `事件${id}` }]))

describe('导入的 remake 数据', () => {
  const catalog = loadCatalog('data/remake.json')

  it('带有按年龄的权重、优先级分层和属性/生命影响', () => {
    const birth = catalog.ages.get(0) as [number, number][][]
    expect(birth.length).toBeGreaterThan(1)
    expect([...catalog.ages.values()].some((levels) => levels.some((level) => level.some(([, weight]) => weight !== 1)))).toBe(true)
    const dies = [...catalog.events.values()].filter((event) => event.effect?.LIF)
    expect(dies.length).toBeGreaterThan(0)
    expect([...catalog.events.values()].some((event) => event.effect?.INT)).toBe(true)
    expect(catalog.talents.size).toBeGreaterThan(100)
  })
})

describe('候选集', () => {
  it('最高可用层超过 50 条时随机抽 50 条，同一种子同一年龄重放得到同样的 50 条', () => {
    const ids = Array.from({ length: 120 }, (_, i) => 100 + i)
    const catalog = makeCatalog(eventsOf(ids), { 9: [many(100, 120)] })
    const state = makeLife(catalog, { lastAge: 9 }).state
    const first = candidatesFor(catalog, state, 'seed-a')
    expect(first).toHaveLength(CANDIDATE_CAP)
    expect(new Set(first.map((c) => c.id)).size).toBe(CANDIDATE_CAP)
    expect(candidatesFor(catalog, state, 'seed-a')).toEqual(first)
    expect(candidatesFor(catalog, state, 'seed-b')).not.toEqual(first)
  })

  it('不超过 50 条时全部入选并带上该年龄的权重', () => {
    const catalog = makeCatalog(eventsOf([1, 2, 3]), { 9: [[[1, 1], [2, 0.03], [3, 5]]] })
    const state = makeLife(catalog, { lastAge: 9 }).state
    expect(candidatesFor(catalog, state, 's')).toEqual([{ id: 1, weight: 1 }, { id: 2, weight: 0.03 }, { id: 3, weight: 5 }])
  })

  it('必然事件层优先：候选只来自最高的可用层；该层没有符合条件的事件才看下一层', () => {
    const catalog = makeCatalog({ 1: { text: '必然' }, 2: { text: '普通甲' }, 3: { text: '普通乙' }, 4: { text: '被排除的必然', include: 'AGE>100' } }, { 9: [[[1, 1]], [[2, 1], [3, 1]]], 10: [[[4, 1]], [[2, 1]]] })
    expect(candidatesFor(catalog, makeLife(catalog, { lastAge: 9 }).state, 's').map((c) => c.id)).toEqual([1])
    expect(candidatesFor(catalog, makeLife(catalog, { lastAge: 10 }).state, 's').map((c) => c.id)).toEqual([2])
  })

  it('没有任何符合条件的事件时返回空候选集', () => {
    const catalog = makeCatalog({ 1: { text: '要求高智力', include: 'INT>9' } }, { 9: [[[1, 1]]] })
    expect(candidatesFor(catalog, makeLife(catalog, { lastAge: 9 }).state, 's')).toEqual([])
    expect(candidatesFor(catalog, makeLife(catalog, { lastAge: 50 }).state, 's')).toEqual([])
  })
})

describe('条件与结算', () => {
  it('属性比较、集合包含与 & | 组合', () => {
    const catalog = makeCatalog({}, {})
    const state = makeLife(catalog, { lastAge: 50, props: { money: 6 } }).state
    state.events.push(10679)
    const flat = flatOf(state)
    expect(check(flat, 'AGE?[50]')).toBe(true)
    expect(check(flat, '(MNY<8)|(TLT?[1012])')).toBe(true)
    expect(check(flat, '(MNY>8)&(AGE>10)')).toBe(false)
    expect(check(flat, 'EVT![20000]')).toBe(true)
    expect(check(flat, 'EVT?[10679,10680]')).toBe(true)
  })

  it('事件影响属性与生命，维护一生的最高/最低值，并按分支条件连续结算', () => {
    const catalog = makeCatalog(
      { 1: { text: '生病', effect: { STR: -3, LIF: 0 }, branch: [['STR<3', 2]] }, 2: { text: '病危', effect: { LIF: -1 } } },
      {}
    )
    const state = makeLife(catalog, { lastAge: 20, props: { strength: 4 } }).state
    const { state: next, ids } = applyEvent(catalog, state, 1)
    expect(ids).toEqual([1, 2])
    expect(next.props.current.strength).toBe(1)
    expect(next.props.lowest.strength).toBe(1)
    expect(next.props.highest.strength).toBe(4)
    expect(next.life).toBe(0)
    expect(state.life).toBe(1)
  })

  it('天赋按条件触发，到达触发上限后不再触发', () => {
    const catalog = makeCatalog({}, {}, { 1051: { name: '知天命', description: '', condition: 'AGE?[50]', max: 1, grade: 0, effect: { INT: 1, SPR: 1 } } })
    const life = makeLife(catalog, { lastAge: 50 })
    life.state.talents = [1051]
    const first = triggerTalents(catalog, life.state, rngFor('s', 50, 'talent'))
    expect(first.triggered).toEqual([1051])
    expect(first.state.props.current.intelligence).toBe(6)
    expect(triggerTalents(catalog, first.state, rngFor('s', 50, 'talent')).triggered).toEqual([])
  })

  it('填充事件名单固定为 7 个；带年龄感的“胃口越来越小”不是填充事件', () => {
    const catalog = loadCatalog('data/remake.json')
    const texts = [...FILLER_IDS].sort().map((id) => (catalog.events.get(id) as { text: string }).text)
    expect(texts).toEqual([
      '平平淡淡，没有什么特别的事。',
      '可能是运气不佳，这年里有好多小事让你烦心。',
      '比较顺风顺水，快乐的一年。',
      '普通的家庭生活。',
      '你感觉生活越来越无趣，你很怀念小时候。',
      '无事发生。',
      '无事发生。'
    ])
    const aging = [...catalog.events].find(([, event]) => event.text.includes('你的胃口越来越小'))
    expect(aging).toBeDefined()
    expect(FILLER_IDS.has(aging?.[0] as number)).toBe(false)
  })
})
