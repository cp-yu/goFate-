// 叙事撰写：没有合适的事件时，由 LLM 按已定的成败写一个新事件；写完后由 Jev 判定属性变化档位与是否致死。
import { ATTRS, ATTR_LABEL, type Attr } from '../shared/types.ts'
import type { JudgePort, Question } from '../foundation/judge.ts'
import type { SafeWriter } from '../foundation/writer.ts'
import type { Catalog } from './catalog.ts'
import { characterState } from './context.ts'
import type { LifeRecord, LifeState } from './model.ts'

export const DEATH_THRESHOLD = 0.8

const STEPS = { '-2': '大幅下降', '-1': '小幅下降', '0': '基本没变', '+1': '小幅上升', '+2': '大幅上升' }

export interface Handlers {
  onText?: (delta: string) => void
  onReset?: () => void
}

export interface Written {
  text: string
  changes: Partial<Record<Attr, number>>
  dead: boolean
}

const SYSTEM = '你是一款中文人生模拟游戏的旁白。根据给定的人物、经历和已经确定的结果，用 1～3 句话写出这一年发生的事。必须体现已经确定的结果（成功或失败），不得更改这个结果；不要提到概率、骰子、玩家或游戏；不要加标题、引号或解释，只输出这段文字。'

export async function writeEvent(
  deps: { catalog: Catalog; judge: JudgePort; writer: SafeWriter },
  life: LifeRecord,
  state: LifeState,
  request: { text: string; success: boolean },
  handlers: Handlers
): Promise<Written> {
  const { catalog, judge, writer } = deps
  const context = characterState(catalog, life, state)
  const outcome = request.success ? '成功' : '失败'
  const text = (
    await writer.write(
      { system: SYSTEM, user: `${JSON.stringify(context)}\n\n这一年（${state.props.current.age}岁），他想要：${request.text}\n已经确定的结果：${outcome}` },
      { onChunk: (delta) => handlers.onText?.(delta), onReset: () => handlers.onReset?.() }
    )
  ).trim()

  const questions: Record<string, Question> = {
    dead: { type: 'noul', instructions: '状态里的“新事件”是否导致这个人死亡？' }
  }
  for (const key of ATTRS) questions[key] = { type: 'choice', instructions: `状态里的“新事件”发生之后，这个人的${ATTR_LABEL[key]}变化如何？`, options: STEPS }
  const answers = await judge.ask({ ...context, 新事件: text }, questions)

  const changes: Partial<Record<Attr, number>> = {}
  for (const key of ATTRS) {
    const answer = answers[key]
    const delta = answer?.type === 'choice' ? Number(answer.choice) : 0
    if (delta) changes[key] = delta
  }
  const death = answers.dead
  return { text, changes, dead: death?.type === 'noul' && death.p >= DEATH_THRESHOLD }
}
