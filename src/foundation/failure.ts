// 调用失败处理：所有外部调用共用的重试、超时与最终失败规则。

/** 适配器抛出的单次尝试失败；retryable 表示这次失败值得自动重试。 */
export class CallError extends Error {
  readonly retryable: boolean
  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'CallError'
    this.retryable = retryable
  }
}

/** 缺少必需配置：不重试，原因里指出缺什么。 */
export class ConfigError extends CallError {
  constructor(message: string) {
    super(message, false)
    this.name = 'ConfigError'
  }
}

/** 最终失败：向使用方报告“需玩家重试”。 */
export class CallFailedError extends Error {
  readonly attempts: number
  constructor(reason: string, attempts: number) {
    super(reason)
    this.name = 'CallFailedError'
    this.attempts = attempts
  }
}

export interface AttemptContext {
  signal: AbortSignal
  /** 收到第一段内容时调用，之后不再按超时中止（流式撰写用）。 */
  progress(): void
}

export interface FailureOptions {
  timeoutMs: number
  /** 首次尝试之外最多再重试几次，默认 2。 */
  retries?: number
  backoffMs?: number
  /** 外部取消：取消后立即以“已取消”最终失败，不再重试。 */
  signal?: AbortSignal
  /** 一次尝试失败、即将重试之前调用（例如让界面清掉已收到的半截文字）。 */
  onRetry?: () => void
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function withFailure<T>(run: (ctx: AttemptContext) => Promise<T>, options: FailureOptions): Promise<T> {
  const retries = options.retries ?? 2
  for (let attempt = 0; ; attempt += 1) {
    if (options.signal?.aborted) throw new CallFailedError('已取消', attempt)
    const controller = new AbortController()
    const cancel = () => controller.abort()
    options.signal?.addEventListener('abort', cancel, { once: true })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, options.timeoutMs)
    try {
      return await run({ signal: controller.signal, progress: () => clearTimeout(timer) })
    } catch (error) {
      if (options.signal?.aborted) throw new CallFailedError('已取消', attempt + 1)
      const retryable = timedOut || (error instanceof CallError && error.retryable)
      const reason = timedOut ? `请求超时（${options.timeoutMs / 1000} 秒）` : error instanceof Error ? error.message : String(error)
      if (!retryable || attempt >= retries) throw new CallFailedError(reason, attempt + 1)
    } finally {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', cancel)
    }
    options.onRetry?.()
    await sleep((options.backoffMs ?? 300) * (attempt + 1))
  }
}
