import type { ProviderConfig } from '../server/config.ts'
import type { JevAnswer, JevPort, JevQuestion } from './ports.ts'
import { JevError } from './ports.ts'

const MAX_OPTIONS_PER_CHOICE = 255

// choice 分布允许的归一误差：模型对大量选项（上限 255）取整必然产生漂移，
// 0.001 会把正常取整误判为垃圾；下游抽样按相对权重归一，此门仅拦截整体失真的分布。
const PROBABILITY_TOLERANCE = 0.05

// 瞬态失败（网络抖动/429/5xx）重试：供应商连接不稳定不应直接杀死整轮模拟。
// 非瞬态 4xx 与答案校验错误不重试（确定性失败，重试无意义）。
const JEV_REQUEST_ATTEMPTS = 2
const JEV_RETRY_BACKOFF_MS = 500

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

interface RawResponse {
  model?: unknown
  answers?: unknown
}

export function resolveEndpoint(url: string, defaultPath: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.pathname === '/' || parsed.pathname === '') {
      return `${parsed.origin}${defaultPath}`
    }
    return url
  } catch {
    return url
  }
}

export class TypeSafeJev implements JevPort {
  private readonly config: ProviderConfig
  private readonly fetchFn: typeof fetch

  constructor(config: ProviderConfig, fetchFn: typeof fetch = fetch) {
    this.config = config
    this.fetchFn = fetchFn
  }

  async ask(state: unknown, questions: JevQuestion[]): Promise<Record<string, JevAnswer>> {
    if (questions.length === 0) return {}
    const payload = JSON.stringify({ state, model: this.config.model, questions: Object.fromEntries(questions.map((question) => [question.id, {
      type: question.type,
      instructions: question.instructions,
      criteria: question.criteria
    }])) })
    let lastFailure = new JevError('TypeSafe 请求未发出')
    for (let attempt = 0; attempt <= JEV_REQUEST_ATTEMPTS; attempt += 1) {
      if (attempt > 0) await sleep(JEV_RETRY_BACKOFF_MS * attempt)
      try {
        const response = await this.fetchFn(resolveEndpoint(this.config.url, '/v1/systemone'), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.config.key}`
          },
          body: payload
        })
        if (!response.ok) {
          if (!isTransientStatus(response.status)) {
            throw new JevError(`TypeSafe 请求失败（${response.status}）`)
          }
          lastFailure = new JevError(`TypeSafe 请求失败（${response.status}）`)
          continue
        }
        const raw = (await response.json()) as RawResponse
        return validateAnswers(raw, questions)
      } catch (error) {
        if (error instanceof JevError) throw error
        lastFailure = new JevError(`TypeSafe 请求异常：${String(error)}`)
      }
    }
    throw lastFailure
  }
}

function validateAnswers(raw: RawResponse, questions: JevQuestion[]): Record<string, JevAnswer> {
  if (!raw || typeof raw !== 'object' || !raw.answers || typeof raw.answers !== 'object') {
    throw new JevError('TypeSafe 响应缺少 answers')
  }
  const answers = raw.answers as Record<string, unknown>
  const result: Record<string, JevAnswer> = {}
  for (const question of questions) {
    const answer = answers[question.id]
    if (!answer || typeof answer !== 'object') {
      throw new JevError(`问题 ${question.id} 没有返回答案`)
    }
    const typed = answer as JevAnswer
    if (typed.type !== question.type) {
      throw new JevError(`问题 ${question.id} 的答案类型不匹配`)
    }
    if (question.type === 'noul') {
      if (typeof typed.noul !== 'number' || !Number.isFinite(typed.noul) || typed.noul < 0 || typed.noul > 1) {
        throw new JevError(`问题 ${question.id} 的 noul 值不合法`)
      }
    }
    if (question.type === 'choice') {
      if (typeof typed.choice !== 'string' || !typed.probabilities || typeof typed.probabilities !== 'object') {
        throw new JevError(`问题 ${question.id} 缺少 choice 或概率分布`)
      }
      const criteriaKeys = Object.keys((question.criteria ?? {}) as Record<string, unknown>)
      for (const key of criteriaKeys) {
        if (typeof typed.probabilities[key] !== 'number') {
          throw new JevError(`问题 ${question.id} 的概率缺少选项 ${key}`)
        }
      }
      const total = Object.values(typed.probabilities).reduce((sum, value) => sum + value, 0)
      if (Math.abs(total - 1) > PROBABILITY_TOLERANCE) {
        throw new JevError(`问题 ${question.id} 的概率分布不归一`)
      }
    }
    if (question.type === 'score') {
      if (typeof typed.score !== 'number' || !Number.isFinite(typed.score)) {
        throw new JevError(`问题 ${question.id} 缺少 score`)
      }
      const levels = Array.isArray(question.criteria) ? question.criteria.length : 0
      if (levels > 0 && (typed.score < 0 || typed.score > levels - 1)) {
        throw new JevError(`问题 ${question.id} 的 score 超出等级范围`)
      }
    }
    result[question.id] = typed
  }
  return result
}

export { MAX_OPTIONS_PER_CHOICE }
