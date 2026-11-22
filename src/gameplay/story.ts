// 叙事撰写：LLM 写事件文字（当年事件与剧情池的一批事件）；当年事件写完后由 Jev 判定属性变化档位与是否致死。
import { AGE_CAP, ATTRS, ATTR_LABEL, type Attr } from '../shared/types.ts'
import type { JudgePort, Question } from '../foundation/judge.ts'
import type { SafeWriter } from '../foundation/writer.ts'
import type { Catalog } from './catalog.ts'
import { characterState } from './context.ts'
import type { LifeRecord, LifeState, PoolEvent } from './model.ts'
import { NOW_OUTCOME } from './push.ts'

export const DEATH_THRESHOLD = 0.8
export const POOL_SIZE = 6
export const POOL_YEARS = 3

const STEPS = { '-2': '大幅下降', '-1': '小幅下降', '0': '基本没变', '+1': '小幅上升', '+2': '大幅上升' }

export interface Handlers {
  onText?: (delta: string) => void
  onReset?: () => void
}

export interface Effects {
  changes: Partial<Record<Attr, number>>
  dead: boolean
}

export interface Written extends Effects {
  text: string
}

const SYSTEM =
  '你是一款中文人生模拟游戏的旁白。根据给定的人物、经历和这一年的情形，用 1～3 句话写出这一年发生的事。用第二人称“你”称呼主角，即使已有经历使用第三人称。情形里给出了已经确定的结果（成功或失败）时，必须体现它，不得更改；没有给出结果的长期目标，不要写出它的成败；不要提到概率、骰子、玩家或游戏；文字里不要写出具体的年龄数字；不要加标题、引号或解释，只输出这段文字。'

/** 这一年的情形：交给叙事撰写的一句话描述。 */
export const situation = {
  push: (age: number, text: string, success: boolean) => `这一年（${age}岁），主角想要：${text}\n${NOW_OUTCOME}\n按以上口径写今年发生的事。\n已经确定的结果：${success ? '成功' : '失败'}`,
  goalStart: (age: number, text: string) => `这一年（${age}岁），主角开始为一个长期目标行动：${text}\n写主角这一年做了什么；这个目标的成败还没有结果，不要写出结果。`,
  goalResult: (age: number, goal: { text: string; age: number }, success: boolean) =>
    `主角从 ${goal.age} 岁起一直在为一个长期目标努力：${goal.text}\n这一年（${age}岁）这个目标有了结果。\n已经确定的结果：${success ? '成功' : '失败'}`,
  goalGone: (age: number, goal: { text: string; age: number }) =>
    `主角从 ${goal.age} 岁起一直在为一个长期目标努力：${goal.text}\n这一年（${age}岁）这个目标不了了之，主角放下了它。写一句交代。`,
  idle: (age: number, goal: LifeRecord['goal']) =>
    `这一年（${age}岁）没有安排好的事。请根据主角的处境和此前的经历写一件合理的事（好事坏事都可以）。${goal ? `主角正在为一个长期目标努力：${goal.text}，不要写出它的成败。` : ''}`
}

type StoryDeps = { catalog: Catalog; judge: JudgePort; writer: SafeWriter }

/** 写当年事件的文字（流式），再判定属性变化与是否致死。 */
export async function writeEvent(deps: StoryDeps, life: LifeRecord, state: LifeState, scene: string, handlers: Handlers): Promise<Written> {
  const context = characterState(deps.catalog, life, state)
  const text = (
    await deps.writer.write({ system: SYSTEM, user: `${JSON.stringify(context)}\n\n${scene}` }, { onChunk: (delta) => handlers.onText?.(delta), onReset: () => handlers.onReset?.() })
  ).trim()
  return { text, ...(await judgeEffects(deps, life, state, text)) }
}

/** 一个事件对五项属性的影响档位（-2～+2，取概率最高的一档）与是否致死（概率 ≥ 0.8）。 */
export async function judgeEffects(deps: { catalog: Catalog; judge: JudgePort }, life: LifeRecord, state: LifeState, text: string): Promise<Effects> {
  const questions: Record<string, Question> = {
    dead: { type: 'noul', instructions: '状态里的“新事件”是否导致这个人死亡？' }
  }
  for (const key of ATTRS) questions[key] = { type: 'choice', instructions: `状态里的“新事件”发生之后，这个人的${ATTR_LABEL[key]}变化如何？`, options: STEPS }
  const answers = await deps.judge.ask({ ...characterState(deps.catalog, life, state), 新事件: text }, questions)
  const changes: Partial<Record<Attr, number>> = {}
  for (const key of ATTRS) {
    const answer = answers[key]
    const delta = answer?.type === 'choice' ? Number(answer.choice) : 0
    if (delta) changes[key] = delta
  }
  const death = answers.dead
  return { changes, dead: death?.type === 'noul' && death.p >= DEATH_THRESHOLD }
}

/** 剧情池一批事件的返回内容不符合要求。 */
export class PoolFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PoolFormatError'
  }
}

/** 解析并检查一批事件：数量、正反各一半、适用年龄在 from～to 之内。 */
export function parsePool(raw: string, from: number, to: number): PoolEvent[] {
  const start = raw.indexOf('[')
  const end = raw.lastIndexOf(']')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw.slice(start, end + 1))
  } catch {
    throw new PoolFormatError('剧情池返回的内容不是有效的 JSON 数组')
  }
  if (!Array.isArray(parsed) || parsed.length !== POOL_SIZE) throw new PoolFormatError(`剧情池需要 ${POOL_SIZE} 个事件`)
  const events = parsed.map((item): PoolEvent => {
    const { text, positive, from: first, to: last } = (item ?? {}) as Record<string, unknown>
    if (typeof text !== 'string' || !text.trim() || typeof positive !== 'boolean') throw new PoolFormatError('剧情池事件缺少文字或正反标记')
    if (!Number.isInteger(first) || !Number.isInteger(last) || (first as number) < from || (last as number) > to || (first as number) > (last as number)) {
      throw new PoolFormatError(`剧情池事件的适用年龄必须在 ${from}～${to} 岁之内`)
    }
    return { text: text.trim(), positive, from: first as number, to: last as number }
  })
  if (events.filter((event) => event.positive).length !== POOL_SIZE / 2) throw new PoolFormatError('剧情池需要正面、负面事件各一半')
  return events
}

/** 请求写一批剧情池事件：覆盖接下来 3 年，与当年事件分开请求，不流式显示。 */
export async function writePoolEvents(deps: { catalog: Catalog; writer: SafeWriter }, life: LifeRecord, signal?: AbortSignal): Promise<PoolEvent[]> {
  const age = life.state.props.current.age
  const from = age + 1
  const to = Math.min(age + POOL_YEARS, AGE_CAP)
  const system = `你是一款中文人生模拟游戏的编剧。根据给定的人物、经历和进行中的长期目标，预先写出主角接下来几年可能发生的 ${POOL_SIZE} 件事：${POOL_SIZE / 2} 件好事、${POOL_SIZE / 2} 件坏事，都要符合主角的处境和人生走向；每条文字用第二人称“你”称呼主角，即使已有经历使用第三人称；不要写出长期目标的成败；不要提到概率、骰子、玩家或游戏；文字里不要写出具体的年龄数字（适用年龄只写在 from 和 to 里）。只输出一个 JSON 数组，每项形如 {"text":"一两句话","positive":true,"from":${from},"to":${to}}，from 和 to 是这件事最早和最晚可能发生的年龄，必须在 ${from}～${to} 之间。不要加说明。`
  const context = characterState(deps.catalog, life, life.state)
  const raw = await deps.writer.write({ system, user: JSON.stringify(context) }, { onChunk: () => {}, onReset: () => {}, signal })
  return parsePool(raw, from, to)
}
