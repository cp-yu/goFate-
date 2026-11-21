import { describe, expect, it } from 'vitest'
import { computeP, resolvePush, succeeds } from '../../src/gameplay/push.ts'
import { candidatesFor } from '../../src/gameplay/catalog.ts'
import { choice, fakeJudge, makeCatalog, makeLife, noul, pushAnswers } from './helpers.ts'

describe('成功率公式', () => {
  it('考清华：很难 20%，智力 8 得 +12%，自律 3 正面得 +6%，合计 38%', () => {
    const result = computeP('hard', 8, 3, 1)
    expect(result).toMatchObject({ base: 20, attrDelta: 12, traitDelta: 6 })
    expect(result.p).toBe(0.38)
  })

  it('上限 98%、下限 2%，修正各有上下限', () => {
    expect(computeP('sure', 10, 5, 1).p).toBe(0.98)
    expect(computeP('impossible', 0, 5, -1).p).toBe(0.02)
    expect(computeP('even', 100, 100, 1)).toMatchObject({ attrDelta: 20, traitDelta: 10 })
    expect(computeP('even', 5, 0, 1)).toMatchObject({ attrDelta: 0, traitDelta: 0, p: 0.5 })
  })

  it('属性“无关”时没有属性修正；性格负面方向反向修正', () => {
    expect(computeP('even', null, -4, 1)).toMatchObject({ attrDelta: 0, traitDelta: -8 })
    expect(computeP('even', null, -4, -1).traitDelta).toBe(8)
  })

  it('骰子恰好等于 P 时判定失败', () => {
    expect(succeeds(0.38, 0.38)).toBe(false)
    expect(succeeds(0.3799, 0.38)).toBe(true)
  })
})

describe('推一把裁定', () => {
  const catalog = makeCatalog({ 1: { text: '考上了' }, 2: { text: '落榜了' } }, { 18: [[[1, 1], [2, 1]]] })
  const life = makeLife(catalog, { lastAge: 18, traits: { discipline: 3 }, props: { intelligence: 8 } })
  const candidates = candidatesFor(catalog, life.state, life.seed)

  it('一次请求问全部问题，算出 38%，记录组成并按对应一侧采用事件', async () => {
    const judge = fakeJudge((_state, questions) => pushAnswers(questions, { success_event: choice('c0'), fail_event: choice('c1') }))
    const { record, adopted } = await resolvePush({ catalog, judge }, life, life.state, candidates, '去考清华')
    expect(judge.calls).toHaveLength(1)
    expect(Object.keys(judge.calls[0]?.questions ?? {}).sort()).toEqual(['attr', 'difficulty', 'direction', 'fail_event', 'fail_fit', 'success_event', 'success_fit', 'trait'])
    expect(record).toMatchObject({ age: 18, text: '去考清华', difficulty: 'hard', base: 20, p: 0.38, attr: { key: 'intelligence', value: 8, delta: 12 }, trait: { key: 'discipline', value: 3, direction: 1, delta: 6 } })
    expect(adopted).toBe(record.success ? 1 : 2)
  })

  it('对应一侧“有合适的事件”为 0.75 时采用事件库的事件，0.74 时转交叙事撰写', async () => {
    const run = async (fit: number) => (await resolvePush({ catalog, judge: fakeJudge((_s, q) => pushAnswers(q, { success_fit: noul(fit), fail_fit: noul(fit) })) }, life, life.state, candidates, '去考清华')).adopted
    expect(await run(0.75)).not.toBeNull()
    expect(await run(0.74)).toBeNull()
  })

  it('候选为空时不问事件相关的题，直接转交叙事撰写', async () => {
    const judge = fakeJudge((_s, q) => pushAnswers(q))
    const { adopted } = await resolvePush({ catalog, judge }, life, life.state, [], '去考清华')
    expect(adopted).toBeNull()
    expect(Object.keys(judge.calls[0]?.questions ?? {}).sort()).toEqual(['attr', 'difficulty', 'direction', 'trait'])
  })

  it('同一年的骰子由种子决定：重放得到同样的 R', async () => {
    const judge = fakeJudge((_s, q) => pushAnswers(q))
    const a = await resolvePush({ catalog, judge }, life, life.state, candidates, '去考清华')
    const b = await resolvePush({ catalog, judge }, life, life.state, candidates, '去考清华')
    expect(b.record.roll).toBe(a.record.roll)
  })
})
