import { createLifeDocument } from '../../src/game/creation.ts'
import type { RandomSource } from '../../src/game/random.ts'
import type { JevPort, LlmPort } from '../../src/ai/ports.ts'
import type { EventDescriptor, EventPools, RuleConfig, SaveDocument } from '../../src/shared/types.ts'
import type { RoundEnvironment } from '../../src/game/round.ts'
import { sampleRules, sampleSeed } from './samples.ts'
import { deterministicIdGen } from './fixtures.ts'

export type { EventDescriptor }
export type { RoundEnvironment }
export type { RuleConfig }
export type JevAnswerLike = {
  type: 'choice' | 'noul' | 'score'
  choice?: string
  probabilities?: Record<string, number>
  noul?: number
  score?: number
  confidence?: number
}

export function roundDocument(events: EventDescriptor[]): SaveDocument {
  return createLifeDocument({
    config: sampleSeed,
    rules: sampleRules,
    events,
    idGen: deterministicIdGen('doc')
  })
}

export interface RoundEnvOptions {
  jev: JevPort
  llm?: LlmPort
  random: RandomSource
  rules?: RuleConfig
  eventPools?: EventPools
}

export function makeRoundEnvironment(
  initial: SaveDocument,
  options: RoundEnvOptions
): { env: RoundEnvironment; current: () => SaveDocument } {
  let current = initial
  const env: RoundEnvironment = {
    rules: options.rules ?? sampleRules,
    eventPools: options.eventPools,
    jev: options.jev,
    llm:
      options.llm ??
      ({
        completeJson: () => Promise.reject(new Error('该测试未提供 LLM 替身'))
      } as LlmPort),
    random: options.random,
    idGen: deterministicIdGen('n'),
    now: () => new Date('2031-01-01T00:00:00.000Z'),
    persist: async (mutator) => {
      current = mutator(current)
      return current
    }
  }
  return { env, current: () => current }
}
