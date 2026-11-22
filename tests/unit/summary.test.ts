import { describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { gradeOf, parseSummary, scoreOf, summaryOf, writeSummary } from '../../src/gameplay/summary.ts'
import { lifeView } from '../../src/gameplay/view.ts'
import { levelText, pushLine } from '../../src/shared/format.ts'
import type { PushRecord } from '../../src/shared/types.ts'
import { fakeWriter, makeCatalog, makeLife, noExtraWriter, noWriter } from './helpers.ts'

const catalog = makeCatalog({}, {})
const ended = () => {
  const life = makeLife(catalog, { lastAge: 81 })
  life.state.props.highest = { charm: 8, intelligence: 9, strength: 7, money: 6, spirit: 10, age: 81 }
  return { ...life, ended: true, endReason: 'death' as const }
}
const push = (over: Partial<PushRecord> = {}): PushRecord => ({ age: 18, text: '去考清华', kind: 'now', status: 'done', p: 0.38, level: 2, roll: 0.9, success: false, ...over })

describe('人生总结', () => {
  it('五项最高值为 8、9、7、6、10，最高年龄 81：分数 120，评级 7 级', () => {
    const life = ended()
    expect(scoreOf(life.state)).toBe(120)
    expect(summaryOf(life)).toMatchObject({ score: 120, grade: 7 })
  })

  it('评级按分数线 0/41/50/60/80/100/110/120 取达到的最高一级', () => {
    expect([0, 40, 41, 49, 50, 79, 80, 119, 120, 500].map(gradeOf)).toEqual([0, 0, 1, 1, 2, 3, 4, 6, 7, 7])
  })

  it('推一把记录格式：当年见分晓“18 岁 去考清华（38%）✗”', () => {
    expect(pushLine(push())).toBe('18 岁 去考清华（38%）✗')
    expect(pushLine(push({ success: true }))).toBe('18 岁 去考清华（38%）✓')
  })

  it('多年目标记录：见分晓、过期、人生结束时仍在进行', () => {
    const goal = (over: Partial<PushRecord>) => push({ age: 12, text: '考清华', kind: 'goal', ...over })
    expect(pushLine(goal({ endAge: 18, p: 0.3, success: true }))).toBe('12～18 岁 考清华（30%）✓')
    expect(pushLine(goal({ endAge: 18, p: 0.3, success: false }))).toBe('12～18 岁 考清华（30%）✗')
    expect(pushLine(goal({ status: 'abandoned', endAge: 15, p: undefined, success: undefined }))).toBe('12～15 岁 考清华（放弃）')
    expect(pushLine(goal({ status: 'ongoing', p: undefined, success: undefined }))).toBe('12 岁起 考清华（未见分晓）')
  })

  it('展示成功把握：等级、描述和成功率；人称由出生那条经历决定', () => {
    expect(levelText(push({ p: 0.3, level: 2 }), '她')).toBe('很难：像她这样的人大多会失败，只有少数能做到（成功率 30%）')
    const girl = { ...makeLife(catalog, { lastAge: 1, history: [{ age: 0, lines: ['你出生了，是个女孩。'], source: 'catalog', talents: [] }] }), ended: false }
    expect(lifeView(catalog, girl).pronoun).toBe('她')
    expect(lifeView(catalog, makeLife(catalog, { lastAge: 1, history: [{ age: 0, lines: ['你出生了，是个男孩。'], source: 'catalog', talents: [] }] })).pronoun).toBe('他')
  })

  it('人生结束时仍在进行的目标，总结的事实里记为未见分晓', async () => {
    const writer = fakeWriter('称号\n\n总结。')
    await writeSummary({ catalog, writer }, { ...ended(), pushes: [push({ age: 12, text: '考清华', kind: 'goal', status: 'ongoing', p: undefined, success: undefined })] })
    expect(writer.requests[0]?.user).toContain('12 岁起 考清华（未见分晓）')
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
