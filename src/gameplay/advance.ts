// 人生推进：把一局人生向前推进一年。一轮在内存中完成全部步骤，成功后才返回新记录；任何一步最终失败，原记录不变。
import { AGE_CAP, PUSH_MIN_AGE, type Entry } from '../shared/types.ts'
import type { JudgePort, Question } from '../foundation/judge.ts'
import type { SafeWriter } from '../foundation/writer.ts'
import { applyEvent, candidatesFor, changeProps, cloneState, eventText, triggerTalents, type Candidate, type Catalog } from './catalog.ts'
import { characterState, talentNames } from './context.ts'
import { RejectError } from './errors.ts'
import type { LifeRecord, LifeState } from './model.ts'
import { resolvePush } from './push.ts'
import { pickWeighted, rngFor } from './rng.ts'
import { writeEvent, type Handlers } from './story.ts'

export const PLAUSIBLE_THRESHOLD = 0.7
export const RELATED_THRESHOLD = 0.7
export const FATE_YEARS = 5
const FALLBACK_COUNT = 3

export interface Deps {
  catalog: Catalog
  judge: JudgePort
  writer: SafeWriter
}

/** 推进前的规则检查：人生已结束、9 岁之前推一把都会被拒绝，人生不变。 */
export function checkAdvance(life: LifeRecord, text: string | undefined): void {
  if (life.ended) throw new RejectError('这局人生已经结束', 409)
  if (text && life.state.props.current.age + 1 < PUSH_MIN_AGE) throw new RejectError(`${PUSH_MIN_AGE} 岁起可以推一把`)
}

export function fateActive(fate: LifeRecord['fate'], age: number): boolean {
  return fate !== null && age > fate.age && age <= fate.age + FATE_YEARS
}

async function pickIdle(deps: Deps, life: LifeRecord, state: LifeState, candidates: Candidate[]): Promise<number> {
  const { catalog, judge } = deps
  const age = state.props.current.age
  const fate = fateActive(life.fate, age) ? life.fate : null
  const questions: Record<string, Question> = {}
  candidates.forEach((candidate, index) => {
    const event = `「${eventText(catalog, candidate.id)}」`
    questions[`p${index}`] = { type: 'noul', instructions: `这个人在 ${age} 岁这一年发生下面这件事，是否合乎逻辑（符合他的处境、属性、性格和此前的经历）？事件：${event}` }
    if (fate) questions[`r${index}`] = { type: 'noul', instructions: `下面这件事是否与状态里的“命运方向”相关？事件：${event}` }
  })
  const answers = await judge.ask({ ...characterState(catalog, life, state), ...(fate ? { 命运方向: fate.text } : {}) }, questions)
  const p = (key: string) => {
    const answer = answers[key]
    return answer?.type === 'noul' ? answer.p : 0
  }
  const scored = candidates.map((candidate, index) => ({ ...candidate, plausible: p(`p${index}`), related: fate ? p(`r${index}`) : 0 }))
  return pickWeighted(rngFor(life.seed, age, 'pick'), selectPool(scored)) as number
}

export interface Scored extends Candidate {
  plausible: number
  related: number
}

/** 合乎逻辑 ≥ 0.7 的进入抽取池（相关 ≥ 0.7 的权重 ×2）；一个都没有时取合乎逻辑概率最高的 3 个。 */
export function selectPool(scored: Scored[]): [number, number][] {
  let pool = scored.filter((item) => item.plausible >= PLAUSIBLE_THRESHOLD)
  if (pool.length === 0) pool = [...scored].sort((a, b) => b.plausible - a.plausible).slice(0, FALLBACK_COUNT)
  return pool.map((item) => [item.id, item.weight * (item.related >= RELATED_THRESHOLD ? 2 : 1)])
}

export async function advanceLife(deps: Deps, life: LifeRecord, input: string | undefined, handlers: Handlers = {}): Promise<{ life: LifeRecord; entry: Entry }> {
  const { catalog } = deps
  const text = input?.trim() || undefined
  checkAdvance(life, text)

  let state = cloneState(life.state)
  changeProps(state, { age: 1 })
  const age = state.props.current.age
  const triggered = triggerTalents(catalog, state, rngFor(life.seed, age, 'talent'))
  state = triggered.state

  const next: LifeRecord = structuredClone(life)
  const entry: Entry = { age, lines: [], source: 'plain', talents: talentNames(catalog, triggered.triggered) }
  const candidates = candidatesFor(catalog, state, life.seed)

  const adopt = (id: number) => {
    const result = applyEvent(catalog, state, id)
    state = result.state
    entry.lines = result.ids.map((eventId) => eventText(catalog, eventId))
    entry.source = 'catalog'
  }

  if (text) {
    const resolution = await resolvePush(deps, life, state, candidates, text)
    const push = { ...resolution.record, source: 'catalog' as 'catalog' | 'llm', eventId: resolution.adopted ?? undefined }
    if (resolution.adopted !== null) {
      adopt(resolution.adopted)
    } else {
      const written = await writeEvent(deps, life, state, { text, success: resolution.record.success }, handlers)
      state = cloneState(state)
      changeProps(state, written.changes)
      if (written.dead) state.life = Math.min(state.life, 0)
      entry.lines = [written.text]
      entry.source = 'llm'
      push.source = 'llm'
    }
    entry.push = push
    next.pushes.push(push)
    next.fate = { text, age }
  } else if (candidates.length === 0) {
    entry.lines = ['平淡的一年。']
  } else {
    adopt(await pickIdle(deps, life, state, candidates))
  }

  next.state = state
  next.history.push(entry)
  if (state.life < 1) {
    next.ended = true
    next.endReason = 'death'
  } else if (state.props.current.age >= AGE_CAP) {
    next.history.push({ age: state.props.current.age, lines: ['你寿终正寝，走完了这一生。'], source: 'ending', talents: [] })
    next.ended = true
    next.endReason = 'cap'
  }
  return { life: next, entry }
}
