import type { EventDescriptor, RuleConfig, RoundInput, Snapshot } from '../shared/types.ts'
import type { JevAnswer, JevPort, JevQuestion } from './ports.ts'
import { JevError } from './ports.ts'
import { MAX_OPTIONS_PER_CHOICE } from './jev.ts'

export const MAX_STATE_CHARS = 400_000

export interface JevStateContext {
  protagonist: Snapshot['protagonist']
  world: string
  granularityYears: number
  npcs: Snapshot['npcs']
  relationships: Snapshot['relationships']
  recentHistory: { gameTimeYears: number; text: string }[]
  recentDeclarations: { text: string; constraints: string[] }[]
}

export function buildStateContext(snapshot: Snapshot, world: string, granularityYears: number): JevStateContext {
  return {
    protagonist: snapshot.protagonist,
    world,
    granularityYears,
    npcs: snapshot.npcs,
    relationships: snapshot.relationships,
    recentHistory: snapshot.history.slice(-5),
    recentDeclarations: snapshot.declarations.slice(-3).map((declaration) => ({
      text: declaration.text,
      constraints: declaration.constraints
    }))
  }
}

// state 对象在 buildStateContext 之后被视为不可变：按引用记忆化体量，避免同一状态反复 stringify。
// 若未来引入 state 原地变更，必须同步失效该缓存。
const stateSizeCache = new WeakMap<object, number>()

export function assertStateSize(state: unknown): void {
  if (state !== null && typeof state === 'object') {
    const cached = stateSizeCache.get(state)
    if (cached !== undefined) {
      if (cached > MAX_STATE_CHARS) {
        throw new JevError(`本轮状态约 ${cached} 字符，超出服务能力，不进行截断`)
      }
      return
    }
  }
  const size = JSON.stringify(state ?? null).length
  if (state !== null && typeof state === 'object') {
    stateSizeCache.set(state, size)
  }
  if (size > MAX_STATE_CHARS) {
    throw new JevError(`本轮状态约 ${size} 字符，超出服务能力，不进行截断`)
  }
}

function candidateDisplayText(candidate: EventDescriptor): string {
  const extras: string[] = []
  if (candidate.conditions) extras.push(`适用条件：${candidate.conditions}`)
  if (candidate.relatedCharacters?.length) extras.push(`相关人物：${candidate.relatedCharacters.join('、')}`)
  if (candidate.cause) extras.push(`缘起：${candidate.cause}`)
  return extras.length > 0 ? `${candidate.text}（${extras.join('；')}）` : candidate.text
}

function buildMatchQuestion(
  id: 'match.success' | 'match.failure',
  questionText: string,
  noMatchText: string,
  input: RoundInput,
  candidates: EventDescriptor[]
): JevQuestion {
  const criteria: Record<string, string | null> = { no_match: noMatchText }
  for (const candidate of candidates) {
    criteria[candidate.eventId] = candidateDisplayText(candidate)
  }
  return {
    id,
    type: 'choice',
    instructions: {
      question: questionText,
      intent: input.text,
      constraints: input.constraints
    },
    criteria
  }
}

export function matchSuccessQuestion(input: RoundInput, candidates: EventDescriptor[]): JevQuestion {
  return buildMatchQuestion(
    'match.success',
    '若原始意图达成，哪个候选事件最能作为「成功对应事件」？若都不合适选 no_match。',
    '没有候选事件能够承接这个意图的成功结果，需要即时补全',
    input,
    candidates
  )
}

export function matchFailureQuestion(input: RoundInput, candidates: EventDescriptor[]): JevQuestion {
  return buildMatchQuestion(
    'match.failure',
    '若原始意图失败，哪个候选事件最能作为「失败对应事件」？若都不合适选 no_match。',
    '没有候选事件能够承接这个意图的失败结果，需要即时补全',
    input,
    candidates
  )
}

export function successQuestion(
  input: RoundInput,
  timespanYears: number,
  context?: { buffs?: string[]; desire?: number; desireMax?: number }
): JevQuestion {
  return {
    id: 'success',
    type: 'noul',
    instructions: {
      question: '在 `timespan` 的时间范围内，考虑 `constraints`、开局 Buff 与心想事成度等主角当前条件，原始意图「`intent`」能否达成？',
      intent: input.text,
      constraints: input.constraints,
      timespan: `${timespanYears} 年`,
      buffs: context?.buffs ?? [],
      desire: context?.desire,
      desireMax: context?.desireMax
    }
  }
}

export function worldQuestion(readyWorlds: { worldVersionId: string; text: string }[]): JevQuestion {
  const criteria: Record<string, string | null> = { stay: '保持当前世界' }
  for (const world of readyWorlds) {
    criteria[world.worldVersionId] = world.text
  }
  return {
    id: 'world',
    type: 'choice',
    instructions: '本轮的生活应保持当前世界，还是进入某个已准备的新世界？一轮最多进入一个新版本。',
    criteria
  }
}

export function eventEligibilityQuestion(candidate: EventDescriptor): JevQuestion {
  return {
    id: `elig.${candidate.eventId}`,
    type: 'noul',
    instructions: {
      question:
        '以 `protagonist` 的年龄、身份、能力与 `recentHistory`，结合 `npcs` 与 `relationships` 中的人物、当前 `world` 与 `granularityYears` 的时间范围，该事件是否具备发生在主角身上的前提？',
      event: candidate.text
    }
  }
}

export interface GenerationRouting {
  needsCurrentEventGeneration: boolean
  needsDerivedEvents: boolean
  needsWorldGeneration: boolean
}

export interface RoutingEvidence {
  candidateCount?: number
  candidateSamples?: string[]
}

export function generationRoutingQuestions(evidence: RoutingEvidence = {}): JevQuestion[] {
  const count = evidence.candidateCount ?? 0
  const samples = (evidence.candidateSamples ?? []).slice(0, 6).map((text) => text.slice(0, 60))
  const evidenceText =
    count > 0
      ? `候选证据：本轮共有 ${count} 个候选事件，样例：${samples.join('；')}。仅当这些候选明显都无法承载时才需要生成；只要存在合适候选，就不应生成。`
      : '候选证据：本轮没有任何候选事件。'
  return [
    {
      id: 'needsCurrentEventGeneration',
      type: 'noul',
      instructions: `${evidenceText} 结合主角状态、人物关系、历史、当前世界与玩家期待（如有），现有候选是否不足以承接本轮生活，需要生成模型创建一个本轮发生的新事件？`
    },
    {
      id: 'needsDerivedEvents',
      type: 'noul',
      instructions: `${evidenceText} 基于现有候选与玩家期待（如有），是否需要生成模型创建未来才可能发生的衍生事件候选？`
    },
    {
      id: 'needsWorldGeneration',
      type: 'noul',
      instructions:
        '基于本轮生活与当前世界，是否需要生成模型在后台准备一个完整的新世界版本文本？'
    }
  ]
}

export function routingFromAnswers(answers: Record<string, JevAnswer>): GenerationRouting {
  function route(id: keyof GenerationRouting): boolean {
    const answer = answers[id]
    if (!answer || answer.type !== 'noul' || typeof answer.noul !== 'number') {
      throw new JevError(`缺少生成路由 ${id} 的判断`)
    }
    return answer.noul >= 0.5
  }
  return {
    needsCurrentEventGeneration: route('needsCurrentEventGeneration'),
    needsDerivedEvents: route('needsDerivedEvents'),
    needsWorldGeneration: route('needsWorldGeneration')
  }
}

export function candidateWeightQuestion(candidates: EventDescriptor[]): JevQuestion {
  return {
    id: 'weights',
    type: 'choice',
    instructions: {
      question: '在给定状态与世界下，下一段经历最可能包含哪个候选事件？'
    },
    criteria: Object.fromEntries(candidates.map((candidate) => [candidate.eventId, candidateDisplayText(candidate)]))
  }
}

export function candidateContributionQuestions(rules: RuleConfig, candidates: EventDescriptor[]): JevQuestion[] {
  const deltas = rules.contributionDeltas
  const criteria = deltas.map((delta, index) => {
    const direction = delta > 0 ? `明显提升（+${delta}）` : delta < 0 ? `明显下降（${delta}）` : '不变'
    return `第 ${index + 1} 档：${direction}`
  })
  const questions: JevQuestion[] = []
  for (const candidate of candidates) {
    const display = candidateDisplayText(candidate)
    for (const dimension of rules.dimensions) {
      questions.push({
        id: `contrib.${candidate.eventId}.${dimension.id}`,
        type: 'score' as const,
        instructions: {
          question: `若事件「${display}」在本轮实际发生，它对主角的\`${dimension.id}\`（${dimension.name}）影响属于哪一档？`,
          event: display
        },
        criteria
      })
    }
  }
  return questions
}

export async function askCandidateWeights(
  state: JevStateContext,
  jev: JevPort,
  candidates: EventDescriptor[]
): Promise<Record<string, number>> {
  if (candidates.length === 0) return {}
  assertStateSize(state)
  if (candidates.length <= MAX_OPTIONS_PER_CHOICE) {
    const answers = await jev.ask(state, [candidateWeightQuestion(candidates)])
    return answers['weights']!.probabilities ?? {}
  }
  // 分组选择树：覆盖全部候选，叶权重 = 组概率 × 组内条件概率
  const groups: EventDescriptor[][] = []
  for (let index = 0; index < candidates.length; index += MAX_OPTIONS_PER_CHOICE) {
    groups.push(candidates.slice(index, index + MAX_OPTIONS_PER_CHOICE))
  }
  const groupQuestion: JevQuestion = {
    id: 'weights.groups',
    type: 'choice',
    instructions: { question: '哪一组候选事件最可能包含下一段经历？' },
    criteria: Object.fromEntries(groups.map((_, index) => [`g${index}`, `第 ${index + 1} 组候选`]))
  }
  const memberQuestions: JevQuestion[] = groups.map((group, groupIndex) => ({
    id: `weights.g${groupIndex}`,
    type: 'choice',
    instructions: { question: '在第 `group` 组候选中，哪一个最可能包含下一段经历？', group: groupIndex },
    criteria: Object.fromEntries(group.map((candidate) => [candidate.eventId, candidateDisplayText(candidate)]))
  }))
  const [groupAnswer] = Object.values(await jev.ask(state, [groupQuestion]))
  const groupProbabilities = groupAnswer!.probabilities ?? {}
  const memberAnswers = await jev.ask(
    state,
    memberQuestions.filter((question) => (groupProbabilities[question.id.split('.')[1]] ?? 0) > 0)
  )
  const weights: Record<string, number> = {}
  groups.forEach((group, groupIndex) => {
    const groupProbability = groupProbabilities[`g${groupIndex}`] ?? 0
    const memberAnswer = memberAnswers[`weights.g${groupIndex}`]
    const memberProbabilities = memberAnswer?.probabilities ?? {}
    for (const candidate of group) {
      weights[candidate.eventId] = groupProbability * (memberProbabilities[candidate.eventId] ?? 0)
    }
  })
  return weights
}
