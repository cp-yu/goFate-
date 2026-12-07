import { describe, expect, it } from 'vitest'
import { advanceLife } from '../../src/gameplay/advance.ts'
import { expectedP, judgeGoalResult, judgePush, succeeds } from '../../src/gameplay/push.ts'
import { choice, entry, fakeJudge, fakeWriter, level, makeCatalog, makeLife, noWriter, score, scripted } from './helpers.ts'

const catalog = makeCatalog({ 1: { text: '信息课上，你和同学玩可以联机的游戏。' } }, { 9: [[[1, 1]]], 18: [[[1, 1]]] })
const state = (life: ReturnType<typeof makeLife>) => life.state

describe('成功率', () => {
  it('来自打分题各级概率的期望：极难 0.3、很难 0.6、成败难料 0.1 → 18.5%，展示等级“很难”', () => {
    const { p, level } = expectedP({ '1': 0.3, '2': 0.6, '3': 0.1 })
    expect(p).toBeCloseTo(0.185, 10)
    expect(level).toBe(2)
  })

  it('限定在 2%～98%：全部“顺理成章”得 98%，全部“完全超出”得 2%', () => {
    expect(expectedP({ '6': 1 }).p).toBe(0.98)
    expect(expectedP({ '0': 1 }).p).toBe(0.02)
  })

  it('骰子恰好等于 P 时失败，略小于 P 时成功', () => {
    expect(succeeds(0.3, 0.3)).toBe(false)
    expect(succeeds(0.29, 0.3)).toBe(true)
  })

  it('几级概率之和略偏离 1 时按比例折算', () => {
    expect(expectedP({ '2': 0.5, '4': 0.5 }).p).toBeCloseTo(0.5, 10)
    expect(expectedP({ '2': 0.25, '4': 0.25 }).p).toBeCloseTo(0.5, 10)
  })
})

describe('推一把那一年的判断', () => {
  it('一次请求只问成功把握与“当年还是多年”，不问难度、属性、性格或候选事件', async () => {
    const judge = scripted({ score: score([0, 0.3, 0.6, 0.1, 0, 0, 0]), kind: 'now' })
    const life = makeLife(catalog, { lastAge: 17 })
    const judged = await judgePush({ catalog, judge }, life, state(life), '去考清华')
    expect(Object.keys(judge.calls[0]?.questions ?? {})).toEqual(['score', 'kind'])
    expect(judge.calls).toHaveLength(1)
    expect(judged.kind).toBe('now')
    expect(judged.p).toBeCloseTo(0.185, 10)
  })

  it('分类题原样发送真实服务已验证的 v5 规则，包括起步与多年终点的区别', async () => {
    const judge = scripted()
    const life = makeLife(catalog, { lastAge: 65 })
    await judgePush({ catalog, judge }, life, state(life), '正式退休，全球旅行。')
    expect(judge.calls[0]?.questions.kind).toEqual({
      type: 'choice',
      instructions: '玩家希望这个人：「正式退休，全球旅行。」。看玩家的原话，并结合他现在的年龄和处境：如果原话说出了一个明确的终点，而且以他现在的情况还要再经过多年才能知道有没有达到（比如还要读很多年书才考的学校、要多年训练才能当上的职业、要多年积攒的钱数、要多年拼搏才拿得到的奖），就是多年目标；如果今年就能做成、今年就能知道结果，或者只是要去做、去尝试、去开始、往某个方向发展、换一种生活，就是当年见分晓——今年就能迈出第一步，这一步能不能迈出就是今年的结果。',
      options: {
        now: '当年见分晓：今年就能有结果，或者今年就能迈出第一步、之后持续下去',
        goal: '多年目标：有一个明确的终点，以他现在的情况要经过多年才能知道最终有没有达到'
      }
    })
  })

  it('判为多年目标；选项缺失或异常时按当年见分晓处理', async () => {
    const life = makeLife(catalog, { lastAge: 11 })
    expect((await judgePush({ catalog, judge: scripted({ kind: 'goal' }) }, life, state(life), '考上清华')).kind).toBe('goal')
    const odd = fakeJudge(() => ({ score: level(3), kind: choice('maybe') }))
    expect((await judgePush({ catalog, judge: odd }, life, state(life), '考上清华')).kind).toBe('now')
  })

  it.each([
    { age: 66, text: '正式退休，全球旅行。', past: '你正准备把工作交接给下一任。', kind: 'now', success: true },
    { age: 13, text: '尝试展现自己的运动天赋，往体育事业发展。', past: '你刚开始练短跑。', kind: 'now', success: false },
    { age: 17, text: '考上清华', past: '你即将读高三，今年能知道录取结果。', kind: 'now', success: true },
    { age: 9, text: '考上清华', past: '你还在读小学。', kind: 'goal', success: undefined }
  ] as const)('$age 岁推「$text」时，按当年处境裁定 $kind', async ({ age, text, past, kind, success }) => {
    const judge = scripted({ score: level(success === false ? 0 : 6), kind })
    const writer = fakeWriter()
    const start = makeLife(catalog, { lastAge: age - 1, props: { intelligence: 8 }, history: [entry(age - 1, past)] })
    const { life, entry: year } = await advanceLife({ catalog, judge, writer }, start, text)
    const request = judge.calls[0]
    expect(request?.state).toMatchObject({ 人物: { 年龄: age, 属性: { 智力: 8 } }, 全部经历: [expect.stringContaining(past)] })
    const { kind: category, score } = request?.questions ?? {}
    expect(category?.instructions).toContain(text)
    expect(category?.instructions).toMatch(/明确的终点.*再经过多年/)
    expect(category?.instructions).toContain('现在的年龄和处境')
    expect(score?.instructions).toContain(text)
    expect(score?.instructions).toMatch(/明确结果.*能否达到该结果.*生活方向.*能否迈出第一步/)
    expect(writer.requests[0]?.user).toContain(text)
    if (kind === 'goal') {
      expect(year.push).toEqual({ age, text, kind: 'goal', status: 'ongoing' })
      expect(life.goal).toEqual({ text, age })
      expect(writer.requests[0]?.user).not.toContain('已经确定的结果')
    } else {
      expect(year.push).toMatchObject({ kind: 'now', status: 'done', success })
      expect(life.goal).toBeNull()
      expect(writer.requests[0]?.user).toMatch(/明确结果.*能否达到该结果.*生活方向.*能否迈出第一步/)
      expect(writer.requests[0]?.user).toContain(`已经确定的结果：${success ? '成功' : '失败'}`)
    }
  })

  it('见分晓那年的打分题带着目标和期间的经历，并且只问这一道题', async () => {
    const judge = scripted({ score: level(4) })
    const goal = { text: '考上清华', age: 12 }
    const life = makeLife(catalog, { lastAge: 17, goal, history: [entry(17, '你开始高三冲刺。')] })
    const judged = await judgeGoalResult({ catalog, judge }, life, state(life), goal)
    expect(Object.keys(judge.calls[0]?.questions ?? {})).toEqual(['score'])
    expect(JSON.stringify(judge.calls[0]?.state)).toContain('考上清华（12岁起）')
    expect(JSON.stringify(judge.calls[0]?.state)).toContain('高三冲刺')
    expect(judged.p).toBeCloseTo(0.8, 10)
  })
})

describe('推一把当年的事件一律由 LLM 写', () => {
  it('9 岁推“准备电竞事业”：事件库里有相近事件也不采用，由叙事撰写写出', async () => {
    const writer = fakeWriter('他开始认真准备电竞。')
    const { entry: year, life } = await advanceLife({ catalog, judge: scripted(), writer }, makeLife(catalog, { lastAge: 8 }), '准备电竞事业')
    expect(year).toMatchObject({ source: 'llm', lines: ['他开始认真准备电竞。'] })
    expect(writer.requests).toHaveLength(1)
    expect(life.state.events).toEqual([])
  })

  it('同一年的骰子由种子决定：重试得到同样的 R 和成败', async () => {
    const life = makeLife(catalog, { lastAge: 17 })
    const run = () => advanceLife({ catalog, judge: scripted({ score: level(3) }), writer: fakeWriter() }, life, '去考清华')
    const [a, b] = [await run(), await run()]
    expect(a.life.pushes[0]?.roll).toBe(b.life.pushes[0]?.roll)
    expect(a.life.pushes[0]?.success).toBe(b.life.pushes[0]?.success)
  })

  it('记录等级、成功率、骰子与成败，不再记录难度和属性、性格修正', async () => {
    const { life } = await advanceLife({ catalog, judge: scripted({ score: score([0, 0.3, 0.6, 0.1, 0, 0, 0]) }), writer: fakeWriter() }, makeLife(catalog, { lastAge: 17 }), '去考清华')
    const push = life.pushes[0]
    expect(push).toMatchObject({ age: 18, text: '去考清华', kind: 'now', status: 'done', level: 2 })
    expect(push?.p).toBeCloseTo(0.185, 10)
    expect(Object.keys(push ?? {}).sort()).toEqual(['age', 'kind', 'level', 'p', 'roll', 'status', 'success', 'text'])
  })
})

describe('不调用 LLM 的路径', () => {
  it('没有推一把时不会进入推一把裁定', async () => {
    const { life } = await advanceLife({ catalog, judge: scripted(), writer: noWriter }, makeLife(catalog, { lastAge: 8 }), undefined)
    expect(life.pushes).toEqual([])
  })
})
