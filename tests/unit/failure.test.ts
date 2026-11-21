import { describe, expect, it } from 'vitest'
import { CallError, CallFailedError, ConfigError, withFailure } from '../../src/foundation/failure.ts'
import { createTypeSafeJudge, guardedJudge, type JudgePort } from '../../src/foundation/judge.ts'
import { createChatWriter, guardedWriter, type WriterPort } from '../../src/foundation/writer.ts'

const quick = { timeoutMs: 1000, backoffMs: 0 }

describe('调用失败处理', () => {
  it('前两次失败、第三次成功时，使用方拿到第三次的结果', async () => {
    let attempts = 0
    const value = await withFailure(async () => {
      attempts += 1
      if (attempts < 3) throw new CallError('超时', true)
      return 'ok'
    }, quick)
    expect(value).toBe('ok')
    expect(attempts).toBe(3)
  })

  it('3 次尝试都失败时报告最终失败，没有任何结果', async () => {
    let attempts = 0
    const error = await withFailure(async () => {
      attempts += 1
      throw new CallError('服务过载', true)
    }, quick).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CallFailedError)
    expect((error as CallFailedError).attempts).toBe(3)
    expect(attempts).toBe(3)
  })

  it('密钥错误这类不可重试的失败只尝试 1 次，原因里指出配置问题', async () => {
    let attempts = 0
    const error = await withFailure(async () => {
      attempts += 1
      throw new ConfigError('缺少 Jev 的密钥配置：请设置 TYPE_SAFE_API_KEY')
    }, quick).catch((e: unknown) => e)
    expect(attempts).toBe(1)
    expect((error as CallFailedError).message).toContain('TYPE_SAFE_API_KEY')
  })

  it('超过超时就中止这次尝试并重试', async () => {
    let attempts = 0
    const value = await withFailure(
      ({ signal }) => {
        attempts += 1
        if (attempts === 1) return new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
        return Promise.resolve('ok')
      },
      { timeoutMs: 20, backoffMs: 0 }
    )
    expect(value).toBe('ok')
    expect(attempts).toBe(2)
  })
})

describe('判断接口', () => {
  it('一次请求返回全部回答，只发出一次外部请求', async () => {
    let calls = 0
    const inner: JudgePort = {
      async ask(_state, questions) {
        calls += 1
        return Object.fromEntries(Object.keys(questions).map((id) => [id, { type: 'noul' as const, p: 0.5 }]))
      }
    }
    const answers = await guardedJudge(inner).ask({}, Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`q${i}`, { type: 'noul' as const, instructions: '问' }])))
    expect(Object.keys(answers)).toHaveLength(8)
    expect(calls).toBe(1)
  })

  it('缺少密钥时第一次尝试就最终失败，并指出缺哪项配置', async () => {
    const error = await guardedJudge(createTypeSafeJudge({}), { backoffMs: 0 }).ask({}, { q: { type: 'noul', instructions: '问' } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CallFailedError)
    expect((error as CallFailedError).attempts).toBe(1)
    expect((error as CallFailedError).message).toContain('TYPE_SAFE_API_KEY')
  })
})

const sse = (...lines: string[]) =>
  new Response(new ReadableStream({ start(controller) { for (const line of lines) controller.enqueue(new TextEncoder().encode(line + '\n\n')); controller.close() } }), { status: 200 })
const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`
const config = { url: 'https://llm.example', model: 'm', key: 'k' }

describe('撰写接口', () => {
  it('边生成边返回：第一段文字到达后立即交给使用方', async () => {
    const received: string[] = []
    const writer = createChatWriter(config, async () => sse(chunk('你'), chunk('好'), 'data: [DONE]'))
    const text = await writer.write({ system: 's', user: 'u' }, (delta) => received.push(delta))
    expect(received).toEqual(['你', '好'])
    expect(text).toBe('你好')
  })

  it('文字流中途断开算这次尝试失败，已收到的半截文字作废后重试', async () => {
    let attempt = 0
    const inner: WriterPort = {
      async write(_request, onChunk) {
        attempt += 1
        onChunk('半截')
        if (attempt === 1) throw new CallError('文字流中途断开', true)
        onChunk('完整')
        return '完整'
      }
    }
    const received: string[] = []
    let resets = 0
    const text = await guardedWriter(inner, { backoffMs: 0 }).write({ system: 's', user: 'u' }, { onChunk: (d) => received.push(d), onReset: () => (resets += 1) })
    expect(text).toBe('完整')
    expect(resets).toBe(1)
    expect(attempt).toBe(2)
  })

  it('没有收到 [DONE] 也没有结束标记就断开，按失败处理；密钥无效不重试', async () => {
    const broken = createChatWriter(config, async () => sse(chunk('半截')))
    await expect(broken.write({ system: 's', user: 'u' }, () => {})).rejects.toMatchObject({ retryable: true })
    let attempts = 0
    const unauthorized = createChatWriter(config, async () => {
      attempts += 1
      return new Response('no', { status: 401 })
    })
    const error = await guardedWriter(unauthorized, { backoffMs: 0 }).write({ system: 's', user: 'u' }, { onChunk: () => {}, onReset: () => {} }).catch((e: unknown) => e)
    expect(attempts).toBe(1)
    expect((error as CallFailedError).message).toContain('LLM_API_KEY')
  })
})
