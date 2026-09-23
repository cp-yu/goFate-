import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { JevAnswer, JevPort, JevQuestion, LlmPort } from '../../src/ai/ports.ts'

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
    derivedEvents: { text: string; conflictKeys: string[] }[]
    newNpcs: { name: string; age: number }[]
  }> = {}
): Record<string, unknown> {
  return {
    currentEvent: overrides.currentEvent ?? null,
    narrative: overrides.narrative ?? '这段时间的生活继续着。',
    effects: overrides.effects ?? [],
    derivedEvents: overrides.derivedEvents ?? [],
    newNpcs: overrides.newNpcs ?? []
  }
}
