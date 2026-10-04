import { describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ChatCompletionsLlm } from '../src/ai/llm.ts'
import { parseGenerationResult } from '../src/ai/prompts.ts'
import { FakeLlm } from './support/ai.ts'

interface JsonServer {
  url: string
  close(): Promise<void>
}

async function createJsonServer(
  handler: (
    body: Record<string, unknown>,
    headers: Record<string, string>
  ) => Promise<{ status?: number; payload: unknown }> | { status?: number; payload: unknown }
 ): Promise<JsonServer> {
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk as Buffer))
    request.on('end', () => {
      void (async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        const headers = Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key, String(value)]))
        const result = await handler(body, headers)
        response.writeHead(result.status ?? 200, { 'content-type': 'application/json' })
        response.end(JSON.stringify(result.payload))
      })()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}/chat/completions`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
      })
  }
}

describe('LLM 适配器', () => {
  it('发送 Chat Completions 请求并解析 JSON 内容', async () => {
    const seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
    const server = await createJsonServer(async (body, headers) => {
      seen.push({ url: '/', headers, body })
      return { payload: { choices: [{ message: { content: JSON.stringify({ ok: true }) } }] } }
    })
    const llm = new ChatCompletionsLlm({ url: server.url, model: 'llm-test', key: 'llm-key' })
    const result = (await llm.completeJson('系统提示', { 问题: '内容' })) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(seen[0]!.headers.authorization).toBe('Bearer llm-key')
    expect(seen[0]!.body.model).toBe('llm-test')
    expect(seen[0]!.body.response_format).toEqual({ type: 'json_object' })
    const messages = seen[0]!.body.messages as { role: string; content: string }[]
    expect(messages[0]).toMatchObject({ role: 'system' })
    expect(JSON.parse(messages[1]!.content)).toEqual({ 问题: '内容' })
    await server.close()
  })

  it('HTTP 失败、缺内容与坏 JSON 都形成错误而不伪造结果', async () => {
    const failing = await createJsonServer(async () => ({ status: 502, payload: { error: 'bad gateway' } }))
    const empty = await createJsonServer(async () => ({ payload: { choices: [{ message: {} }] } }))
    const brokenContent = '不是json{{'
    const broken = await createJsonServer(async () => ({
      payload: { choices: [{ message: { content: brokenContent } }] }
    }))
    const llmFailing = new ChatCompletionsLlm({ url: failing.url, model: 'm', key: 'k' })
    const llmEmpty = new ChatCompletionsLlm({ url: empty.url, model: 'm', key: 'k' })
    const llmBroken = new ChatCompletionsLlm({ url: broken.url, model: 'm', key: 'k' })
    await expect(llmFailing.completeJson('s', {})).rejects.toThrow(/502/)
    await expect(llmEmpty.completeJson('s', {})).rejects.toThrow(/缺少文本内容/)
    await expect(llmBroken.completeJson('s', {})).rejects.toThrow(/无法解析为 JSON/)
    await failing.close()
    await empty.close()
    await broken.close()
  })
})

const noKnowledge = { conflictKeys: [], labels: [], dimensionIds: [], usedLabelIds: [] }
const derivedScope = { generateCurrentEvent: false, generateDerivedEvents: true, requireCurrentEvent: false }

describe('结构化生成解析', () => {
  it('能力数值效果被拒绝，能力只由事件静态效果驱动', () => {
    expect(() =>
      parseGenerationResult(
        {
          currentEvent: null,
          narrative: 'n',
          effects: [{ category: 'ability', target: 'intellect', description: '+2 智力' }],
          derivedEvents: [],
          newNpcs: []
        },
        noKnowledge,
        false
      )
    ).toThrow(/能力数值/)
  })

  it('叙事字段不再要求且容忍残留；衍生事件冲突标记不合法报错', () => {
    // narrative 由程序拼接：生成结构不含也不要求叙事，残留字段被忽略
    expect(
      parseGenerationResult(
        { currentEvent: null, narrative: '残留叙事', effects: [], derivedEvents: [], newNpcs: [] },
        noKnowledge,
        derivedScope
      )
    ).toMatchObject({ currentEvent: null, effects: [] })
    expect(() =>
      parseGenerationResult(
        {
          currentEvent: null,
          narrative: 'n',
          effects: [],
          derivedEvents: [{ text: 'x', conflictKeys: '不是数组' }],
          newNpcs: []
        },
        noKnowledge,
        derivedScope
      )
    ).toThrow(/冲突标记/)
  })

  it('替身验证提示词包含确定的检定结果', async () => {
    const llm = new FakeLlm(() => ({ narrative: 'n', effects: [], derivedEvents: [], newNpcs: [] }))
    await llm.completeJson('system', { determinedOutcome: false })
    expect((llm.requests[0]!.user as { determinedOutcome: boolean }).determinedOutcome).toBe(false)
  })
})
