import type { ProviderConfig } from '../server/config.ts'
import { LlmError } from './ports.ts'
import type { LlmPort } from './ports.ts'

interface ChatResponse {
  choices?: { message?: { content?: unknown } }[]
}

export class ChatCompletionsLlm implements LlmPort {
  private readonly config: ProviderConfig
  private readonly fetchFn: typeof fetch

  constructor(config: ProviderConfig, fetchFn: typeof fetch = fetch) {
    this.config = config
    this.fetchFn = fetchFn
  }

  async completeJson(system: string, user: unknown): Promise<unknown> {
    let raw: ChatResponse
    try {
      const response = await this.fetchFn(this.config.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.key}`
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: JSON.stringify(user) }
          ],
          response_format: { type: 'json_object' }
        })
      })
      if (!response.ok) {
        throw new LlmError(`LLM 请求失败（${response.status}）`)
      }
      raw = (await response.json()) as ChatResponse
    } catch (error) {
      if (error instanceof LlmError) throw error
      throw new LlmError(`LLM 请求异常：${String(error)}`)
    }
    const content = raw.choices?.[0]?.message?.content
    if (typeof content !== 'string') {
      throw new LlmError('LLM 响应缺少文本内容')
    }
    try {
      const parsed: unknown = JSON.parse(content)
      if (!parsed || typeof parsed !== 'object') {
        throw new LlmError('LLM 返回的 JSON 不是对象')
      }
      return parsed
    } catch (error) {
      if (error instanceof LlmError) throw error
      throw new LlmError('LLM 返回的内容无法解析为 JSON')
    }
  }
}
