import type { Answer, JudgePort, Question } from '../../src/foundation/judge.ts'
import type { SafeWriter, WriteRequest } from '../../src/foundation/writer.ts'
import { changeProps, newState, parseCatalog, type Catalog, type RemakeEvent, type RemakeTalent } from '../../src/gameplay/catalog.ts'
import { LIFE_VERSION, type LifeRecord } from '../../src/gameplay/model.ts'
import type { Traits } from '../../src/shared/types.ts'

export const noul = (p: number): Answer => ({ type: 'noul', p })
export const choice = (value: string): Answer => ({ type: 'choice', choice: value, probabilities: { [value]: 1 } })

/** 用简单描述搭一个小事件库：events 的 text 之外字段可选，ages 为按优先级分层的 [事件 id, 权重]。 */
export function makeCatalog(events: Record<number, Partial<RemakeEvent> & { text: string }>, ages: Record<number, [number, number][][]>, talents: Record<number, RemakeTalent> = {}): Catalog {
  return parseCatalog({
    events: Object.fromEntries(Object.entries(events).map(([id, event]) => [id, { grade: 0, ...event }])),
    talents,
    ages: Object.fromEntries(Object.entries(ages).map(([age, levels]) => [age, levels]))
  })
}

export const ZERO_TRAITS: Traits = { ambition: 0, adventure: 0, loyalty: 0, discipline: 0, rebellion: 0 }

/** 直接搭一局人生：lastAge 是上一轮已经过完的年龄（-1 表示还没开始）。 */
export function makeLife(catalog: Catalog, options: { lastAge?: number; traits?: Partial<Traits>; props?: Partial<Record<'charm' | 'intelligence' | 'strength' | 'money' | 'spirit', number>>; seed?: string } = {}): LifeRecord {
  const props = { charm: 5, intelligence: 5, strength: 5, money: 5, spirit: 5, ...options.props }
  const state = newState(props, [])
  changeProps(state, { age: (options.lastAge ?? -1) + 1 })
  return {
    version: LIFE_VERSION,
    id: 'a'.repeat(24),
    seed: options.seed ?? '0123456789abcdef',
    createdAt: '2026-01-01T00:00:00.000Z',
    start: { picked: [], talents: [], allocation: { charm: 5, intelligence: 5, strength: 5, money: 5 }, traits: { ...ZERO_TRAITS, ...options.traits }, traitCap: 0 },
    state,
    history: [],
    pushes: [],
    fate: null,
    ended: false
  }
}

export interface FakeJudge extends JudgePort {
  calls: { state: unknown; questions: Record<string, Question> }[]
}

export function fakeJudge(answer: (state: unknown, questions: Record<string, Question>) => Record<string, Answer>): FakeJudge {
  const calls: FakeJudge['calls'] = []
  return {
    calls,
    async ask(state, questions) {
      calls.push({ state, questions })
      return answer(state, questions)
    }
  }
}

export interface FakeWriter extends SafeWriter {
  requests: WriteRequest[]
}

export function fakeWriter(text = '这一年发生了一件事。'): FakeWriter {
  const requests: WriteRequest[] = []
  return {
    requests,
    async write(request, { onChunk }) {
      requests.push(request)
      for (const ch of text) onChunk(ch)
      return text
    }
  }
}

export const noWriter: SafeWriter = {
  async write() {
    throw new Error('这一年不应该调用 LLM')
  }
}

/** 推一把那一轮 Jev 的回答；候选相关的问题只在存在时回答。 */
export function pushAnswers(questions: Record<string, Question>, overrides: Record<string, Answer> = {}): Record<string, Answer> {
  const base: Record<string, Answer> = {
    difficulty: choice('hard'),
    attr: choice('intelligence'),
    trait: choice('discipline'),
    direction: choice('positive'),
    success_event: choice('c0'),
    fail_event: choice('c0'),
    success_fit: noul(0.9),
    fail_fit: noul(0.9)
  }
  return Object.fromEntries(Object.keys(questions).map((id) => [id, overrides[id] ?? base[id] ?? noul(0)]))
}

/** 写完新事件后 Jev 的回答：属性变化档位与是否致死。 */
export function effectAnswers(questions: Record<string, Question>, values: Record<string, string> = {}, dead = 0.1): Record<string, Answer> {
  return Object.fromEntries(Object.keys(questions).map((id) => [id, id === 'dead' ? noul(dead) : choice(values[id] ?? '0')]))
}

/** 每次撰写都失败的撰写接口。 */
export function noExtraWriter(error: Error): SafeWriter {
  return {
    async write() {
      throw error
    }
  }
}
