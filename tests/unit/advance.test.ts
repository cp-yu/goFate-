import { describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import type { JudgePort } from '../../src/foundation/judge.ts'
import type { SafeWriter } from '../../src/foundation/writer.ts'
import { advanceLife, checkAdvance, type Deps } from '../../src/gameplay/advance.ts'
import { RejectError } from '../../src/gameplay/errors.ts'
import type { PoolEvent } from '../../src/gameplay/model.ts'
import type { PushRecord } from '../../src/shared/types.ts'
import { entry, fakeJudge, fakeWriter, level, makeCatalog, makeLife, noExtraWriter, noWriter, scripted } from './helpers.ts'

const seeds = Array.from({ length: 25 }, (_, i) => i.toString(16).padStart(16, '0'))
const sampleSeeds = Array.from({ length: 240 }, (_, i) => (i + 100).toString(16).padStart(16, '0'))
const keys = (questions: Record<string, unknown> | undefined) => Object.keys(questions ?? {})
const deps = (catalog: ReturnType<typeof makeCatalog>, judge: JudgePort = scripted(), writer: SafeWriter = fakeWriter()): Deps => ({ catalog, judge, writer })

describe('没推的年份：合理并符合走向', () => {
  const catalog = makeCatalog({ 1: { text: '甲' }, 2: { text: '乙' }, 3: { text: '丙' }, 4: { text: '丁' } }, { 10: [[[1, 1], [2, 1], [3, 1], [4, 1]]] })

  it.each([0.70, 0.72])('合格线 0.7：%f 入选、0.69 不入选；有合格事件时不调用 LLM', async (plausible) => {
    const p: Record<string, number> = { p0: plausible, p1: 0.69, p2: 0.1, p3: 0.1 }
    for (const seed of seeds) {
      const { entry: year } = await advanceLife(deps(catalog, scripted({ plausible: (id) => p[id] ?? 0 }), noWriter), makeLife(catalog, { lastAge: 9, seed }), undefined)
      expect(year.lines).toEqual(['甲'])
      expect(year.source).toBe('catalog')
    }
  })

  it('与已推动的走向冲突的事件不会被抽到：电竞路线上的 15 岁抽不到“考到重点高中”', async () => {
    const school = makeCatalog({ 1: { text: '你考到了一所重点高中。' }, 2: { text: '你在网吧通宵打比赛。' } }, { 15: [[[1, 1], [2, 1]]] })
    const judge = scripted({ plausible: (_id, text) => (text.includes('重点高中') ? 0.4 : 0.9) })
    for (const seed of seeds) {
      const life = makeLife(school, { lastAge: 14, seed, goal: { text: '准备电竞事业', age: 9 } })
      const { entry: year } = await advanceLife(deps(school, judge, noWriter), life, undefined)
      expect(year.lines).toEqual(['你在网吧通宵打比赛。'])
    }
    const asked = judge.calls[0]
    expect(JSON.stringify(asked?.state)).toContain('准备电竞事业（9岁起）')
    expect(asked?.questions.p0?.instructions).toContain('符合他现在的人生走向')
  })

  it('全部低于 0.7 时由 LLM 当场写当年事件，不从低于合格线的候选里抽', async () => {
    const writer = fakeWriter('这一年你在街角遇到了一位老朋友。')
    const judge = scripted({ plausible: () => 0.6 })
    const { entry: year, life } = await advanceLife(deps(catalog, judge, writer), makeLife(catalog, { lastAge: 9 }), undefined)
    expect(year).toMatchObject({ source: 'llm', lines: ['这一年你在街角遇到了一位老朋友。'] })
    expect(writer.requests).toHaveLength(1)
    expect(writer.requests[0]?.system).toMatch(/第二人称.*“你”/)
    expect(life.state.events).toEqual([])
  })

  it('没有候选事件时不问候选判断题，直接由 LLM 写；写完只发一次属性与死亡判断', async () => {
    const empty = makeCatalog({}, {})
    const judge = scripted()
    const writer = fakeWriter('平静中也有小小的变化。')
    const { entry: year } = await advanceLife(deps(empty, judge, writer), makeLife(empty, { lastAge: 9 }), undefined)
    expect(year.source).toBe('llm')
    expect(judge.calls).toHaveLength(1)
    expect(keys(judge.calls[0]?.questions)).toContain('dead')
    expect(keys(judge.calls[0]?.questions)).not.toContain('p0')
  })

  it('候选超过 50 条时，一次判断请求只问其中的 50 条', async () => {
    const events = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [100 + i, { text: `事件${i}` }]))
    const big = makeCatalog(events, { 10: [Array.from({ length: 120 }, (_, i) => [100 + i, 1] as [number, number])] })
    const judge = scripted()
    await advanceLife(deps(big, judge, noWriter), makeLife(big, { lastAge: 9 }), undefined)
    expect(judge.calls).toHaveLength(1)
    expect(keys(judge.calls[0]?.questions)).toHaveLength(50)
  })

  it('同一种子的整局重放结果完全相同', async () => {
    const events = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, { text: `事件${i + 1}` }]))
    const game = makeCatalog(events, Object.fromEntries(Array.from({ length: 30 }, (_, age) => [age, [Array.from({ length: 40 }, (_, i) => [i + 1, 1 + (i % 3)] as [number, number])]])))
    const play = async () => {
      let life = makeLife(game, { seed: 'f'.repeat(16) })
      for (let i = 0; i < 20; i += 1) life = (await advanceLife(deps(game, scripted({ plausible: () => 0.8 }), noWriter), life, undefined)).life
      return life
    }
    expect(await play()).toEqual(await play())
  })
})

describe('填充事件', () => {
  const filler = makeCatalog({ 10069: { text: '平平淡淡，没有什么特别的事。' }, 10070: { text: '好多小事烦心。' }, 2: { text: '你升职了。' } }, { 10: [[[10069, 1], [10070, 1], [2, 8]]] })
  const onlyFiller = makeCatalog({ 10069: { text: '平平淡淡，没有什么特别的事。' }, 10070: { text: '好多小事烦心。' } }, { 10: [[[10069, 4], [10070, 1]]] })
  const after = (text: string, over = {}) => [entry(9, text, { filler: true, ...over })]

  it('上一年是填充事件，今年合格的只剩填充事件：一定由 LLM 当场写', async () => {
    for (const seed of seeds) {
      const writer = fakeWriter('他换了一份新工作。')
      const { entry: year } = await advanceLife(deps(onlyFiller, scripted(), writer), makeLife(onlyFiller, { lastAge: 9, seed, history: after('平平淡淡，没有什么特别的事。') }), undefined)
      expect(year.source).toBe('llm')
      expect(writer.requests).toHaveLength(1)
    }
  })

  it('上一年是填充事件，今年还有别的合格事件：一定不是填充事件', async () => {
    for (const seed of seeds) {
      const { entry: year } = await advanceLife(deps(filler, scripted(), noWriter), makeLife(filler, { lastAge: 9, seed, history: after('平平淡淡，没有什么特别的事。') }), undefined)
      expect(year.lines).toEqual(['你升职了。'])
      expect(year.filler).toBe(false)
    }
  })

  it('上一年不是填充事件、合格的只剩填充事件：50% 抽填充、50% 由 LLM 写，同一种子重放结果相同', async () => {
    const outcome = async (seed: string, withRejectedPool = false) => {
      const writer = fakeWriter('你换了一份新工作。')
      const pool = withRejectedPool ? [{ text: '不合格的后续事件。', positive: true, from: 10, to: 12 }] : []
      const judge = scripted({ plausible: (id) => id.startsWith('q') ? 0.69 : 0.9 })
      const { entry: year } = await advanceLife(deps(onlyFiller, judge, writer), makeLife(onlyFiller, { lastAge: 9, seed, pool, history: [entry(9, '你升职了。')] }), undefined)
      return year
    }
    const first = await Promise.all(sampleSeeds.map((seed) => outcome(seed)))
    expect(first).toEqual(await Promise.all(sampleSeeds.map((seed) => outcome(seed))))
    expect(first).toEqual(await Promise.all(sampleSeeds.map((seed) => outcome(seed, true))))
    const filled = first.filter((year) => year.filler)
    expect(filled.length / first.length).toBeGreaterThan(0.4)
    expect(filled.length / first.length).toBeLessThan(0.6)
    expect(first.filter((year) => year.source === 'llm')).toHaveLength(first.length - filled.length)
    const heavier = filled.filter((year) => year.lines[0]?.startsWith('平平淡淡')).length
    expect(heavier / filled.length).toBeGreaterThan(0.7)
    expect(heavier / filled.length).toBeLessThan(0.9)
  })

  it('只剩填充时，固定种子在 50% 两侧分别抽填充和当场写', async () => {
    const advance = (seed: string) => advanceLife(deps(onlyFiller), makeLife(onlyFiller, { lastAge: 9, seed }), undefined)
    // 填充骰分别为 0.49976、0.50041，不只是检验两个分支大约各半。
    expect((await advance('0000000000000283')).entry).toMatchObject({ source: 'catalog', filler: true })
    expect((await advance('000000000000033c')).entry.source).toBe('llm')
  })

  it('上一年不是填充事件、还有非填充的合格事件：填充事件照常按权重参与抽取', async () => {
    const years = await Promise.all(sampleSeeds.map(async (seed) => (await advanceLife(deps(filler, scripted(), noWriter), makeLife(filler, { lastAge: 9, seed, history: [entry(9, '你升职了。')] }), undefined)).entry))
    expect(years.every((year) => year.source === 'catalog')).toBe(true)
    const heavier = years.filter((year) => year.lines[0] === '你升职了。').length
    expect(heavier / years.length).toBeGreaterThan(0.7)
    expect(heavier / years.length).toBeLessThan(0.9)
  })
})

describe('事件库与剧情池两个来源', () => {
  const catalog = makeCatalog({ 1: { text: '甲' } }, { 10: [[[1, 1]]] })
  const injury: PoolEvent = { text: '训练中手腕受伤了。', positive: false, from: 10, to: 12 }
  const life = (seed: string, pool = [injury]) => makeLife(catalog, { lastAge: 9, seed, pool, pushes: [{ age: 9, text: '练电竞', kind: 'now', status: 'done', p: 0.5, level: 3, roll: 0.1, success: true }] })

  it('剧情池恰好 0.70 也合格：旁边只有合格填充时只用剧情池', async () => {
    const mixed = makeCatalog({ 1: { text: '与你的经历不符' }, 10069: { text: '平平淡淡。' } }, { 10: [[[1, 1], [10069, 1]]] })
    const judge = scripted({ plausible: (id, text) => id.startsWith('q') ? 0.70 : text.includes('与你的经历不符') ? 0.69 : 0.9 })
    for (const seed of seeds) {
      const { entry: year, life: next } = await advanceLife(deps(mixed, judge, noWriter), life(seed), undefined)
      expect(year).toMatchObject({ source: 'pool', lines: [injury.text] })
      expect(next.pool).toEqual([])
    }
  })

  it('两边都有合格非填充事件：各半，选中事件库也不出填充', async () => {
    const mixed = makeCatalog({ 1: { text: '甲' }, 2: { text: '乙' }, 10069: { text: '平平淡淡。' } }, { 10: [[[1, 4], [2, 1], [10069, 99]]] })
    const win: PoolEvent = { ...injury, text: '你赢了一场比赛。', positive: true }
    const available = [injury, win]
    const years = await Promise.all(sampleSeeds.map((seed) => advanceLife(deps(mixed, scripted(), noWriter), life(seed, available), undefined)))
    const pool = years.filter(({ entry: year }) => year.source === 'pool')
    const cat = years.filter(({ entry: year }) => year.source === 'catalog')
    expect(pool.length).toBeGreaterThan(96)
    expect(pool.length).toBeLessThan(144)
    expect(pool.length + cat.length).toBe(sampleSeeds.length)
    const winShare = pool.filter(({ entry: year }) => year.lines[0] === win.text).length / pool.length
    expect(winShare).toBeGreaterThan(0.35)
    expect(winShare).toBeLessThan(0.65)
    for (const { life: next, entry: year } of pool) {
      expect(available.map((item) => item.text)).toContain(year.lines[0])
      expect(next.pool).toEqual(available.filter((item) => item.text !== year.lines[0]))
    }
    const heavier = cat.filter(({ entry: year }) => year.lines[0] === '甲').length / cat.length
    expect(heavier).toBeGreaterThan(0.7)
    expect(heavier).toBeLessThan(0.9)
    for (const { life: next, entry: year } of cat) {
      expect(['甲', '乙']).toContain(year.lines[0])
      expect(next.pool).toEqual(available)
    }
  })

  it('保留固定种子在两个来源间的选择结果', async () => {
    const judge = scripted()
    const advance = (seed: string) => advanceLife(deps(catalog, judge, noWriter), life(seed), undefined)
    expect((await advance('0000000000000001')).entry).toMatchObject({ source: 'catalog', lines: ['甲'] })
    expect((await advance('0000000000000065')).entry).toMatchObject({ source: 'pool', lines: [injury.text] })
    // 来源骰分别为 0.49999、0.50005，保护 50% 的分界。
    expect((await advance('0000000000000feb')).entry).toMatchObject({ source: 'catalog', lines: ['甲'] })
    expect((await advance('000000000000009f')).entry).toMatchObject({ source: 'pool', lines: [injury.text] })
  })

  it('只有剧情池一边有合格事件：用剧情池；只有事件库一边有：用事件库，剧情池保持不变', async () => {
    const onlyPool = scripted({ plausible: (id) => (id.startsWith('q') ? 0.9 : 0.1) })
    const onlyCatalog = scripted({ plausible: (id) => (id.startsWith('p') ? 0.9 : 0.1) })
    for (const seed of seeds) {
      expect((await advanceLife(deps(catalog, onlyPool, noWriter), life(seed), undefined)).entry.source).toBe('pool')
      const kept = await advanceLife(deps(catalog, onlyCatalog, noWriter), life(seed), undefined)
      expect(kept.entry.source).toBe('catalog')
      expect(kept.life.pool).toEqual([injury])
    }
  })

  it('只问适用年龄覆盖今年的剧情池事件', async () => {
    const judge = scripted()
    await advanceLife(deps(catalog, judge, noWriter), life(seeds[0] as string, [{ ...injury, from: 11, to: 12 }, injury]), undefined)
    expect(keys(judge.calls[0]?.questions)).toEqual(['p0', 'q0'])
  })

  it('抽中剧情池事件时，由 Jev 判断它的属性影响与是否死亡（0.79 不死，0.8 死亡）', async () => {
    const pickPool = (dead: number) => advanceLife(deps(catalog, scripted({ plausible: (id) => (id.startsWith('q') ? 0.9 : 0.1), effects: { strength: '-1' }, dead }), noWriter), life(seeds[0] as string), undefined)
    const alive = (await pickPool(0.79)).life
    expect(alive.ended).toBe(false)
    expect(alive.state.props.current.strength).toBe(4)
    expect(JSON.stringify((await pickPool(0.79)).life.history.at(-1))).toContain('训练中手腕受伤了')
    expect((await pickPool(0.8)).life).toMatchObject({ ended: true, endReason: 'death' })
  })
})

describe('多年目标：每年的判断', () => {
  const catalog = makeCatalog({ 1: { text: '甲' } }, { 16: [[[1, 1]]], 22: [[[1, 1]]], 21: [[[1, 1]]], 23: [[[1, 1]]] })
  const ongoing: PushRecord = { age: 12, text: '考上清华', kind: 'goal', status: 'ongoing' }
  const withGoal = (lastAge: number, seed = seeds[0] as string, over = {}) => makeLife(catalog, { lastAge, seed, goal: { text: '考上清华', age: 12 }, pushes: [{ ...ongoing }], history: [entry(12, '你开始为高考努力。', { push: ongoing })], ...over })

  it('候选判断题和两道目标判断题在同一次请求里，抽中事件库事件时这一年只有这一次判断请求', async () => {
    const judge = scripted()
    await advanceLife(deps(catalog, judge, noWriter), withGoal(15), undefined)
    expect(judge.calls).toHaveLength(1)
    expect(keys(judge.calls[0]?.questions)).toEqual(['p0', 'due', 'gone'])
  })

  it.each([
    { due: 0.69, gone: 0.79, expected: 'continue' },
    { due: 0.7, gone: 0, expected: 'done' },
    { due: 0.5, gone: 0.8, expected: 'abandoned' },
    { due: 0.7, gone: 0.9, expected: 'done' }
  ])('见分晓 $due、过期 $gone → $expected', async ({ due, gone, expected }) => {
    const { life, entry: year } = await advanceLife(deps(catalog, scripted({ due, gone, score: level(4) }), fakeWriter('结果出来了。')), withGoal(15), undefined)
    if (expected === 'continue') {
      expect(life.goal).toEqual({ text: '考上清华', age: 12 })
      expect(life.pushes[0]).toMatchObject({ status: 'ongoing' })
      expect(year.push).toBeUndefined()
    } else {
      expect(life.goal).toBeNull()
      expect(life.pushes[0]).toMatchObject({ status: expected, endAge: 16 })
      expect(year).toMatchObject({ source: 'llm', push: { status: expected } })
    }
  })

  it('见分晓：再问一道打分题，用当年骰子定成败，结果事件按已定的成败由 LLM 写', async () => {
    const judge = scripted({ due: 0.9, score: level(4) })
    const writer = fakeWriter('她考上了清华。')
    const { life } = await advanceLife(deps(catalog, judge, writer), withGoal(15), undefined)
    expect(judge.calls.map((call) => keys(call.questions)[0])).toEqual(['p0', 'score', 'dead'])
    const record = life.pushes[0]
    expect(record).toMatchObject({ kind: 'goal', status: 'done', endAge: 16, level: 4 })
    expect(record?.p).toBeCloseTo(0.8, 10)
    expect(writer.requests[0]?.user).toContain(record?.success ? '已经确定的结果：成功' : '已经确定的结果：失败')
    expect(life.goal).toBeNull()
  })

  it('过期：写一条交代的事件，不掷骰，目标结束', async () => {
    const writer = fakeWriter('他渐渐放下了清华梦。')
    const { life } = await advanceLife(deps(catalog, scripted({ gone: 0.8 }), writer), withGoal(15), undefined)
    expect(writer.requests[0]?.user).toContain('放下了它')
    expect(life.pushes[0]).toMatchObject({ status: 'abandoned', endAge: 16 })
    expect(life.pushes[0]?.roll).toBeUndefined()
    expect(life.goal).toBeNull()
  })

  it('开始后第 10 年强制见分晓（见分晓概率再低也一样），第 9 年还不强制', async () => {
    const judge = () => scripted({ due: 0, gone: 0, score: level(4) })
    expect((await advanceLife(deps(catalog, judge(), fakeWriter()), withGoal(20), undefined)).life.pushes[0]).toMatchObject({ status: 'ongoing' })
    expect((await advanceLife(deps(catalog, judge(), fakeWriter()), withGoal(21), undefined)).life.pushes[0]).toMatchObject({ status: 'done', endAge: 22 })
  })

  it('第 10 年推了一把：这一年不做目标判断，顺延到下一个没推的年份强制见分晓', async () => {
    const judge = scripted({ due: 0, score: level(3) })
    const pushed = await advanceLife(deps(catalog, judge, fakeWriter()), withGoal(21), '去冲刺')
    expect(keys(judge.calls[0]?.questions)).not.toContain('due')
    expect(pushed.life.goal).toEqual({ text: '考上清华', age: 12 })
    const resolved = await advanceLife(deps(catalog, scripted({ due: 0, score: level(4) }), fakeWriter()), pushed.life, undefined)
    expect(resolved.life.pushes[0]).toMatchObject({ status: 'done', endAge: 23 })
  })

  it('进行中推一把（当年见分晓），目标不受影响；之后见分晓时，判断状态里包含这次推一把', async () => {
    const judge = scripted({ due: 0, score: level(3) })
    const pushed = await advanceLife(deps(catalog, judge, fakeWriter('他拼了一把。')), withGoal(16), '考前冲刺')
    expect(pushed.life.goal).toEqual({ text: '考上清华', age: 12 })
    expect(pushed.life.pushes.map((push) => [push.kind, push.status])).toEqual([['goal', 'ongoing'], ['now', 'done']])
    const resolveJudge = scripted({ due: 0.9, score: level(4) })
    await advanceLife(deps(catalog, resolveJudge, fakeWriter()), pushed.life, undefined)
    const scoreCall = resolveJudge.calls.find((call) => keys(call.questions).join() === 'score')
    expect(JSON.stringify(scoreCall?.state)).toContain('考前冲刺')
  })

  it('新的多年目标替换进行中的旧目标：旧目标作废、不出结果事件', async () => {
    const writer = fakeWriter('她转向了新的方向。')
    const { life } = await advanceLife(deps(catalog, scripted({ kind: 'goal' }), writer), withGoal(15), '改学艺术')
    expect(life.goal).toEqual({ text: '改学艺术', age: 16 })
    expect(life.pushes[0]).toMatchObject({ text: '考上清华', status: 'abandoned', endAge: 16 })
    expect(life.pushes[1]).toMatchObject({ text: '改学艺术', kind: 'goal', status: 'ongoing' })
  })

  it('多年目标的第一年不掷骰，写玩家推动的行动事件，不写结果', async () => {
    const writer = fakeWriter('他每天晚上都在刷题。')
    const { life, entry: year } = await advanceLife(deps(catalog, scripted({ kind: 'goal' }), writer), makeLife(catalog, { lastAge: 11 }), '考上清华')
    expect(life.goal).toEqual({ text: '考上清华', age: 12 })
    expect(life.pushes[0]).toEqual({ age: 12, text: '考上清华', kind: 'goal', status: 'ongoing' })
    expect(year).toMatchObject({ source: 'llm', push: { status: 'ongoing' } })
    expect(writer.requests[0]?.user).toContain('长期目标')
    expect(writer.requests[0]?.user).not.toContain('已经确定的结果')
  })

  it('目标进行中角色死亡：人生结束，目标保持进行中（总结里记为未见分晓）', async () => {
    const dying = makeCatalog({ 1: { text: '你死了。', effect: { LIF: -1 } } }, { 16: [[[1, 1]]] })
    const { life } = await advanceLife(deps(dying, scripted(), noWriter), withGoal(15), undefined)
    expect(life).toMatchObject({ ended: true, endReason: 'death' })
    expect(life.pushes[0]).toMatchObject({ status: 'ongoing' })
  })
})

describe('是否需要在后台生成剧情池', () => {
  const catalog = makeCatalog({ 1: { text: '甲' } }, { 10: [[[1, 1]]], 11: [[[1, 1]]], 12: [[[1, 1]]] })
  const pushed: PushRecord = { age: 9, text: '练电竞', kind: 'now', status: 'done', p: 0.5, level: 3, roll: 0.1, success: true }
  const pool = (from: number, to: number): PoolEvent => ({ text: `事件${from}`, positive: true, from, to })

  it('推一把的那一轮提交后要生成，并且旧事件已清空', async () => {
    const advanced = await advanceLife(deps(catalog, scripted(), fakeWriter()), makeLife(catalog, { lastAge: 9, pool: [pool(10, 12)], pushes: [pushed] }), '去创业')
    expect(advanced.generatePool).toBe(true)
    expect(advanced.life.pool).toEqual([])
  })

  it('从没推过一把：不生成', async () => {
    expect((await advanceLife(deps(catalog, scripted(), noWriter), makeLife(catalog, { lastAge: 9 }), undefined)).generatePool).toBe(false)
  })

  it('推过一把后，接下来 2 年适用的未用事件剩 1 个要续写，剩 2 个不续写', async () => {
    const run = (events: PoolEvent[]) => advanceLife(deps(catalog, scripted({ plausible: () => 0 }), fakeWriter()), makeLife(catalog, { lastAge: 9, pool: events, pushes: [pushed] }), undefined)
    expect((await run([pool(11, 11)])).generatePool).toBe(true)
    expect((await run([pool(11, 11), pool(12, 12)])).generatePool).toBe(false)
  })

  it('人生结束的那一轮不生成', async () => {
    const dying = makeCatalog({ 1: { text: '你死了。', effect: { LIF: -1 } } }, { 10: [[[1, 1]]] })
    const advanced = await advanceLife(deps(dying, scripted(), noWriter), makeLife(dying, { lastAge: 9, pushes: [pushed] }), undefined)
    expect(advanced.life.ended).toBe(true)
    expect(advanced.generatePool).toBe(false)
  })
})

describe('一轮作为整体生效', () => {
  const catalog = makeCatalog({ 1: { text: '考上了' }, 2: { text: '落榜了' } }, { 18: [[[1, 1], [2, 1]]] })
  const life = makeLife(catalog, { lastAge: 17 })

  it('判断最终失败时人生保持不变，玩家重试后骰子结果与失败前一致', async () => {
    const snapshot = structuredClone(life)
    const broken = deps(catalog, fakeJudge(() => {
      throw new CallFailedError('请求超时', 3)
    }), noWriter)
    await expect(advanceLife(broken, life, '去考清华')).rejects.toBeInstanceOf(CallFailedError)
    expect(life).toEqual(snapshot)

    const working = deps(catalog, scripted(), fakeWriter())
    const retried = await advanceLife(working, life, '去考清华')
    const again = await advanceLife(working, life, '去考清华')
    expect(retried.life.pushes[0]?.roll).toBe(again.life.pushes[0]?.roll)
    expect(life).toEqual(snapshot)
  })

  it('撰写阶段最终失败时，已经完成的判断也不留下任何记录', async () => {
    const snapshot = structuredClone(life)
    await expect(advanceLife(deps(catalog, scripted(), noExtraWriter(new CallFailedError('LLM 超时', 3))), life, '去考清华')).rejects.toBeInstanceOf(CallFailedError)
    expect(life).toEqual(snapshot)
  })

  it('没推的年份由 LLM 当场写时，撰写最终失败也不改变人生', async () => {
    const empty = makeCatalog({}, {})
    const idle = makeLife(empty, { lastAge: 9 })
    const snapshot = structuredClone(idle)
    await expect(advanceLife(deps(empty, scripted(), noExtraWriter(new CallFailedError('LLM 超时', 3))), idle, undefined)).rejects.toBeInstanceOf(CallFailedError)
    expect(idle).toEqual(snapshot)
  })
})

describe('规则检查与结局', () => {
  const catalog = makeCatalog({ 1: { text: '平安' }, 2: { text: '你死了。', effect: { LIF: -1 } } }, { 8: [[[1, 1]]], 9: [[[1, 1]]], 50: [[[2, 1]]], 100: [[[1, 1]]] })

  it('9 岁以前不能推一把，人生不变；9 岁这一年可以', () => {
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 7 }), '去考清华')).toThrow(RejectError)
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 8 }), '去考清华')).not.toThrow()
    expect(() => checkAdvance(makeLife(catalog, { lastAge: 7 }), undefined)).not.toThrow()
  })

  it('只有空白的推一把按没推处理', async () => {
    const judge = scripted()
    const { life } = await advanceLife(deps(catalog, judge, noWriter), makeLife(catalog, { lastAge: 8 }), '   ')
    expect(life.pushes).toEqual([])
    expect(keys(judge.calls[0]?.questions)).toEqual(['p0'])
  })

  it('人生结束后推进被拒绝', async () => {
    const ended = { ...makeLife(catalog, { lastAge: 50 }), ended: true }
    await expect(advanceLife(deps(catalog, fakeJudge(() => ({})), noWriter), ended, undefined)).rejects.toMatchObject({ status: 409 })
  })

  it('生命值小于 1 时死亡，人生结束', async () => {
    const { life } = await advanceLife(deps(catalog, scripted(), noWriter), makeLife(catalog, { lastAge: 49 }), undefined)
    expect(life).toMatchObject({ ended: true, endReason: 'death' })
    expect(life.history.at(-1)?.lines).toEqual(['你死了。'])
    expect(life.summary).toBeUndefined() // 总结由界面在人生结束后请求，这一轮不生成
  })

  it('100 岁这一轮结算后仍活着：追加寿终正寝作为最后一条经历，人生结束', async () => {
    const { life } = await advanceLife(deps(catalog, scripted(), noWriter), makeLife(catalog, { lastAge: 99 }), undefined)
    expect(life).toMatchObject({ ended: true, endReason: 'cap' })
    expect(life.history.at(-1)).toMatchObject({ source: 'ending', lines: ['你寿终正寝，走完了这一生。'] })
    expect(life.history).toHaveLength(2)
  })
})
