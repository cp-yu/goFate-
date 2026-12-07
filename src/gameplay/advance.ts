// 人生推进：把一局人生向前推进一年。一轮在内存中完成全部步骤，成功后才返回新记录；任何一步最终失败，原记录不变。
import { AGE_CAP, GOAL_MAX_YEARS, PUSH_MIN_AGE, type Entry, type PushRecord } from '../shared/types.ts'
import type { JudgePort, Question } from '../foundation/judge.ts'
import type { SafeWriter } from '../foundation/writer.ts'
import { applyEvent, candidatesFor, changeProps, cloneState, eventText, FILLER_IDS, triggerTalents, type Catalog } from './catalog.ts'
import { characterState, talentNames } from './context.ts'
import { RejectError } from './errors.ts'
import type { LifeRecord, LifeState } from './model.ts'
import { applicable, needsRefill } from './pool.ts'
import { judgeGoalResult, judgePush, succeeds } from './push.ts'
import { pick, pickWeighted, rngFor } from './rng.ts'
import { judgeEffects, situation, writeEvent, type Effects, type Handlers, type Written } from './story.ts'

/** “合理并且符合走向”的合格线 */
export const PLAUSIBLE_THRESHOLD = 0.7
/** 多年目标：见分晓 ≥ 0.7 见分晓；否则过期 ≥ 0.8 过期 */
export const GOAL_DUE_THRESHOLD = 0.7
export const GOAL_GONE_THRESHOLD = 0.8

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

/** 一轮进行中的可变部分：新记录、当前状态和这一年的经历。 */
interface Round {
  deps: Deps
  life: LifeRecord
  next: LifeRecord
  state: LifeState
  entry: Entry
  age: number
  handlers: Handlers
}

const noul = (answers: Record<string, { type: string; p?: number }>, key: string) => {
  const answer = answers[key]
  return answer?.type === 'noul' ? (answer.p ?? 0) : 0
}

function applyEffects(round: Round, effects: Effects): void {
  round.state = cloneState(round.state)
  changeProps(round.state, effects.changes)
  if (effects.dead) round.state.life = Math.min(round.state.life, 0)
}

function adoptCatalog(round: Round, id: number): void {
  const result = applyEvent(round.deps.catalog, round.state, id)
  round.state = result.state
  round.entry.lines = result.ids.map((eventId) => eventText(round.deps.catalog, eventId))
  round.entry.source = 'catalog'
  round.entry.filler = FILLER_IDS.has(id)
}

async function writeLlm(round: Round, scene: string): Promise<Written> {
  const written = await writeEvent(round.deps, round.life, round.state, scene, round.handlers)
  applyEffects(round, written)
  round.entry.lines = [written.text]
  round.entry.source = 'llm'
  return written
}

const ongoingRecord = (life: LifeRecord) => life.pushes.find((push) => push.kind === 'goal' && push.status === 'ongoing')

/** 推一把那一年：判断成功把握与类型；当年见分晓就掷骰，多年目标就开始记录。 */
async function pushYear(round: Round, text: string): Promise<void> {
  const { deps, life, next, state, age } = round
  const judged = await judgePush(deps, life, state, text)
  let record: PushRecord
  if (judged.kind === 'now') {
    const roll = rngFor(life.seed, age, 'dice')()
    const success = succeeds(roll, judged.p)
    await writeLlm(round, situation.push(age, text, success))
    record = { age, text, kind: 'now', status: 'done', p: judged.p, level: judged.level, roll, success }
  } else {
    await writeLlm(round, situation.goalStart(age, text))
    const old = ongoingRecord(next)
    if (old) Object.assign(old, { status: 'abandoned', endAge: age })
    next.goal = { text, age }
    record = { age, text, kind: 'goal', status: 'ongoing' }
  }
  next.pushes.push(record)
  round.entry.push = { ...record }
  next.pool = [] // 方向变了：旧事件作废，提交后重新生成
}

/** 多年目标见分晓：结合期间经历给出成功率，掷骰，写结果事件。 */
async function resolveGoal(round: Round, goal: { text: string; age: number }): Promise<void> {
  const { deps, life, next, state, age } = round
  const { p, level } = await judgeGoalResult(deps, life, state, goal)
  const roll = rngFor(life.seed, age, 'dice')()
  const success = succeeds(roll, p)
  await writeLlm(round, situation.goalResult(age, goal, success))
  const record = ongoingRecord(next)
  if (record) Object.assign(record, { status: 'done', endAge: age, p, level, roll, success })
  next.goal = null
  if (record) round.entry.push = { ...record }
}

/** 多年目标过期：写一条交代的事件。 */
async function abandonGoal(round: Round, goal: { text: string; age: number }): Promise<void> {
  const { next, age } = round
  await writeLlm(round, situation.goalGone(age, goal))
  const record = ongoingRecord(next)
  if (record) Object.assign(record, { status: 'abandoned', endAge: age })
  next.goal = null
  if (record) round.entry.push = { ...record }
}

/**
 * 没推的年份：一次判断请求里问每个候选“合理并符合走向吗”和（有目标时）目标的见分晓 / 过期；
 * 目标见分晓或过期就以它为这一年的事件；否则在事件库与剧情池两个来源里选一件，没有合适的就让 LLM 当场写。
 */
async function idleYear(round: Round): Promise<void> {
  const { deps, life, state, age } = round
  const { catalog, judge } = deps
  const candidates = candidatesFor(catalog, state, life.seed)
  const poolHere = applicable(life.pool, age)
  const goal = life.goal
  const forced = goal !== null && age >= goal.age + GOAL_MAX_YEARS

  const questions: Record<string, Question> = {}
  const ask = (key: string, event: string) => {
    questions[key] = { type: 'noul', instructions: `这个人在 ${age} 岁这一年发生下面这件事，是否合理（符合他的处境、属性、性格和此前的经历），并且符合他现在的人生走向（进行中的长期目标、最近的经历）？事件：「${event}」` }
  }
  candidates.forEach((candidate, index) => ask(`p${index}`, eventText(catalog, candidate.id)))
  poolHere.forEach(({ event }, index) => ask(`q${index}`, event.text))
  if (goal) {
    questions.due = { type: 'noul', instructions: `状态里的“进行中的长期目标”到今年（${age} 岁）是否到了见分晓的时候，也就是该有个结果（无论成败）了？` }
    questions.gone = { type: 'noul', instructions: '状态里的“进行中的长期目标”是否已经不可能实现，或者他已经放弃了？' }
  }
  const answers = Object.keys(questions).length > 0 ? await judge.ask(characterState(catalog, life, state), questions) : {}

  if (goal) {
    if (forced || noul(answers, 'due') >= GOAL_DUE_THRESHOLD) return resolveGoal(round, goal)
    if (noul(answers, 'gone') >= GOAL_GONE_THRESHOLD) return abandonGoal(round, goal)
  }

  // 合格的候选：有合格剧情池或上一年是填充事件时，排除填充
  const lastFiller = life.history.at(-1)?.filler === true
  const poolOk = poolHere.filter((_, index) => noul(answers, `q${index}`) >= PLAUSIBLE_THRESHOLD)
  const catalogOk = candidates
    .map((candidate, index) => ({ ...candidate, plausible: noul(answers, `p${index}`) }))
    .filter((item) => item.plausible >= PLAUSIBLE_THRESHOLD && !((lastFiller || poolOk.length > 0) && FILLER_IDS.has(item.id)))

  const llm = () => writeLlm(round, situation.idle(age, life.goal)).then(() => undefined)
  const takeCatalog = () => adoptCatalog(round, pickWeighted(rngFor(life.seed, age, 'pick'), catalogOk.map((item) => [item.id, item.weight] as [number, number])) as number)
  const takePool = async () => {
    const chosen = pick(rngFor(life.seed, age, 'poolpick'), poolOk)
    if (!chosen) return llm()
    const effects = await judgeEffects(deps, life, state, chosen.event.text)
    applyEffects(round, effects)
    round.entry.lines = [chosen.event.text]
    round.entry.source = 'pool'
    round.next.pool = round.next.pool.filter((_, index) => index !== chosen.index)
  }

  if (catalogOk.length === 0 && poolOk.length === 0) return llm()
  if (poolOk.length === 0 && catalogOk.every((item) => FILLER_IDS.has(item.id))) {
    // 只剩填充事件：一半抽填充，一半让 LLM 写
    return rngFor(life.seed, age, 'filler')() < 0.5 ? takeCatalog() : llm()
  }
  if (catalogOk.length > 0 && poolOk.length > 0) return rngFor(life.seed, age, 'source')() < 0.5 ? takeCatalog() : takePool()
  return catalogOk.length > 0 ? takeCatalog() : takePool()
}

export interface Advanced {
  life: LifeRecord
  entry: Entry
  /** 这一轮提交之后是否需要在后台生成一批剧情池事件 */
  generatePool: boolean
}

export async function advanceLife(deps: Deps, life: LifeRecord, input: string | undefined, handlers: Handlers = {}): Promise<Advanced> {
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
  const round: Round = { deps, life, next, state, entry, age, handlers }

  if (text) await pushYear(round, text)
  else await idleYear(round)

  state = round.state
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
  return { life: next, entry, generatePool: !next.ended && needsRefill(next) }
}
