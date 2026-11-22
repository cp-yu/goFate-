// 推一把裁定：9 岁起；Jev 一次判断给出成功把握（7 级打分题，代码按各级概率求期望）和“当年见分晓还是多年目标”；骰子定成败。
import { PUSH_LEVELS } from '../shared/types.ts'
import type { Answer, JudgePort, Question } from '../foundation/judge.ts'
import { characterState } from './context.ts'
import type { LifeRecord, LifeState } from './model.ts'

/** 7 个等级的情境描述（与 PUSH_LEVELS 一一对应，由低到高）。 */
export const PUSH_CRITERIA = [
  '这件事完全超出他的条件，像他这样的人从来没有谁做到过',
  '这件事对他来说极难，像他这样的人里万里挑一才有人做到',
  '这件事对他来说很难，像他这样的人大多会失败，只有少数能做到',
  '成败难料，像他这样的人做这件事，成功和失败的都很常见',
  '这件事对他来说比较容易，像他这样的人多数能做到',
  '这件事对他来说很容易，像他这样的人几乎都能做到，只有意外才会失败',
  '这件事对他来说是顺理成章的事，没有失败的可能'
]

export type PushKind = 'now' | 'goal'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** 成功率 = Σ（各等级概率 × 代表值），限定在 2%～98%；展示等级取概率最高的一级。 */
export function expectedP(probabilities: Record<string, number>): { p: number; level: number } {
  const levels = PUSH_LEVELS.map((_, index) => probabilities[String(index)] ?? 0)
  const total = levels.reduce((sum, value) => sum + value, 0) || 1
  const percent = levels.reduce((sum, value, index) => sum + (value / total) * (PUSH_LEVELS[index]?.value ?? 0), 0)
  let level = 0
  levels.forEach((value, index) => {
    if (value > (levels[level] ?? 0)) level = index
  })
  return { p: clamp(percent, 2, 98) / 100, level }
}

/** 骰子 R 小于 P 才成功；R 恰好等于 P 算失败。 */
export const succeeds = (roll: number, p: number) => roll < p

const scoreOf = (answer: Answer | undefined) => expectedP(answer?.type === 'score' ? answer.probabilities : {})

const ABILITY = '结合他的属性、性格、天赋和经历，他做成这件事的把握有多大？'

type Deps = { catalog: Parameters<typeof characterState>[0]; judge: JudgePort }

/** 推一把那一年：同一次请求里问成功把握，以及这件事是当年见分晓还是需要持续多年。 */
export async function judgePush(deps: Deps, life: LifeRecord, state: LifeState, text: string): Promise<{ p: number; level: number; kind: PushKind }> {
  const wish = `玩家希望这个人：「${text}」`
  const questions: Record<string, Question> = {
    score: { type: 'score', instructions: `${wish}。${ABILITY}`, criteria: PUSH_CRITERIA },
    kind: {
      type: 'choice',
      instructions: `${wish}。这件事今年就能见分晓，还是需要持续多年的努力才能有结果？`,
      options: { now: '今年就能见分晓（一件具体的事，一年之内就能有结果）', goal: '需要持续多年的努力（一个长期目标，要经过多年才能有结果）' }
    }
  }
  const answers = await deps.judge.ask(characterState(deps.catalog, life, state), questions)
  const kind = answers.kind?.type === 'choice' && answers.kind.choice === 'goal' ? 'goal' : 'now'
  return { ...scoreOf(answers.score), kind }
}

/** 多年目标见分晓那一年：结合目标期间的全部经历，用同样的打分题给出成功率。 */
export async function judgeGoalResult(deps: Deps, life: LifeRecord, state: LifeState, goal: { text: string; age: number }): Promise<{ p: number; level: number }> {
  const questions: Record<string, Question> = {
    score: { type: 'score', instructions: `这个人从 ${goal.age} 岁起一直在为一个长期目标努力：「${goal.text}」。结合这期间的全部经历，${ABILITY}`, criteria: PUSH_CRITERIA }
  }
  const answers = await deps.judge.ask(characterState(deps.catalog, life, state), questions)
  return scoreOf(answers.score)
}
