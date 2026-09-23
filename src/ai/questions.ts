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

export function countQuestion(rules: RuleConfig, hasPlayerInput: boolean): JevQuestion {
  const options = rules.eventCountOptions.filter((option) => (hasPlayerInput ? option.min >= 1 : true))
  if (options.length === 0) {
    throw new JevError('规则没有提供带玩家输入时可用的事件数量选项')
  }
  const criteria: Record<string, string | null> = {}
  for (const option of options) {
    criteria[option.id] = `${option.name}（${option.min}–${option.max} 件）`
  }
  return {
    id: 'count',
    type: 'choice',
    instructions: '在这段时间内，主角的生活合理发生多少件事？',
    criteria
  }
}

export function matchQuestion(input: RoundInput, candidates: EventDescriptor[]): JevQuestion {
  const criteria: Record<string, string | null> = { no_match: '没有候选事件能够承接这个意图，需要即时补全' }
  for (const candidate of candidates) {
    criteria[candidate.eventId] = candidate.text
  }
  return {
    id: 'match',
    type: 'choice',
    instructions: {
      question: '哪个候选事件最能承接原始意图与限制？若都不合适选 no_match。',
      intent: input.text,
      constraints: input.constraints
    },
    criteria
  }
}

export function successQuestion(input: RoundInput, timespanYears: number): JevQuestion {
  return {
    id: 'success',
    type: 'noul',
    instructions: {
      question: '在 `timespan` 的时间范围内，考虑 `constraints` 与主角当前条件，原始意图「`intent`」能否达成？',
      intent: input.text,
      constraints: input.constraints,
      timespan: `${timespanYears} 年`
    }
  }
}

export function contributionQuestions(rules: RuleConfig, outcome: { success: boolean; events: string[] }): JevQuestion[] {
  const deltas = rules.contributionDeltas
  const criteria = deltas.map((delta, index) => {
    const direction = delta > 0 ? `明显提升（+${delta}）` : delta < 0 ? `明显下降（${delta}）` : '不变'
    return `第 ${index + 1} 档：${direction}`
  })
  return rules.dimensions.map((dimension) => ({
    id: `contrib.${dimension.id}`,
    type: 'score' as const,
    instructions: {
      question: `本轮事件的实际结果对主角的\`${dimension.id}\`（${dimension.name}）影响属于哪一档？`,
      outcome: outcome.success ? '原始意图达成' : '原始意图失败',
      events: outcome.events
    },
    criteria
  }))
}

export function worldQuestion(readyWorlds: { worldVersionId: string; text: string }[]): JevQuestion {
  const criteria: Record<string, string | null> = { stay: '保持当前世界' }
  for (const world of readyWorlds) {
    criteria[world.worldVersionId] = world.text.slice(0, 120)
  }
  return {
    id: 'world',
    type: 'choice',
    instructions: '本轮的生活应保持当前世界，还是进入某个已准备的新世界？一轮最多进入一个新版本。',
    criteria
  }
}

export const ELIGIBILITY_CHUNK_SIZE = 100
export const ELIGIBILITY_CONCURRENCY = 3

async function runChunkTasks<T>(tasks: (() => Promise<T>)[]): Promise<T[]> {
  const results = new Array<T>(tasks.length)
  const failures: { index: number; error: unknown }[] = []
  let cursor = 0
  let stopped = false
  async function worker(): Promise<void> {
    while (!stopped) {
      const index = cursor
      cursor += 1
      if (index >= tasks.length) return
      try {
        results[index] = await tasks[index]()
      } catch (error) {
        failures.push({ index, error })
        stopped = true
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(ELIGIBILITY_CONCURRENCY, tasks.length)) }, worker))
  if (failures.length > 0) {
    const lowest = failures.reduce((left, right) => (right.index < left.index ? right : left))
    throw lowest.error
  }
  return results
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

export async function askEventEligibility(
  state: JevStateContext,
  jev: JevPort,
  candidates: EventDescriptor[]
): Promise<Record<string, number>> {
  if (candidates.length === 0) return {}
  assertStateSize(state)
  const chunks: EventDescriptor[][] = []
  for (let index = 0; index < candidates.length; index += ELIGIBILITY_CHUNK_SIZE) {
    chunks.push(candidates.slice(index, index + ELIGIBILITY_CHUNK_SIZE))
  }
  const answersPerChunk = await runChunkTasks(
    chunks.map((chunk) => () => jev.ask(state, chunk.map(eventEligibilityQuestion)))
  )
  const result: Record<string, number> = {}
  chunks.forEach((chunk, chunkIndex) => {
    const answers = answersPerChunk[chunkIndex]!
    for (const candidate of chunk) {
      const answer = answers[`elig.${candidate.eventId}`]
      if (!answer || typeof answer.noul !== 'number') {
        throw new JevError(`缺少 ${candidate.eventId} 的发生前提判断`)
      }
      result[candidate.eventId] = answer.noul
    }
  })
  return result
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

export async function askCandidateWeights(
  state: JevStateContext,
  jev: JevPort,
  candidates: EventDescriptor[]
): Promise<Record<string, number>> {
  if (candidates.length === 0) return {}
  assertStateSize(state)
  if (candidates.length <= MAX_OPTIONS_PER_CHOICE) {
    const question: JevQuestion = {
      id: 'weights',
      type: 'choice',
      instructions: {
        question: '在给定状态与世界下，下一段经历最可能包含哪个候选事件？'
      },
      criteria: Object.fromEntries(candidates.map((candidate) => [candidate.eventId, candidate.text]))
    }
    const answers = await jev.ask(state, [question])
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
    criteria: Object.fromEntries(group.map((candidate) => [candidate.eventId, candidate.text]))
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
