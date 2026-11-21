import { describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { advanceLife, checkAdvance, fateActive, selectPool, type Deps } from '../../src/gameplay/advance.ts'
import { RejectError } from '../../src/gameplay/errors.ts'
import type { LifeRecord } from '../../src/gameplay/model.ts'
import { choice, effectAnswers, fakeJudge, fakeWriter, makeCatalog, makeLife, noExtraWriter, noul, noWriter, pushAnswers } from './helpers.ts'

const seeds = Array.from({ length: 25 }, (_, i) => i.toString(16).padStart(16, '0'))
const kinds = (questions: Record<string, unknown>) => Object.keys(questions)

describe('没推的年份', () => {
  const catalog = makeCatalog({ 1: { text: '甲' }, 2: { text: '乙' }, 3: { text: '丙' }, 4: { text: '丁' } }, { 10: [[[1, 1], [2, 1], [3, 1], [4, 1]]] })
  const idle = (p: number[], seed: string) => {
    const judge = fakeJudge((_s, questions) => Object.fromEntries(kinds(questions).map((id) => [id, noul(p[Number(id.slice(1))] ?? 0)])))
    return advanceLife({ catalog, judge, writer: noWriter }, makeLife(catalog, { lastAge: 9, seed }), undefined)
  }

  it('合乎逻辑 ≥ 0.7 的才会被抽到：0.72 入选，0.69 不入选；整年不调用 LLM', async () => {
    for (const seed of seeds) {
      const { entry } = await idle([0.72, 0.69, 0.1, 0.1], seed)
      expect(entry.lines).toEqual(['甲'])
      expect(entry.source).toBe('catalog')
    }
  })

  it('全部低于 0.7 时只从概率最高的三条里抽，不调用 LLM', async () => {
    const chosen = new Set<string>()
    for (const seed of seeds) chosen.add((await idle([0.6, 0.55, 0.5, 0.1], seed)).entry.lines[0] as string)
    expect(chosen.has('丁')).toBe(false)
    expect(chosen.size).toBeGreaterThan(1)
  })

  it('候选超过 50 条时，一次判断请求只问其中的 50 条', async () => {
    const events = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [100 + i, { text: `事件${i}` }]))
    const big = makeCatalog(events, { 10: [Array.from({ length: 120 }, (_, i) => [100 + i, 1] as [number, number])] })
    const judge = fakeJudge((_s, questions) => Object.fromEntries(kinds(questions).map((id) => [id, noul(0.9)])))
    await advanceLife({ catalog: big, judge, writer: noWriter }, makeLife(big, { lastAge: 9 }), undefined)
    expect(judge.calls).toHaveLength(1)
    expect(kinds(judge.calls[0]?.questions ?? {})).toHaveLength(50)
  })

  it('没有候选事件时记为平淡的一年，不调用判断接口', async () => {
    const empty = makeCatalog({}, {})
    const judge = fakeJudge(() => ({}))
    const { entry, life } = await advanceLife({ catalog: empty, judge, writer: noWriter }, makeLife(empty, { lastAge: 9 }), undefined)
    expect(entry.lines).toEqual(['平淡的一年。'])
    expect(judge.calls).toHaveLength(0)
    expect(life.state.props.current.age).toBe(10)
  })

  it('命运方向：相关 ≥ 0.7 的权重 ×2；推一把之后第 1～5 年有效，第 6 年起失效', async () => {
    expect(selectPool([{ id: 1, weight: 1, plausible: 0.9, related: 0.8 }, { id: 2, weight: 1, plausible: 0.9, related: 0.69 }])).toEqual([[1, 2], [2, 1]])
    expect([18, 19, 23, 24].map((age) => fateActive({ text: '去考清华', age: 18 }, age))).toEqual([false, true, true, false])

    const fated = makeCatalog({ 1: { text: '复读' } }, { 19: [[[1, 1]]], 24: [[[1, 1]]] })
    const asked = async (lastAge: number) => {
      const judge = fakeJudge((_s, questions) => Object.fromEntries(kinds(questions).map((id) => [id, noul(0.9)])))
      const life: LifeRecord = { ...makeLife(fated, { lastAge }), fate: { text: '去考清华', age: 18 } }
      await advanceLife({ catalog: fated, judge, writer: noWriter }, life, undefined)
      return judge.calls[0]?.questions ?? {}
    }
    expect(kinds(await asked(18))).toEqual(['p0', 'r0'])
    expect(kinds(await asked(23))).toEqual(['p0'])
  })

  it('同一种子的整局重放结果完全相同', async () => {
    const events = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, { text: `事件${i + 1}` }]))
    const game = makeCatalog(events, Object.fromEntries(Array.from({ length: 30 }, (_, age) => [age, [Array.from({ length: 40 }, (_, i) => [i + 1, 1 + (i % 3)] as [number, number])]])))
    const play = async () => {
      const judge = fakeJudge((_s, questions) => Object.fromEntries(kinds(questions).map((id) => [id, noul(0.8)])))
      let life = makeLife(game, { seed: 'f'.repeat(16) })
      for (let i = 0; i < 20; i += 1) life = (await advanceLife({ catalog: game, judge, writer: noWriter }, life, undefined)).life
      return life
    }
    expect(await play()).toEqual(await play())
  })
})

describe('推一把的一年', () => {
  const catalog = makeCatalog({ 1: { text: '考上了' }, 2: { text: '落榜了' } }, { 18: [[[1, 1], [2, 1]]] })
  const base = () => makeLife(catalog, { lastAge: 17, traits: { discipline: 3 }, props: { intelligence: 8 } })
  const judgeWith = (fit: number, extra: Record<string, string> = {}, dead = 0.1) =>
    fakeJudge((_s, questions) => ('difficulty' in questions ? pushAnswers(questions, { success_fit: noul(fit), fail_fit: noul(fit), success_event: choice('c0'), fail_event: choice('c1') }) : effectAnswers(questions, extra, dead)))

  it('有合适的事件：采用事件库的事件，记录成功率组成、成败和来源，并把原文记为命运方向', async () => {
    const judge = judgeWith(0.9)
    const { life, entry } = await advanceLife({ catalog, judge, writer: noWriter }, base(), '去考清华')
    const push = life.pushes[0]
    expect(push).toMatchObject({ age: 18, text: '去考清华', p: 0.38, source: 'catalog' })
    expect(entry.lines).toEqual([push?.success ? '考上了' : '落榜了'])
    expect(life.fate).toEqual({ text: '去考清华', age: 18 })
    expect(judge.calls).toHaveLength(1)
  })

  it('没有合适的事件：LLM 按已定的成败写新事件，属性按固定档位变化，新事件不进入事件库', async () => {
    const writer = fakeWriter('他在考场上发挥失常。')
    const judge = judgeWith(0.74, { charm: '+1', intelligence: '-2' })
    const before = structuredClone(base())
    const { life, entry } = await advanceLife({ catalog, judge, writer }, base(), '去考清华')
    expect(entry).toMatchObject({ source: 'llm', lines: ['他在考场上发挥失常。'] })
    expect(writer.requests[0]?.user).toContain(life.pushes[0]?.success ? '已经确定的结果：成功' : '已经确定的结果：失败')
    expect(life.pushes[0]?.source).toBe('llm')
    expect(life.state.props.current.charm).toBe(before.state.props.current.charm + 1)
    expect(life.state.props.current.intelligence).toBe(8 - 2)
    expect(life.state.events).toEqual([])
    expect(catalog.events.size).toBe(2)
  })

  it('致死门槛 0.8：0.79 不死亡，0.8 死亡，人生结束', async () => {
    const run = (dead: number) => advanceLife({ catalog, judge: judgeWith(0.1, {}, dead), writer: fakeWriter() }, base(), '去冒险')
    expect((await run(0.79)).life.ended).toBe(false)
    const died = (await run(0.8)).life
    expect(died).toMatchObject({ ended: true, endReason: 'death' })
  })

  it('推一把可以替换上一次的命运方向', async () => {
    const first = (await advanceLife({ catalog, judge: judgeWith(0.9), writer: noWriter }, base(), '去考清华')).life
    const second = { ...first, state: { ...first.state } }
    const catalog2 = makeCatalog({ 1: { text: '甲' }, 2: { text: '乙' } }, { 19: [[[1, 1], [2, 1]]] })
    const next = (await advanceLife({ catalog: catalog2, judge: judgeWith(0.9), writer: noWriter }, second, '去创业')).life
    expect(next.fate).toEqual({ text: '去创业', age: 19 })
    expect(next.pushes).toHaveLength(2)
  })

  it('只有空白的推一把按没推处理', async () => {
    const judge = fakeJudge((_s, questions) => Object.fromEntries(kinds(questions).map((id) => [id, noul(0.9)])))
    const { life } = await advanceLife({ catalog, judge, writer: noWriter }, base(), '   ')
    expect(life.pushes).toEqual([])
    expect(kinds(judge.calls[0]?.questions ?? {})).toEqual(['p0', 'p1'])
  })
})

describe('一轮作为整体生效', () => {
  const catalog = makeCatalog({ 1: { text: '考上了' }, 2: { text: '落榜了' } }, { 18: [[[1, 1], [2, 1]]] })
  const life = makeLife(catalog, { lastAge: 17 })

  it('判断最终失败时人生保持不变，玩家重试后骰子结果与失败前一致', async () => {
    const snapshot = structuredClone(life)
    const broken: Deps = {
      catalog,
      judge: fakeJudge(() => {
        throw new CallFailedError('请求超时', 3)
      }),
      writer: noWriter
    }
    await expect(advanceLife(broken, life, '去考清华')).rejects.toBeInstanceOf(CallFailedError)
    expect(life).toEqual(snapshot)

    const working = { catalog, judge: fakeJudge((_s, q) => pushAnswers(q)), writer: noWriter }
    const retried = await advanceLife(working, life, '去考清华')
    const again = await advanceLife(working, life, '去考清华')
    expect(retried.life.pushes[0]?.roll).toBe(again.life.pushes[0]?.roll)
    expect(life).toEqual(snapshot)
  })

  it('撰写阶段最终失败时，已经完成的判断也不留下任何记录', async () => {
    const judge = fakeJudge((_s, q) => pushAnswers(q, { success_fit: noul(0.1), fail_fit: noul(0.1) }))
    const writer = noExtraWriter(new CallFailedError('LLM 超时', 3))
    const snapshot = structuredClone(life)
    await expect(advanceLife({ catalog, judge, writer }, life, '去考清华')).rejects.toBeInstanceOf(CallFailedError)
    expect(life).toEqual(snapshot)
  })
})

describe('规则检查与结局', () => {
  const catalog = makeCatalog({ 1: { text: '平安' }, 2: { text: '你死了。', effect: { LIF: -1 } } }, { 8: [[[1, 1]]], 9: [[[1, 1]]], 50: [[[2, 1]]], 100: [[[1, 1]]] })

  it('9 岁以前不能推一把，人生不变；9 岁这一年可以', () => {
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 7 }), '去考清华')).toThrow(RejectError)
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 8 }), '去考清华')).not.toThrow()
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 7 }), undefined)).not.toThrow()
  })

  it('人生结束后推进被拒绝', async () => {
    const ended = { ...makeLife(catalog, { lastAge: 50 }), ended: true }
    await expect(advanceLife({ catalog, judge: fakeJudge(() => ({})), writer: noWriter }, ended, undefined)).rejects.toMatchObject({ status: 409 })
  })

  it('生命值小于 1 时死亡，人生结束', async () => {
    const judge = fakeJudge((_s, q) => Object.fromEntries(kinds(q).map((id) => [id, noul(0.9)])))
    const { life } = await advanceLife({ catalog, judge, writer: noWriter }, makeLife(catalog, { lastAge: 49 }), undefined)
    expect(life).toMatchObject({ ended: true, endReason: 'death' })
    expect(life.history.at(-1)?.lines).toEqual(['你死了。'])
  })

  it('100 岁这一轮结算后仍活着：追加寿终正寝作为最后一条经历，人生结束', async () => {
    const judge = fakeJudge((_s, q) => Object.fromEntries(kinds(q).map((id) => [id, noul(0.9)])))
    const { life } = await advanceLife({ catalog, judge, writer: noWriter }, makeLife(catalog, { lastAge: 99 }), undefined)
    expect(life).toMatchObject({ ended: true, endReason: 'cap' })
    expect(life.history.at(-1)).toMatchObject({ source: 'ending', lines: ['你寿终正寝，走完了这一生。'] })
    expect(life.history).toHaveLength(2)
  })
})
