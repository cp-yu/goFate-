// 撰写接口：玩法层请求生成文字，边生成边返回。当前由 OpenAI Chat Completions 兼容端点实现。
import { CallError, ConfigError, withFailure } from './failure.ts'

export interface WriteRequest {
  system: string
  user: string
}

export interface WriterPort {
  /** 逐段回调文字，结束时返回完整文字。 */
  write(request: WriteRequest, onChunk: (delta: string) => void, signal?: AbortSignal): Promise<string>
}

/** 玩法层使用的撰写接口：失败处理已内置；一次尝试失败重试前会先通知 onReset，使用方应清掉已收到的半截文字。 */
export interface SafeWriter {
  write(request: WriteRequest, handlers: { onChunk(delta: string): void; onReset(): void; signal?: AbortSignal }): Promise<string>
}

export const WRITER_FIRST_CHUNK_TIMEOUT_MS = 10_000

/**
 * 给撰写接口套上统一失败处理：每次尝试 10 秒内必须收到第一段文字；
 * 失败的尝试收到的半截文字作废（onReset），再重试。
 */
export function guardedWriter(inner: WriterPort, options: { backoffMs?: number } = {}): SafeWriter {
  return {
    write: (request, { onChunk, onReset, signal: external }) =>
      withFailure(
        ({ signal, progress }) => {
          let first = true
          return inner.write(
            request,
            (delta) => {
              if (first) {
                first = false
                progress()
              }
              onChunk(delta)
            },
            signal
          )
        },
        { timeoutMs: WRITER_FIRST_CHUNK_TIMEOUT_MS, backoffMs: options.backoffMs, onRetry: onReset, signal: external }
      )
  }
}

export interface WriterConfig {
  url?: string
  model?: string
  key?: string
}

function endpoint(url: string): string {
  const parsed = new URL(url)
  const path = parsed.pathname.replace(/\/+$/, '')
  if (path === '' || path === '/v1') return `${parsed.origin}/v1/chat/completions`
  return url
}

export function createChatWriter(config: WriterConfig, fetchFn: typeof fetch = fetch): WriterPort {
  return {
    async write(request, onChunk, signal) {
      if (!config.key || !config.url || !config.model) {
        const missing = [!config.url && 'LLM_BASE_URL', !config.model && 'LLM_MODEL', !config.key && 'LLM_API_KEY'].filter(Boolean).join('、')
        throw new ConfigError(`缺少 LLM 配置：请设置 ${missing}`)
      }
      let response: Response
      try {
        response = await fetchFn(endpoint(config.url), {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${config.key}` },
          body: JSON.stringify({
            model: config.model,
            stream: true,
            messages: [
              { role: 'system', content: request.system },
              { role: 'user', content: request.user }
            ]
          }),
          signal
        })
      } catch (error) {
        throw new CallError(`LLM 连接失败：${error instanceof Error ? error.message : String(error)}`, true)
      }
      if (!response.ok || !response.body) {
        const status = response.status
        const hint = status === 401 || status === 403 ? '（请检查 LLM_API_KEY 配置）' : ''
        throw new CallError(`LLM 请求失败（${status}）${hint}`, status === 408 || status === 429 || status >= 500)
      }
      return readStream(response.body, onChunk)
    }
  }
}

async function readStream(body: ReadableStream<Uint8Array>, onChunk: (delta: string) => void): Promise<string> {
  const decoder = new TextDecoder()
  const reader = body.getReader()
  let buffer = ''
  let text = ''
  let done = false
  let finished = false
  const handle = (line: string) => {
    if (!line.startsWith('data:')) return
    const payload = line.slice(5).trim()
    if (payload === '[DONE]') {
      done = true
      return
    }
    try {
      const choice = (JSON.parse(payload) as { choices?: { delta?: { content?: string }; finish_reason?: string | null }[] }).choices?.[0]
      if (choice?.finish_reason) finished = true
      const delta = choice?.delta?.content
      if (delta) {
        text += delta
        onChunk(delta)
      }
    } catch {
      // 忽略无法解析的保活行
    }
  }
  try {
    while (!done) {
      const { value, done: eof } = await reader.read()
      if (eof) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) handle(line.trim())
    }
    if (buffer.trim()) handle(buffer.trim())
  } catch (error) {
    throw new CallError(`LLM 文字流中断：${error instanceof Error ? error.message : String(error)}`, true)
  }
  if (text === '') throw new CallError('LLM 没有返回任何文字', true)
  if (!done && !finished) throw new CallError('LLM 文字流中途断开', true)
  return text
}
