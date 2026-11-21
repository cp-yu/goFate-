import { describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { gradeOf, parseSummary, pushLine, scoreOf, summaryOf, writeSummary } from '../../src/gameplay/summary.ts'
import { lifeView } from '../../src/gameplay/view.ts'
import type { PushRecord } from '../../src/shared/types.ts'
import { fakeWriter, makeCatalog, makeLife, noExtraWriter, noWriter } from './helpers.ts'

const catalog = makeCatalog({}, {})
const ended = () => {
  const life = makeLife(catalog, { lastAge: 81 })
  life.state.props.highest = { charm: 8, intelligence: 9, strength: 7, money: 6, spirit: 10, age: 81 }
  return { ...life, ended: true, endReason: 'death' as const }
}
const push = (over: Partial<PushRecord> = {}): PushRecord => ({
  age: 18, text: '去考清华', difficulty: 'hard', base: 20, attr: { key: 'intelligence', value: 8, delta: 12 }, trait: { key: 'discipline', value: 3, direction: 1, delta: 6 }, p: 0.38, roll: 0.9, success: false, source: 'catalog', ...over
})

describe('人生总结', () => {
  it('五项最高值为 8、9、7、6、10，最高年龄 81：分数 120，评级 7 级', () => {
    const life = ended()
    expect(scoreOf(life.state)).toBe(120)
    expect(summaryOf(life)).toMatchObject({ score: 120, grade: 7 })
  })

  it('评级按分数线 0/41/50/60/80/100/110/120 取达到的最高一级', () => {
    expect([0, 40, 41, 49, 50, 79, 80, 119, 120, 500].map(gradeOf)).toEqual([0, 0, 1, 1, 2, 3, 4, 6, 7, 7])
  })

  it('推一把记录格式：18 岁 去考清华（38%）✗', () => {
    expect(pushLine(push())).toBe('18 岁 去考清华（38%）✗')
    expect(pushLine(push({ success: true }))).toBe('18 岁 去考清华（38%）✓')
  })

  it('称号与总结生成后写入存档，再次请求不重新调用 LLM', async () => {
    const writer = fakeWriter('屡败屡战的复读之王\n\n他一生都在复读。')
    const first = await writeSummary({ catalog, writer }, { ...ended(), pushes: [push()] })
    expect(first.summary).toEqual({ title: '屡败屡战的复读之王', text: '他一生都在复读。' })
    expect(writer.requests[0]?.user).toContain('18 岁 去考清华（38%）✗')
    const second = await writeSummary({ catalog, writer: noWriter }, first)
    expect(second.summary).toEqual(first.summary)
    expect(lifeView(catalog, second).summary).toMatchObject({ score: 120, grade: 7, title: '屡败屡战的复读之王' })
  })

  it('生成失败时记录不变（没有称号和总结），分数与评级仍可显示；人生未结束时拒绝', async () => {
    const life = ended()
    await expect(writeSummary({ catalog, writer: noExtraWriter(new CallFailedError('超时', 3)) }, life)).rejects.toBeInstanceOf(CallFailedError)
    expect(life.summary).toBeUndefined()
    expect(lifeView(catalog, life).summary).toEqual({ score: 120, grade: 7 })
    await expect(writeSummary({ catalog, writer: noWriter }, { ...life, ended: false })).rejects.toMatchObject({ status: 409 })
  })

  it('解析带前缀的输出；只有一段文字时也能成文', () => {
    expect(parseSummary('称号：无名之人\n总结：平淡的一生。')).toEqual({ title: '无名之人', text: '平淡的一生。' })
    expect(parseSummary('只有一段')).toEqual({ title: '无名之人', text: '只有一段' })
  })
})
