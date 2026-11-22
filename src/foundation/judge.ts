// 判断接口：玩法层向外部模型提出类型化判断问题，得到带概率的回答。当前由 Jev（TypeSafe）实现。
import { APIConnectionError, APIError, TypeSafeClient } from '@typesafe-ai/sdk'
import { CallError, ConfigError, withFailure } from './failure.ts'

export type Question =
  | { type: 'noul'; instructions: string }
  | { type: 'choice'; instructions: string; options: Record<string, string> }
  /** 打分题：criteria 是由低到高的有序档位描述，回答按档位序号（从 0 起）给出概率。 */
  | { type: 'score'; instructions: string; criteria: string[] }

export type Answer =
  | { type: 'noul'; p: number }
  | { type: 'choice'; choice: string; probabilities: Record<string, number> }
  | { type: 'score'; probabilities: Record<string, number> }

export interface JudgePort {
  /** 一次请求提出全部问题；同一次请求里的问题并行作答。 */
  ask(state: unknown, questions: Record<string, Question>, signal?: AbortSignal): Promise<Record<string, Answer>>
}

export const JUDGE_TIMEOUT_MS = 5000

/** 给判断接口套上统一失败处理：重试 2 次、5 秒超时、最终失败报告“需玩家重试”。 */
export function guardedJudge(inner: JudgePort, options: { backoffMs?: number } = {}): JudgePort {
  return {
    ask: (state, questions) =>
      Object.keys(questions).length === 0
        ? Promise.resolve({})
        : withFailure(({ signal }) => inner.ask(state, questions, signal), { timeoutMs: JUDGE_TIMEOUT_MS, backoffMs: options.backoffMs })
  }
}

export interface JudgeConfig {
  url?: string
  model?: string
  key?: string
}

export function createTypeSafeJudge(config: JudgeConfig): JudgePort {
  let client: TypeSafeClient | undefined
  return {
    async ask(state, questions, signal) {
      if (!config.key) throw new ConfigError('缺少 Jev 的密钥配置：请设置 TYPE_SAFE_API_KEY')
      client ??= new TypeSafeClient({
        apiKey: config.key,
        baseURL: config.url,
        defaultModel: config.model ?? 'jev-latest',
        retry: { maxRetries: 0 },
        timeout: 30_000,
        logLevel: 'off'
      })
      const request = Object.fromEntries(
        Object.entries(questions).map(([id, q]) => [
          id,
          q.type === 'noul'
            ? { type: 'noul' as const, instructions: q.instructions }
            : q.type === 'score'
              ? { type: 'score' as const, instructions: q.instructions, criteria: q.criteria as unknown as [string, string, ...string[]] }
              : { type: 'choice' as const, instructions: q.instructions, criteria: q.options }
        ])
      )
      let response
      try {
        response = await client.systemOne({ state: state as never, questions: request }, { signal })
      } catch (error) {
        throw classify(error)
      }
      const answers: Record<string, Answer> = {}
      for (const [id, q] of Object.entries(questions)) {
        const answer = (response.answers as Record<string, unknown>)[id] as { noul?: number; choice?: string; probabilities?: Record<string, number> } | undefined
        if (q.type === 'noul') {
          if (typeof answer?.noul !== 'number') throw new CallError(`Jev 没有返回问题 ${id} 的回答`, false)
          answers[id] = { type: 'noul', p: answer.noul }
        } else if (q.type === 'score') {
          if (!answer?.probabilities || Object.keys(answer.probabilities).length === 0) throw new CallError(`Jev 没有返回问题 ${id} 的各档概率`, false)
          answers[id] = { type: 'score', probabilities: answer.probabilities }
        } else {
          if (typeof answer?.choice !== 'string' || !(answer.choice in q.options)) throw new CallError(`Jev 返回了无效的选项（问题 ${id}）`, false)
          answers[id] = { type: 'choice', choice: answer.choice, probabilities: answer.probabilities ?? {} }
        }
      }
      return answers
    }
  }
}

function classify(error: unknown): CallError {
  if (error instanceof APIConnectionError) return new CallError(`Jev 连接失败：${error.message}`, true)
  if (error instanceof APIError) {
    const status = (error as { status?: number }).status ?? 0
    const retryable = status === 408 || status === 429 || status >= 500
    const hint = status === 401 || status === 403 ? '（请检查 TYPE_SAFE_API_KEY 配置）' : ''
    return new CallError(`Jev 请求失败（${status}）${hint}`, retryable)
  }
  if (error instanceof Error && error.name === 'AbortError') return new CallError('Jev 请求被中止', true)
  return new CallError(`Jev 请求异常：${error instanceof Error ? error.message : String(error)}`, true)
}
