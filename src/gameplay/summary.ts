// 人生总结：remake 式打分评级，推一把记录，以及 LLM 写的称号与总结。
import { ATTRS, ATTR_LABEL, type LifeView, type SummaryView } from '../shared/types.ts'
import type { SafeWriter } from '../foundation/writer.ts'
import type { Catalog } from './catalog.ts'
import { RejectError } from './errors.ts'
import type { LifeRecord, LifeState } from './model.ts'
import { entryLine, talentNames } from './context.ts'
import type { Handlers } from './story.ts'

export const GRADE_LINES = [0, 41, 50, 60, 80, 100, 110, 120]

/** ⌊(五项属性在一生中的最高值之和) × 2 + 最高年龄 ÷ 2⌋ */
export function scoreOf(state: LifeState): number {
  const { highest } = state.props
  return Math.floor(ATTRS.reduce((sum, key) => sum + highest[key], 0) * 2 + highest.age / 2)
}

/** 分数达到的最高一级（0～7）。 */
export function gradeOf(score: number): number {
  let grade = 0
  GRADE_LINES.forEach((line, index) => {
    if (score >= line) grade = index
  })
  return grade
}

export function summaryOf(life: LifeRecord): SummaryView {
  const score = scoreOf(life.state)
  return { score, grade: gradeOf(score), ...life.summary }
}

/** 推一把记录：“18 岁 去考清华（38%）✗” */
export function pushLine(push: LifeView['pushes'][number]): string {
  return `${push.age} 岁 ${push.text}（${Math.round(push.p * 100)}%）${push.success ? '✓' : '✗'}`
}

const SYSTEM = '你是一款中文人生模拟游戏的旁白，现在为一个刚刚结束的人生写结语。第一行只写一个人生称号（不超过 12 个字，不加书名号和标点）；空一行后写 100～200 字的人生总结，重点提到玩家推过的几次及其结果（没有推过就概括这一生）。只输出这两部分，不要其他说明。'

export function parseSummary(raw: string): { title: string; text: string } {
  const lines = raw.trim().split('\n')
  const title = (lines.shift() ?? '').replace(/^\s*称号[:：]\s*/, '').trim()
  const text = lines.join('\n').replace(/^\s*总结[:：]\s*/, '').trim()
  return text ? { title, text } : { title: '无名之人', text: title }
}

/** 生成称号与总结并写入记录；已经生成过的直接返回，不重新调用 LLM。 */
export async function writeSummary(deps: { catalog: Catalog; writer: SafeWriter }, life: LifeRecord, handlers: Handlers = {}): Promise<LifeRecord> {
  if (!life.ended) throw new RejectError('人生还没有结束', 409)
  if (life.summary) return life
  const { catalog, writer } = deps
  const { highest } = life.state.props
  const facts = {
    结局: life.endReason === 'death' ? '死亡' : '寿终正寝',
    享年: highest.age,
    一生中的最高属性: Object.fromEntries(ATTRS.map((key) => [ATTR_LABEL[key], highest[key]])),
    天赋: talentNames(catalog, life.state.talents),
    玩家推过的几次: life.pushes.map(pushLine),
    经历: life.history.map(entryLine)
  }
  const raw = await writer.write({ system: SYSTEM, user: JSON.stringify(facts) }, { onChunk: (delta) => handlers.onText?.(delta), onReset: () => handlers.onReset?.() })
  return { ...structuredClone(life), summary: parseSummary(raw) }
}
