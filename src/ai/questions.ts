import { AXIS_MAX, PROFILE_AXES, labelLineage } from '../shared/schema.ts'
import type { EventLabel, PointProfile, ProfileAxis, RoundInput, Snapshot, WorldVersion } from '../shared/types.ts'
import type { RecalledCandidate } from '../game/events.ts'
import type { JevAnswer, JevPort, JevQuestion } from './ports.ts'
import { JevError } from './ports.ts'

/** 单次 Jev 请求（state + questions）序列化体量上限；超出即明确失败，不截断 */
export const MAX_REQUEST_CHARS = 400_000

export interface JudgmentState {
  stage: 'profile' | 'judgment'
  protagonist: Snapshot['protagonist']
  npcs: Snapshot['npcs']
  relationships: Snapshot['relationships']
  history: Snapshot['history']
  declarations: { text: string; madeAtGameTimeYears: number }[]
  pendingEffects: Snapshot['pendingEffects']
  granularityYears: number
  /** 首轮为当前世界摘要，第二轮为当前世界完整文本 */
  world: string
  input: string | null
}

/** 两次请求均携带完整人物、关系、全部历史与全部历次玩家输入 */
export function buildJudgmentState(options: {
  stage: JudgmentState['stage']
  snapshot: Snapshot
  world: Pick<WorldVersion, 'text' | 'summary'>
  granularityYears: number
  input: RoundInput | null
}): JudgmentState {
  const { snapshot } = options
  return {
    stage: options.stage,
    protagonist: snapshot.protagonist,
    npcs: snapshot.npcs,
    relationships: snapshot.relationships,
    history: snapshot.history,
    declarations: snapshot.declarations.map(({ text, madeAtGameTimeYears }) => ({ text, madeAtGameTimeYears })),
    pendingEffects: snapshot.pendingEffects,
    granularityYears: options.granularityYears,
    world: options.stage === 'profile' ? options.world.summary : options.world.text,
    input: options.input?.text ?? null
  }
}

export async function askJev(
  jev: JevPort,
  state: JudgmentState,
  questions: JevQuestion[],
  maxRequestChars = MAX_REQUEST_CHARS
): Promise<Record<string, JevAnswer>> {
  const size = JSON.stringify({ state, questions }).length
  if (size > maxRequestChars) {
    throw new JevError(`本轮请求约 ${size} 字符，超出服务能力，不进行截断`)
  }
  return jev.ask(state, questions)
}

/** TypeSafe Score 至多 10 档：10 档均匀映射到 0–AXIS_MAX 轴值 */
const AXIS_LEVELS: Record<ProfileAxis, { name: string; levels: string[] }> = {
  stage: {
    name: '人生阶段',
    levels: ['新生儿', '幼儿', '童年', '少年', '青年求学', '成年初期', '而立与壮年', '中年', '老年', '暮年']
  },
  capability: {
    name: '个人能力与健康',
    levels: ['重病或极度虚弱', '体弱且能力很差', '明显不足', '偏弱', '略低于常人', '略强于常人', '较强', '出众', '非常出色', '顶尖且健康']
  },
  resources: {
    name: '资源与地位',
    levels: ['一无所有', '赤贫', '拮据', '偏紧', '略低于一般', '小康', '宽裕', '富足', '显赫', '巨富顶层']
  },
  relations: {
    name: '人际关系状态',
    levels: ['众叛亲离', '孤立无援', '疏远冷淡', '关系紧张', '来往不多', '融洽', '亲近', '深厚', '亲密广泛', '众星拱月']
  },
  pressure: {
    name: '冲突或外部压力',
    levels: ['毫无压力', '很平静', '轻微压力', '有些压力', '中等压力', '压力明显', '压力很大', '严重冲突', '危机', '极端危机']
  },
  change: {
    name: '近期变化强度',
    levels: ['一成不变', '几乎不变', '小变化', '有些变化', '中等变化', '变化明显', '变化很大', '剧烈变化', '天翻地覆', '彻底剧变']
  }
}

const LEVEL_TO_AXIS = AXIS_MAX / 9

function axisQuestion(id: string, axis: ProfileAxis, subject: string): JevQuestion {
  const { name, levels } = AXIS_LEVELS[axis]
  return {
    id,
    type: 'score',
    instructions: `${subject}，主角的「${name}」处于哪一档？`,
    criteria: levels
  }
}

/** 画像只能选择叶子标签；选项显示完整父链以便区分 */
function labelCriteria(labels: EventLabel[]): Record<string, string> {
  const byId = new Map(labels.map((label) => [label.id, label]))
  const parents = new Set(labels.map((label) => label.parentId))
  return Object.fromEntries(
    labels
      .filter((label) => !parents.has(label.id))
      .map((label) => [label.id, labelLineage(byId, label.id).reverse().map((id) => byId.get(id)!.name).join(' / ')])
  )
}

function profileSet(prefix: string, subject: string, labelQuestion: string, labels: EventLabel[]): JevQuestion[] {
  const questions = PROFILE_AXES.map((axis) => axisQuestion(`${prefix}.${axis}`, axis, subject))
  for (const [id, name] of Object.entries(labelCriteria(labels))) {
    questions.push({
      id: `${prefix}.label.${id}`,
      type: 'noul',
      instructions: { question: labelQuestion, label: name },
      criteria: { true: '该标签适用，允许其他标签同时适用', false: '该标签不适用' }
    })
  }
  return questions
}

export interface ProfileContext {
  input: RoundInput | null
  timespanYears: number
  buffs: string[]
  desire: number
  desireMax: number
  labels: EventLabel[]
  /** 当前可供采用的 ready 世界（不含当前世界） */
  readyWorlds: Pick<WorldVersion, 'worldVersionId' | 'text' | 'summary'>[]
}

export function successQuestion(input: RoundInput, context: Pick<ProfileContext, 'timespanYears' | 'buffs' | 'desire' | 'desireMax'>): JevQuestion {
  return {
    id: 'success',
    type: 'noul',
    instructions: {
      question: '在 `timespan` 的时间范围内，结合 `intent` 中玩家自述的意图与限制、开局 Buff、心想事成度等主角当前条件，原始意图能否达成？',
      intent: input.text,
      timespan: `${context.timespanYears} 年`,
      buffs: context.buffs,
      desire: context.desire,
      desireMax: context.desireMax
    }
  }
}

export function worldQuestion(readyWorlds: ProfileContext['readyWorlds']): JevQuestion {
  const criteria: Record<string, string> = { stay: '保持当前世界' }
  for (const world of readyWorlds) criteria[world.worldVersionId] = world.summary
  return {
    id: 'world',
    type: 'choice',
    instructions: '对比 `world`（当前世界摘要）与各候选世界摘要：本轮结束后主角应保持当前世界，还是进入某个已准备的新世界？一轮最多进入一个新版本。',
    criteria
  }
}

/** 首轮：处境画像；有输入时同时给出原意图 P 与成功、失败结果画像；ready 世界采用判断 */
export function profileQuestions(context: ProfileContext): JevQuestion[] {
  const questions = profileSet(
    'context',
    '依据 `protagonist`、人物关系、全部 `history` 与当前 `world`',
    '根据完整当前处境，`label` 是否贴切描述主角所处的人生处境？',
    context.labels
  )
  if (context.input) {
    const intent = `玩家本轮意图「${context.input.text}」`
    questions.push(
      successQuestion(context.input, context),
      ...profileSet('outcome.success', `若${intent}在 ${context.timespanYears} 年内达成`, `若${intent}达成，\`label\` 是否贴切描述这段经历？`, context.labels),
      ...profileSet('outcome.failure', `若${intent}在 ${context.timespanYears} 年内未能达成`, `若${intent}未能达成，\`label\` 是否贴切描述这段经历？`, context.labels)
    )
  }
  if (context.readyWorlds.length > 0) questions.push(worldQuestion(context.readyWorlds))
  return questions
}

export interface SideProfile {
  outcome: PointProfile
  labels: string[]
}

export interface ProfileResult {
  context: PointProfile
  labels: string[]
  p: number | null
  success: SideProfile | null
  failure: SideProfile | null
  adoptedWorldVersionId: string | null
}

function readProfile(answers: Record<string, JevAnswer>, prefix: string, labels: EventLabel[]): SideProfile {
  const outcome = {} as PointProfile
  for (const axis of PROFILE_AXES) {
    const answer = answers[`${prefix}.${axis}`]
    if (answer?.type !== 'score' || typeof answer.score !== 'number') throw new JevError(`缺少画像轴 ${prefix}.${axis} 的判断`)
    outcome[axis] = Math.min(AXIS_MAX, Math.max(0, answer.score * LEVEL_TO_AXIS))
  }
  const selected: string[] = []
  for (const id of Object.keys(labelCriteria(labels))) {
    const key = `${prefix}.label.${id}`
    const answer = answers[key]
    if (answer?.type !== 'noul' || typeof answer.noul !== 'number' || !Number.isFinite(answer.noul) || answer.noul < 0 || answer.noul > 1) {
      throw new JevError(`缺少或非法画像标签判断 ${key}`)
    }
    if (answer.noul >= 0.5) selected.push(id)
  }
  return { outcome, labels: selected }
}

export function parseProfileAnswers(answers: Record<string, JevAnswer>, context: ProfileContext): ProfileResult {
  const situation = readProfile(answers, 'context', context.labels)
  let p: number | null = null
  if (context.input) {
    const answer = answers.success
    if (answer?.type !== 'noul' || typeof answer.noul !== 'number') throw new JevError('缺少原意图成功概率 P')
    p = answer.noul
  }
  const world = answers.world?.choice
  return {
    context: situation.outcome,
    labels: situation.labels,
    p,
    success: context.input ? readProfile(answers, 'outcome.success', context.labels) : null,
    failure: context.input ? readProfile(answers, 'outcome.failure', context.labels) : null,
    adoptedWorldVersionId: world && context.readyWorlds.some((item) => item.worldVersionId === world) ? world : null
  }
}

function candidateDisplayText({ event, labelFallback }: RecalledCandidate): string {
  const extras: string[] = []
  if (event.conditions) extras.push(`适用条件：${event.conditions}`)
  if (event.relatedCharacters?.length) extras.push(`相关人物：${event.relatedCharacters.join('、')}`)
  if (event.cause) extras.push(`缘起：${event.cause}`)
  if (labelFallback) extras.push('标签补位候选（labelFallback），需复核是否真正贴合')
  return extras.length > 0 ? `${event.text}（${extras.join('；')}）` : event.text
}

function candidateChoice(id: string, instructions: unknown, noneKey: string, noneText: string, candidates: RecalledCandidate[]): JevQuestion {
  const criteria: Record<string, string> = { [noneKey]: noneText }
  for (const candidate of candidates) criteria[candidate.event.eventId] = candidateDisplayText(candidate)
  return { id, type: 'choice', instructions, criteria }
}

export interface CandidateSides {
  autonomous?: RecalledCandidate[]
  success?: RecalledCandidate[]
  failure?: RecalledCandidate[]
}

/** 第二轮：只为召回候选构造有限 Choice，并判断衍生事件与世界生成路由 */
export function judgmentQuestions(input: RoundInput | null, sides: CandidateSides): JevQuestion[] {
  const questions: JevQuestion[] = []
  if (input) {
    const intent = { intent: input.text }
    questions.push(
      candidateChoice(
        'match.success',
        { question: '若原始意图 `intent` 达成，结合完整当前状态与 `world`，哪个候选事件最能作为「成功对应事件」？都不合适选 no_match。', ...intent },
        'no_match',
        '没有候选事件能够承接这个意图的成功结果',
        sides.success ?? []
      ),
      candidateChoice(
        'match.failure',
        { question: '若原始意图 `intent` 未能达成，结合完整当前状态与 `world`，哪个候选事件最能作为「失败对应事件」？都不合适选 no_match。', ...intent },
        'no_match',
        '没有候选事件能够承接这个意图的失败结果',
        sides.failure ?? []
      )
    )
  } else {
    questions.push(
      candidateChoice(
        'pick.autonomous',
        '结合完整当前状态、全部历史与 `world`，在 `granularityYears` 年内，哪个候选事件的发生前提成立且最可能发生在主角身上？若都不应在本轮发生，选 no_event。',
        'no_event',
        '本轮没有候选事件应当发生，是平淡的一段时间',
        sides.autonomous ?? []
      )
    )
  }
  const recalled = [...(sides.autonomous ?? []), ...(sides.success ?? []), ...(sides.failure ?? [])]
  const samples = recalled.slice(0, 6).map((candidate) => candidate.event.text.slice(0, 60))
  const evidence =
    recalled.length > 0
      ? `候选证据：本轮共召回 ${recalled.length} 个候选事件，样例：${samples.join('；')}。仅当这些候选明显都无法承载后续可能时才需要生成；只要存在合适候选，就不应生成。`
      : '候选证据：本轮没有任何候选事件。'
  questions.push(
    {
      id: 'needsDerivedEvents',
      type: 'noul',
      instructions: `${evidence} 结合主角状态、历史、当前世界与玩家意图（如有），是否需要生成模型创建未来才可能发生的衍生事件候选？`
    },
    {
      id: 'needsWorldGeneration',
      type: 'noul',
      instructions: '基于本轮生活与当前世界完整内容，是否需要生成模型在后台准备一个完整的新世界版本文本？'
    }
  )
  return questions
}

export interface JudgmentResult {
  autonomousEventId: string | null
  successEventId: string | null
  failureEventId: string | null
  needsDerivedEvents: boolean
  needsWorldGeneration: boolean
}

function readChoice(answers: Record<string, JevAnswer>, id: string, noneKey: string, candidates: RecalledCandidate[] | undefined): string | null {
  if (candidates === undefined) return null
  const choice = answers[id]?.choice
  if (typeof choice !== 'string') throw new JevError(`缺少第二轮判断 ${id}`)
  if (choice === noneKey) return null
  if (!candidates.some((candidate) => candidate.event.eventId === choice)) {
    throw new JevError(`第二轮 ${id} 选择了候选之外的事件 ${choice}`)
  }
  return choice
}

function readRoute(answers: Record<string, JevAnswer>, id: string): boolean {
  const answer = answers[id]
  if (answer?.type !== 'noul' || typeof answer.noul !== 'number') throw new JevError(`缺少生成路由 ${id} 的判断`)
  return answer.noul >= 0.5
}

export function parseJudgmentAnswers(answers: Record<string, JevAnswer>, sides: CandidateSides): JudgmentResult {
  return {
    autonomousEventId: readChoice(answers, 'pick.autonomous', 'no_event', sides.autonomous),
    successEventId: readChoice(answers, 'match.success', 'no_match', sides.success),
    failureEventId: readChoice(answers, 'match.failure', 'no_match', sides.failure),
    needsDerivedEvents: readRoute(answers, 'needsDerivedEvents'),
    needsWorldGeneration: readRoute(answers, 'needsWorldGeneration')
  }
}
