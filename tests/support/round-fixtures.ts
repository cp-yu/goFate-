import { createLifeDocument } from '../../src/game/creation.ts'
import type { RandomSource } from '../../src/game/random.ts'
import type { JevPort, LlmPort } from '../../src/ai/ports.ts'
import type { EventDescriptor, EventPools, EventStaticData, RuleConfig, SaveDocument } from '../../src/shared/types.ts'
import type { RoundEnvironment } from '../../src/game/round.ts'
import { sampleBirth, sampleRules, staticData, testLabels } from './samples.ts'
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

export type EventInput = Omit<EventDescriptor, keyof EventStaticData> & Partial<EventStaticData>

/** 未声明静态数据的测试事件补齐完整默认画像（叶子标签 social、六轴不限、零效果） */
export function withStatic(event: EventInput): EventDescriptor {
  return { ...staticData(), ...event }
}

export function roundDocument(events: EventInput[]): SaveDocument {
  const document = createLifeDocument({
    config: sampleBirth,
    rules: sampleRules,
    events: events.map(withStatic),
    labels: testLabels,
    idGen: deterministicIdGen('doc')
  })
  // 提升到介入期（与旧 Seed 开局等价的测试语境）：9 岁起可介入
  const node = document.nodes[0]!
  node.gameTimeYears = 24
  node.snapshot.protagonist.age = 24
  return document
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
): { env: RoundEnvironment; current: () => SaveDocument; setCurrent: (next: SaveDocument) => void } {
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
  return { env, current: () => current, setCurrent: (next) => { current = next } }
}
