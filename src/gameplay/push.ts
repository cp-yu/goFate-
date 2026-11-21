// 推一把裁定：9 岁起；Jev 判断难度、相关属性与性格，代码算出成功率，骰子定成败，再确定这一年发生的事件。
import {
  ATTRS, ATTR_LABEL, DIFFICULTIES, DIFFICULTY_LABEL, TRAITS, TRAIT_INFO, type Attr, type Difficulty, type PushRecord, type Trait
} from '../shared/types.ts'
import type { Answer, JudgePort, Question } from '../foundation/judge.ts'
import { eventText, type Candidate, type Catalog } from './catalog.ts'
import { characterState } from './context.ts'
import type { LifeRecord, LifeState } from './model.ts'
import { rngFor } from './rng.ts'

/** 基础成功率（百分点） */
export const BASE_PERCENT: Record<Difficulty, number> = { impossible: 5, hard: 20, even: 50, easy: 75, sure: 95 }
export const FIT_THRESHOLD = 0.75

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export interface Computed {
  base: number
  attrDelta: number
  traitDelta: number
  /** 成功率，0.02～0.98 */
  p: number
}

/** 成功率 = 基础 + 属性修正（(属性-5)×4%，±20%）+ 性格修正（性格值×方向×2%，±10%），限定在 2%～98%。全部按整数百分点计算。 */
export function computeP(difficulty: Difficulty, attrValue: number | null, traitValue: number, direction: 1 | -1): Computed {
  const base = BASE_PERCENT[difficulty]
  const attrDelta = attrValue === null ? 0 : clamp((attrValue - 5) * 4, -20, 20)
  const traitDelta = clamp(traitValue * direction * 2, -10, 10)
  return { base, attrDelta, traitDelta, p: clamp(base + attrDelta + traitDelta, 2, 98) / 100 }
}

/** 骰子 R 小于 P 才成功；R 恰好等于 P 算失败。 */
export const succeeds = (roll: number, p: number) => roll < p

export interface Resolution {
  record: Omit<PushRecord, 'source' | 'eventId'>
  /** 采用事件库里的事件；null 表示没有合适的事件，需要 LLM 撰写 */
  adopted: number | null
}

const choiceOf = (answer: Answer | undefined): string => (answer?.type === 'choice' ? answer.choice : '')
const noulOf = (answer: Answer | undefined): number => (answer?.type === 'noul' ? answer.p : 0)

export async function resolvePush(
  deps: { catalog: Catalog; judge: JudgePort },
  life: LifeRecord,
  state: LifeState,
  candidates: Candidate[],
  text: string
): Promise<Resolution> {
  const { catalog, judge } = deps
  const age = state.props.current.age
  const wish = `玩家希望这个人：「${text}」`
  const questions: Record<string, Question> = {
    difficulty: {
      type: 'choice',
      instructions: `${wish}。结合他的属性、性格、天赋和经历，这件事对他来说有多难？`,
      options: Object.fromEntries(DIFFICULTIES.map((key) => [key, DIFFICULTY_LABEL[key]]))
    },
    attr: {
      type: 'choice',
      instructions: `${wish}。完成这件事主要靠他的哪一项属性？与任何属性都无关就选“无关”。`,
      options: { ...Object.fromEntries(ATTRS.map((key) => [key, ATTR_LABEL[key]])), none: '无关' }
    },
    trait: {
      type: 'choice',
      instructions: `${wish}。这件事与他的哪一项性格最相关？`,
      options: Object.fromEntries(TRAITS.map((key) => [key, `${TRAIT_INFO[key].label}（值越高：${TRAIT_INFO[key].positive}；值越低：${TRAIT_INFO[key].negative}）`]))
    },
    direction: {
      type: 'choice',
      instructions: `${wish}。把这件事与它最相关的那一项性格对照：它更顺着该性格值高的一端，还是值低的一端？`,
      options: { positive: '顺着值高的一端', negative: '顺着值低的一端' }
    }
  }
  const listed: Record<string, string> = {}
  candidates.forEach((candidate, index) => (listed[`c${index}`] = eventText(catalog, candidate.id)))
  if (candidates.length > 0) {
    for (const side of ['success', 'fail'] as const) {
      const outcome = side === 'success' ? '成功' : '失败'
      questions[`${side}_event`] = { type: 'choice', instructions: `${wish}。如果这件事${outcome}了，下面哪个事件最贴合这一年接下来发生的事？`, options: listed }
      questions[`${side}_fit`] = { type: 'noul', instructions: `${wish}。如果这件事${outcome}了，状态里的“候选事件”中是否有一个事件适合作为这一年发生的事？` }
    }
  }
  const answers = await judge.ask({ ...characterState(catalog, life, state), 候选事件: listed }, questions)

  const difficulty = (DIFFICULTIES as readonly string[]).includes(choiceOf(answers.difficulty)) ? (choiceOf(answers.difficulty) as Difficulty) : 'even'
  const attrKey = (ATTRS as readonly string[]).includes(choiceOf(answers.attr)) ? (choiceOf(answers.attr) as Attr) : null
  const traitKey = choiceOf(answers.trait) as Trait
  const direction: 1 | -1 = choiceOf(answers.direction) === 'negative' ? -1 : 1
  const attrValue = attrKey ? state.props.current[attrKey] : null
  const traitValue = life.start.traits[traitKey] ?? 0
  const computed = computeP(difficulty, attrValue, traitValue, direction)

  const roll = rngFor(life.seed, age, 'dice')()
  const success = succeeds(roll, computed.p)
  const side = success ? 'success' : 'fail'
  const chosen = choiceOf(answers[`${side}_event`])
  const adopted = candidates.length > 0 && noulOf(answers[`${side}_fit`]) >= FIT_THRESHOLD ? (candidates[Number(chosen.slice(1))]?.id ?? null) : null

  return {
    adopted,
    record: {
      age,
      text,
      difficulty,
      base: computed.base,
      attr: { key: attrKey, value: attrValue ?? 0, delta: computed.attrDelta },
      trait: { key: traitKey, value: traitValue, direction, delta: computed.traitDelta },
      p: computed.p,
      roll,
      success
    }
  }
}
