import { describe, expect, it, vi } from 'vitest'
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

describe('契约规定的超时', () => {
  it('判断接口 5 秒无响应才算超时：4.9 秒仍在等，5 秒中止并重试，三次都超时则最终失败', async () => {
    vi.useFakeTimers()
    try {
      let attempts = 0
      const inner: JudgePort = {
        ask: (_state, _questions, signal) => {
          attempts += 1
          return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
        }
      }
      const result = guardedJudge(inner, { backoffMs: 0 }).ask({}, { q: { type: 'noul', instructions: '问' } }).catch((e: unknown) => e)
      await vi.advanceTimersByTimeAsync(4900)
      expect(attempts).toBe(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(attempts).toBe(2)
      await vi.advanceTimersByTimeAsync(10_000)
      const error = await result
      expect(attempts).toBe(3)
      expect(error).toBeInstanceOf(CallFailedError)
      expect((error as CallFailedError).message).toContain('5 秒')
    } finally {
      vi.useRealTimers()
    }
  })

  it('撰写接口 10 秒内没有第一段文字才算超时；收到第一段后，流持续再久也不会被中止', async () => {
    vi.useFakeTimers()
    try {
      let aborted = false
      let attempts = 0
      const slowStart: WriterPort = {
        write: (_request, _onChunk, signal) => {
          attempts += 1
          return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
        }
      }
      const first = guardedWriter(slowStart, { backoffMs: 0 }).write({ system: 's', user: 'u' }, { onChunk: () => {}, onReset: () => {} }).catch((e: unknown) => e)
      await vi.advanceTimersByTimeAsync(9900)
      expect(attempts).toBe(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(attempts).toBe(2)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(((await first) as CallFailedError).message).toContain('10 秒')

      const slowStream: WriterPort = {
        write: (_request, onChunk, signal) =>
          new Promise((resolve) => {
            signal?.addEventListener('abort', () => (aborted = true))
            onChunk('开头')
            setTimeout(() => resolve('开头结尾'), 60_000)
          })
      }
      const second = guardedWriter(slowStream, { backoffMs: 0 }).write({ system: 's', user: 'u' }, { onChunk: () => {}, onReset: () => {} })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await second).toBe('开头结尾')
      expect(aborted).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('外部取消', () => {
  it('取消后立即以“已取消”最终失败，不再重试', async () => {
    const controller = new AbortController()
    let attempts = 0
    const result = withFailure(
      ({ signal }) => {
        attempts += 1
        return new Promise<string>((_, reject) => signal.addEventListener('abort', () => reject(new CallError('连接中断', true))))
      },
      { timeoutMs: 1000, backoffMs: 0, signal: controller.signal }
    ).catch((e: unknown) => e)
    controller.abort()
    const error = await result
    expect(error).toBeInstanceOf(CallFailedError)
    expect((error as CallFailedError).message).toBe('已取消')
    expect(attempts).toBe(1)
  })

  it('撰写接口：取消传给进行中的请求，收到第一段之后也能取消', async () => {
    const controller = new AbortController()
    const inner: WriterPort = {
      write: (_request, onChunk, signal) =>
        new Promise((_, reject) => {
          onChunk('开头')
          signal?.addEventListener('abort', () => reject(new CallError('中断', true)))
        })
    }
    const result = guardedWriter(inner, { backoffMs: 0 }).write({ system: 's', user: 'u' }, { onChunk: () => {}, onReset: () => {}, signal: controller.signal }).catch((e: unknown) => e)
    controller.abort()
    expect((await result as CallFailedError).message).toBe('已取消')
  })
})

describe('LLM 地址', () => {
  it('只写域名或以 /v1 结尾的基础地址，都补全为 chat/completions；完整地址原样使用', async () => {
    const urls: string[] = []
    for (const url of ['https://llm.example', 'https://llm.example/v1', 'https://llm.example/v1/', 'https://llm.example/v1/chat/completions']) {
      await createChatWriter({ ...config, url }, async (input) => {
        urls.push(String(input))
        return sse(chunk('好'), 'data: [DONE]')
      }).write({ system: 's', user: 'u' }, () => {})
    }
    expect(urls).toEqual(Array(4).fill('https://llm.example/v1/chat/completions'))
  })
})
