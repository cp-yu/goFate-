import type { Answer, JudgePort, Question } from '../../src/foundation/judge.ts'
import type { SafeWriter, WriteRequest } from '../../src/foundation/writer.ts'
import { changeProps, newState, parseCatalog, type Catalog, type RemakeEvent, type RemakeTalent } from '../../src/gameplay/catalog.ts'
import { LIFE_VERSION, type LifeRecord, type PoolEvent } from '../../src/gameplay/model.ts'
import { ATTRS, type Entry, type PushRecord, type Traits } from '../../src/shared/types.ts'

export const noul = (p: number): Answer => ({ type: 'noul', p })
export const score = (levels: number[]): Answer => ({ type: 'score', probabilities: Object.fromEntries(levels.map((p, i) => [String(i), p])) })
/** 打分题全部落在第 index 级（0～6） */
export const level = (index: number): Answer => score(Array.from({ length: 7 }, (_, i) => (i === index ? 1 : 0)))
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
export function makeLife(
  catalog: Catalog,
  options: {
    lastAge?: number
    traits?: Partial<Traits>
    props?: Partial<Record<'charm' | 'intelligence' | 'strength' | 'money' | 'spirit', number>>
    seed?: string
    goal?: { text: string; age: number }
    pool?: PoolEvent[]
    pushes?: PushRecord[]
    history?: Entry[]
  } = {}
): LifeRecord {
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
    history: options.history ?? [],
    pushes: options.pushes ?? [],
    goal: options.goal ?? null,
    pool: options.pool ?? [],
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

/** 脚本化的 Jev：按问题的 id 回答，没有特别设定的问题给出平常的回答。 */
export interface Script {
  /** 候选事件（p*、q*）“合理并符合走向”的概率，默认 0.9；参数是问题的 id 和问题文字 */
  plausible?: (id: string, instructions: string) => number
  due?: number
  gone?: number
  score?: Answer
  kind?: 'now' | 'goal'
  effects?: Record<string, string>
  dead?: number
}

export function scripted(script: Script = {}): FakeJudge {
  return fakeJudge((_state, questions) =>
    Object.fromEntries(
      Object.entries(questions).map(([id, question]): [string, Answer] => {
        if (id === 'dead') return [id, noul(script.dead ?? 0.1)]
        if ((ATTRS as readonly string[]).includes(id)) return [id, choice(script.effects?.[id] ?? '0')]
        if (id === 'score') return [id, script.score ?? level(3)]
        if (id === 'kind') return [id, choice(script.kind ?? 'now')]
        if (id === 'due') return [id, noul(script.due ?? 0)]
        if (id === 'gone') return [id, noul(script.gone ?? 0)]
        return [id, noul(script.plausible?.(id, question.instructions) ?? 0.9)]
      })
    )
  )
}

/** 一个已经发生的经历，用来搭历史。 */
export const entry = (age: number, text: string, over: Partial<Entry> = {}): Entry => ({ age, lines: [text], source: 'catalog', talents: [], ...over })

/** 每次撰写都失败的撰写接口。 */
export function noExtraWriter(error: Error): SafeWriter {
  return {
    async write() {
      throw error
    }
  }
}
