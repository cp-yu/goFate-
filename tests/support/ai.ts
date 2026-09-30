import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { JevAnswer, JevPort, JevQuestion, LlmPort } from '../../src/ai/ports.ts'
import { staticData } from './samples.ts'

export interface RecordedJevRequest {
  state: unknown
  questions: JevQuestion[]
}

export class FakeJev implements JevPort {
  readonly requests: RecordedJevRequest[] = []

  constructor(
    private readonly handler: (
      state: unknown,
      questions: JevQuestion[],
      requestIndex: number
    ) => Record<string, JevAnswer> | Promise<Record<string, JevAnswer>>
  ) {}

  async ask(state: unknown, questions: JevQuestion[]): Promise<Record<string, JevAnswer>> {
    this.requests.push({ state, questions })
    const answer = await this.handler(state, questions, this.requests.length - 1)
    if (answer === null || answer === undefined) {
      throw new Error('FakeJev 没有为该请求准备答案')
    }
    return answer
  }

}

export class FakeLlm implements LlmPort {
  readonly requests: { system: string; user: unknown }[] = []

  constructor(
    private readonly handler: (
      request: { system: string; user: unknown },
      requestIndex: number
    ) => unknown | Promise<unknown>
  ) {}

  async completeJson(system: string, user: unknown): Promise<unknown> {
    const request = { system, user }
    this.requests.push(request)
    return await this.handler(request, this.requests.length - 1)
  }
}

export interface TypeSafeFakeOptions {
  respond: (body: { state: unknown; model: unknown; questions: Record<string, { type: string }> }) => {
    status?: number
    payload?: unknown
  }
}

export async function startTypeSafeFake(
  options: TypeSafeFakeOptions
): Promise<{ url: string; requests: unknown[]; close: () => Promise<void> }> {
  const requests: unknown[] = []
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk as Buffer))
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
      requests.push(body)
      const result = options.respond(body)
      const payload = JSON.stringify(result.payload ?? {})
      response.writeHead(result.status ?? 200, { 'content-type': 'application/json' })
      response.end(payload)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}/v1/systemone`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve()))
  }
}

export function choiceAnswer(choice: string, probabilities: Record<string, number>, confidence = 0.9): JevAnswer {
  return { type: 'choice', choice, probabilities, confidence }
}

export function noulAnswer(noul: number): JevAnswer {
  return { type: 'noul', noul }
}

export function scoreAnswer(score: number, levelCount: number): JevAnswer {
  const probabilities: Record<string, number> = {}
  for (let index = 0; index < levelCount; index += 1) {
    probabilities[String(index)] = index === Math.round(score) ? 1 : 0
  }
  return { type: 'score', score, probabilities, confidence: 0.9, legend: {} }
}

export function generationResult(
  overrides: Partial<{
    currentEvent: { text: string; conflictKeys: string[] } | null
    narrative: string
    effects: { category: 'resource' | 'relationship' | 'fact'; target?: string; description: string }[]
    derivedEvents: Record<string, unknown>[]
    newLabels: { id: string; name: string; parentId: string | null }[]
    newNpcs: { name: string; age: number }[]
  }> = {}
): Record<string, unknown> {
  return {
    currentEvent: overrides.currentEvent ?? null,
    narrative: overrides.narrative ?? '这段时间的生活继续着。',
    effects: overrides.effects ?? [],
    derivedEvents: overrides.derivedEvents ?? [],
    newLabels: overrides.newLabels ?? [],
    newNpcs: overrides.newNpcs ?? []
  }
}

type Pick = string | ((optionIds: string[]) => string)

export interface TwoStageOptions {
  p?: number
  score?: number
  world?: string
  autonomous?: Pick
  success?: Pick
  failure?: Pick
  derived?: boolean
  worldGeneration?: boolean
}

function pickFrom(pick: Pick | undefined, fallback: string, optionIds: string[]): string {
  if (pick === undefined) return fallback
  return typeof pick === 'function' ? pick(optionIds) : pick
}

function choiceOver(choice: string, optionIds: string[]): JevAnswer {
  return choiceAnswer(choice, Object.fromEntries(optionIds.map((id) => [id, id === choice ? 1 : 0])))
}

/** 两阶段 Jev 答题器：画像轴答 score，标签取第一项，其余按选项作答 */
export function twoStageHandler(options: TwoStageOptions = {}) {
  return (_state: unknown, questions: JevQuestion[]): Record<string, JevAnswer> => {
    const result: Record<string, JevAnswer> = {}
    for (const question of questions) {
      const optionIds = Object.keys((question.criteria ?? {}) as Record<string, unknown>)
      if (question.type === 'score') result[question.id] = scoreAnswer(options.score ?? 5, 10)
      else if (question.id.endsWith('.label')) result[question.id] = choiceOver(optionIds[0]!, optionIds)
      else if (question.id === 'success') result[question.id] = noulAnswer(options.p ?? 0.5)
      else if (question.id === 'world') result[question.id] = choiceOver(options.world ?? 'stay', optionIds)
      else if (question.id === 'pick.autonomous') result[question.id] = choiceOver(pickFrom(options.autonomous, 'no_event', optionIds), optionIds)
      else if (question.id === 'match.success') result[question.id] = choiceOver(pickFrom(options.success, 'no_match', optionIds), optionIds)
      else if (question.id === 'match.failure') result[question.id] = choiceOver(pickFrom(options.failure, 'no_match', optionIds), optionIds)
      else if (question.id === 'needsDerivedEvents') result[question.id] = noulAnswer(options.derived ? 1 : 0)
      else if (question.id === 'needsWorldGeneration') result[question.id] = noulAnswer(options.worldGeneration ? 1 : 0)
    }
    return result
  }
}

export function twoStageJev(options: TwoStageOptions = {}): FakeJev {
  return new FakeJev(twoStageHandler(options))
}

/** 带完整静态数据的衍生事件草稿 */
export function derivedDraft(text: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { text, conflictKeys: [], relatedCharacters: [], cause: '本轮经历埋下的伏笔', conditions: [], ...staticData(), ...extra }
}
