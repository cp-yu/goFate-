import { describe, expect, it } from 'vitest'
import { judgmentQuestions, parseJudgmentAnswers, parseProfileAnswers, profileQuestions } from '../src/ai/questions.ts'
import type { RecalledCandidate } from '../src/game/events.ts'
import type { EventDescriptor } from '../src/shared/types.ts'
import { choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
import { withStatic } from './support/round-fixtures.ts'
import { testLabels } from './support/samples.ts'

function recalled(eventId: string, text: string, labelFallback = false): RecalledCandidate {
  const event: EventDescriptor = withStatic({ eventId, text, conflictKeys: [], source: 'remake', conditions: `${text}的条件` })
  return { event, labelFallback, distance: 0 }
}

const input = { text: '辞职去开一家书店，但不能向家里借钱', timespanId: 'y1' }

describe('首轮画像问题', () => {
  const base = { timespanYears: 1, buffs: ['lucky'], desire: 40, desireMax: 100, labels: testLabels, readyWorlds: [] }

  it('自主轮只构造处境六轴与处境标签，不含 P 或结果画像', () => {
    const ids = profileQuestions({ ...base, input: null }).map((question) => question.id)
    expect(ids).toEqual([
      'context.stage', 'context.capability', 'context.resources', 'context.relations', 'context.pressure', 'context.change',
      'context.label.layoff', 'context.label.social'
    ])
  })

  it('玩家轮同时构造 P、成功与失败结果画像，标签只能从既有库选择', () => {
    const questions = profileQuestions({ ...base, input })
    const ids = questions.map((question) => question.id)
    expect(ids).toContain('success')
    for (const side of ['success', 'failure']) {
      expect(ids.filter((id) => id.startsWith(`outcome.${side}.`))).toHaveLength(8)
    }
    const label = questions.find((question) => question.id === 'outcome.failure.label.layoff')!
    expect(label.type).toBe('noul')
    expect((label.instructions as { label: string }).label).toBe('生活 / 职业 / 裁员')
    expect(JSON.stringify(questions.find((question) => question.id === 'success')!.instructions)).toContain(input.text)
    expect(JSON.stringify(questions)).not.toMatch(/constraints/)
    // TypeSafe Score 至多 10 档
    for (const question of questions.filter((item) => item.type === 'score')) {
      expect((question.criteria as string[]).length).toBeLessThanOrEqual(10)
    }
  })

  it('答案解析为画像与 P；标签越出封闭库时拒绝', () => {
    const questions = profileQuestions({ ...base, input })
    const answers: Record<string, ReturnType<typeof noulAnswer>> = {}
    for (const question of questions) {
      if (question.type === 'score') answers[question.id] = scoreAnswer(question.id.endsWith('stage') ? 9 : 0, 10)
      else if (question.id.includes('.label.')) answers[question.id] = noulAnswer(question.id.endsWith('.layoff') ? 1 : 0)
      else if (question.id === 'success') answers[question.id] = noulAnswer(0.35)
    }
    const result = parseProfileAnswers(answers, { ...base, input })
    expect(result.p).toBe(0.35)
    // 10 档均匀映射到 0–10 轴：最高档为 10，最低档为 0
    expect(result.context).toMatchObject({ stage: 10, pressure: 0 })
    expect(result.success).toMatchObject({ labels: ['layoff'], outcome: { stage: 10 } })
    expect(result.failure).toMatchObject({ labels: ['layoff'] })
    const multi = parseProfileAnswers({ ...answers, 'context.label.social': noulAnswer(0.5) }, { ...base, input })
    expect(multi.labels).toEqual(['layoff', 'social'])
    const empty = parseProfileAnswers({ ...answers, 'context.label.layoff': noulAnswer(0) }, { ...base, input })
    expect(empty.labels).toEqual([])
    for (const invalid of [undefined, noulAnswer(Number.NaN), noulAnswer(1.1), choiceAnswer('layoff', { layoff: 1 })]) {
      expect(() => parseProfileAnswers({ ...answers, 'context.label.layoff': invalid as never }, { ...base, input })).toThrow(/画像标签判断/)
    }
  })

  it('ready 世界只以当前与候选世界摘要比较', () => {
    const questions = profileQuestions({
      ...base,
      input: null,
      readyWorlds: [{ worldVersionId: 'w-b', text: '完整的新世界全文', summary: '新世界摘要' }]
    })
    const world = questions.find((question) => question.id === 'world')!
    expect(world.criteria).toEqual({ stay: '保持当前世界', 'w-b': '新世界摘要' })
  })
})

describe('自主轮 Choice 有明确无事件选项', () => {
  it('18 个召回候选加 no_event，不补齐虚构事件，也不发起贡献、资格或权重问题', () => {
    const candidates = Array.from({ length: 18 }, (_, index) => recalled(`evt-${index}`, `事件 ${index}`, index > 15))
    const questions = judgmentQuestions(null, { autonomous: candidates })
    const pick = questions.find((question) => question.id === 'pick.autonomous')!
    const criteria = pick.criteria as Record<string, string>
    expect(Object.keys(criteria)).toHaveLength(19)
    expect(criteria.no_event).toBeTruthy()
    expect(criteria['evt-3']).toContain('事件 3的条件')
    expect(criteria['evt-17']).toMatch(/labelFallback|标签补位/)
    expect(questions.map((question) => question.id).sort()).toEqual(['needsDerivedEvents', 'needsWorldGeneration', 'pick.autonomous'])
  })

  it('衍生事件路由携带候选数量、原文样例与保守默认；无候选时明确告知', () => {
    const candidates = Array.from({ length: 18 }, (_, index) => recalled(`evt-${index}`, `事件 ${index}`))
    const routing = String(judgmentQuestions(null, { autonomous: candidates }).find((question) => question.id === 'needsDerivedEvents')!.instructions)
    expect(routing).toContain('18 个候选事件')
    expect(routing).toContain('事件 3')
    expect(routing).toContain('不应生成')
    const empty = String(judgmentQuestions(null, { autonomous: [] }).find((question) => question.id === 'needsDerivedEvents')!.instructions)
    expect(empty).toContain('没有任何候选事件')
  })

  it('no_event 是合法结果；候选外事件 id 被拒绝', () => {
    const sides = { autonomous: [recalled('evt-a', 'A')] }
    const answers = { needsDerivedEvents: noulAnswer(0), needsWorldGeneration: noulAnswer(0.7) }
    expect(parseJudgmentAnswers({ ...answers, 'pick.autonomous': choiceAnswer('no_event', { no_event: 1 }) }, sides)).toEqual({
      autonomousEventId: null,
      successEventId: null,
      failureEventId: null,
      needsDerivedEvents: false,
      needsWorldGeneration: true
    })
    expect(() => parseJudgmentAnswers({ ...answers, 'pick.autonomous': choiceAnswer('evt-x', { 'evt-x': 1 }) }, sides)).toThrow(/evt-x/)
  })
})

describe('玩家两侧各有独立 no_match', () => {
  it('成功、失败分别构造 Choice，只显示对应侧候选', () => {
    const questions = judgmentQuestions(input, {
      success: [recalled('evt-win', '书店开业')],
      failure: [recalled('evt-lose', '资金链断裂', true), recalled('evt-back', '回到原公司')]
    })
    const keys = (id: string) => Object.keys(questions.find((question) => question.id === id)!.criteria as Record<string, string>).sort()
    expect(keys('match.success')).toEqual(['evt-win', 'no_match'])
    expect(keys('match.failure')).toEqual(['evt-back', 'evt-lose', 'no_match'])
    expect(questions.some((question) => question.id === 'pick.autonomous')).toBe(false)
    const parsed = parseJudgmentAnswers(
      {
        'match.success': choiceAnswer('no_match', { no_match: 1 }),
        'match.failure': choiceAnswer('evt-lose', { 'evt-lose': 1 }),
        needsDerivedEvents: noulAnswer(0),
        needsWorldGeneration: noulAnswer(0)
      },
      { success: [recalled('evt-win', '书店开业')], failure: [recalled('evt-lose', '资金链断裂')] }
    )
    expect(parsed).toMatchObject({ successEventId: null, failureEventId: 'evt-lose' })
  })

  it('一侧答案引用另一侧候选时拒绝，不跨侧复用', () => {
    expect(() =>
      parseJudgmentAnswers(
        {
          'match.success': choiceAnswer('evt-lose', { 'evt-lose': 1 }),
          'match.failure': choiceAnswer('no_match', { no_match: 1 }),
          needsDerivedEvents: noulAnswer(0),
          needsWorldGeneration: noulAnswer(0)
        },
        { success: [recalled('evt-win', '书店开业')], failure: [recalled('evt-lose', '资金链断裂')] }
      )
    ).toThrow(/evt-lose/)
  })

  it('缺少生成路由答案时明确失败而不是伪造', () => {
    expect(() =>
      parseJudgmentAnswers({ 'pick.autonomous': choiceAnswer('no_event', { no_event: 1 }) }, { autonomous: [] })
    ).toThrow(/needsDerivedEvents/)
  })
})
