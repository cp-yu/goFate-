import { describe, expect, it } from 'vitest'
import { get } from 'node:http'
import { WorldTaskManager } from '../src/game/world.ts'
import { createApp } from '../src/server/app.ts'
import { SessionStore } from '../src/server/session.ts'
import { loadConfig } from '../src/server/config.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { startTypeSafeFake } from './support/ai.ts'
import { sampleBirth, sampleEvents, sampleLabels, sampleRules } from './support/samples.ts'
import type { AddressInfo } from 'node:net'
import type { IncomingMessage } from 'node:http'

interface SseLine {
  event: string
  data: Record<string, unknown>
}

function subscribeSse(base: string, branchId: string, onLine: (line: SseLine) => void, onEnd: () => void): () => void {
  const request = get(`${base}/api/branches/${branchId}/events`, (response: IncomingMessage) => {
    response.on('close', onEnd)
    let buffer = ''
    response.setEncoding('utf8')
    response.on('data', (chunk: string) => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const eventLine = block.split('\n').find((line) => line.startsWith('event: '))
        const dataLine = block.split('\n').find((line) => line.startsWith('data: '))
        if (eventLine && dataLine) {
          onLine({
            event: eventLine.slice('event: '.length),
            data: JSON.parse(dataLine.slice('data: '.length))
          })
        }
      }
    })
    response.on('end', onEnd)
  })
  request.end()
  return () => request.destroy()
}

async function boot(options: { noulFor: (id: string) => number; worldDelayMs?: number; failJudgment?: boolean }) {
  const typeSafe = await startTypeSafeFake({
    respond: (body) => {
      const answers: Record<string, unknown> = {}
      for (const [id, question] of Object.entries(body.questions as Record<string, { type: string; criteria?: unknown }>)) {
        if (options.failJudgment && id === 'needsDerivedEvents') {
          answers[id] = { type: 'noul' }
          continue
        }
        if (question.type === 'score') {
          answers[id] = { type: 'score', score: 2, legend: {}, probabilities: { 0: 0, 1: 0, 2: 1, 3: 0, 4: 0 }, confidence: 0.9 }
        } else if (question.type === 'choice') {
          const optionIds = Object.keys((question.criteria as Record<string, unknown>) ?? {})
          const probabilities: Record<string, number> = {}
          for (const optionId of optionIds) probabilities[optionId] = 1 / Math.max(1, optionIds.length)
          answers[id] = { type: 'choice', choice: optionIds[0] ?? '', probabilities, confidence: 0.8 }
        } else {
          answers[id] = { type: 'noul', noul: options.noulFor(id) }
        }
      }
      return { payload: { model: 'fake', answers } }
    }
  })
  const fs = await import('node:fs/promises')
  const http = await import('node:http')
  let llmUrl = 'http://127.0.0.1:1/chat/completions'
  const llmServer =
    options.worldDelayMs !== undefined
      ? http.createServer((request, response) => {
          void new Promise<Buffer>((resolve) => {
            const chunks: Buffer[] = []
            request.on('data', (chunk: Buffer) => chunks.push(chunk))
            request.on('end', () => resolve(Buffer.concat(chunks)))
          }).then(() => {
            setTimeout(() => {
              response.writeHead(200, { 'content-type': 'application/json' })
              response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: '延迟的新世界', summary: '延迟' }) } }] }))
            }, options.worldDelayMs)
          })
        })
      : undefined
  if (llmServer) {
    await new Promise<void>((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
    llmUrl = `http://127.0.0.1:${(llmServer.address() as AddressInfo).port}/chat/completions`
  }
  const dir = await fs.mkdtemp((await import('node:path')).join((await import('node:os')).tmpdir(), 'gofate-sse-progress-'))
  const repository = new SaveRepository(dir)
  await repository.init()
  const worldTasks = new WorldTaskManager(repository as never)
  const config = loadConfig({
    SAVE_DIR: dir,
    TYPE_SAFE_API_URL: typeSafe.url,
    TYPE_SAFE_API_MODEL: 'fake',
    TYPE_SAFE_API_KEY: 'k',
    LLM_BASE_URL: llmUrl,
    LLM_MODEL: 'fake',
    LLM_API_KEY: 'k'
  })
  const server = createApp({
    config,
    repository,
    sessions: new SessionStore(),
    rules: sampleRules,
    events: sampleEvents,
    labels: sampleLabels(),
    worldTasks
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const base = `http://127.0.0.1:${port}`

  const session = await fetch(`${base}/api/sessions`, { method: 'POST' })
  const cookie = session.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  const created = await (await fetch(`${base}/api/lives`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ mode: 'birth', config: { kind: 'birth', name: '林晚', gender: '女', personality: '好奇', buffs: ['lucky'], desire: 40 } })
  })).json() as { branchId: string }

  return {
    base,
    cookie,
    repository,
    worldTasks,
    branchId: created.branchId,
    cleanup: async () => {
      server.close()
      if (llmServer) llmServer.close()
      await typeSafe.close()
      await fs.rm(dir, { recursive: true, force: true })
    }
  }
}

describe('推进阶段 SSE 通知', () => {
  it('多子步推进发送真实子步与阶段，通知不改变存档结果', async () => {
    const app = await boot({ noulFor: (id) => (id.startsWith('needs') ? 0 : 0.9) })
    try {
      const lines: SseLine[] = []
      const unsubscribe = subscribeSse(app.base, app.branchId, (line) => lines.push(line), () => undefined)

      const advance = await fetch(`${app.base}/api/branches/${app.branchId}/advance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ timespanId: 'y1', totalTimespanId: 'y3' })
      })
      expect(advance.status).toBe(200)
      await new Promise((resolve) => setTimeout(resolve, 100))
      unsubscribe()

      const progress = lines.filter((line) => line.event === 'round-progress')
      expect(progress.length).toBeGreaterThanOrEqual(3)
      const phases = progress.map((line) => line.data.phase as string)
      expect(phases).toContain('判断')
      expect(phases).toContain('合成')
      expect(phases).toContain('提交')
      const steps = new Set(progress.map((line) => line.data.step))
      expect(steps.has(1)).toBe(true)
      expect(steps.has(3)).toBe(true)
      for (const line of progress) {
        expect(line.data.totalSteps).toBe(3)
        expect(typeof line.data.requestId).toBe('string')
      }
      const committed = lines.filter((line) => line.event === 'round-committed')
      expect(committed.length).toBe(3)

      const after = await app.repository.read(app.branchId)
      expect(after.nodes.length).toBe(4)
    } finally {
      await app.cleanup()
    }
  })

  it('断线只停止后续自动子步，世界任务不被取消', async () => {
    const app = await boot({
      noulFor: (id) => (id === 'needsWorldGeneration' ? 1 : id.startsWith('needs') ? 0 : 0.9),
      worldDelayMs: 400
    })
    try {
      // 建立一个生成中的世界任务（经一次推进触发）
      const advance = await fetch(`${app.base}/api/branches/${app.branchId}/advance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ timespanId: 'y1' })
      })
      expect(advance.status).toBe(200)
      let generating = false
      for (let index = 0; index < 40 && !generating; index += 1) {
        generating = app.worldTasks.list(app.branchId).some((task) => task.status === 'generating')
        if (!generating) await new Promise((resolve) => setTimeout(resolve, 25))
      }
      expect(generating).toBe(true)

      // 打开并立即断开 SSE：自动推进未开启，断线只停止新轮次
      let closed = false
      const unsubscribe = subscribeSse(app.base, app.branchId, () => undefined, () => {
        closed = true
      })
      const auto = await fetch(`${app.base}/api/branches/${app.branchId}/auto`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ enabled: true, timespanId: 'y1' })
      })
      expect(auto.status).toBe(200)
      await new Promise((resolve) => setTimeout(resolve, 100))
      unsubscribe()
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(closed).toBe(true)

      // 断线后自动推进已停止：历史节点数不再增长
      const nodesAfterClose = (await app.repository.read(app.branchId)).nodes.length
      await new Promise((resolve) => setTimeout(resolve, 1500))
      const nodesSettled = (await app.repository.read(app.branchId)).nodes.length
      expect(nodesSettled).toBe(nodesAfterClose)
      // 世界任务不受普通断线影响（仍在 generating 或已完成，但不是 cancelled）
      const tasks = app.worldTasks.list(app.branchId)
      expect(tasks.every((task) => task.status !== 'cancelled')).toBe(true)
    } finally {
      await app.cleanup()
    }
  })
})

describe('自动推进状态与错误 SSE 通知', () => {
  it('自动推进发送 auto-state，失败时发送 round-error 并停止', async () => {
    const app = await boot({ noulFor: (id) => (id.startsWith('needs') ? 0 : 0.9), failJudgment: true })
    try {
      const lines: SseLine[] = []
      const unsubscribe = subscribeSse(app.base, app.branchId, (line) => lines.push(line), () => undefined)

      const missing = await fetch(`${app.base}/api/branches/${app.branchId}/auto`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ enabled: true })
      })
      expect(missing.status).toBe(400)

      const auto = await fetch(`${app.base}/api/branches/${app.branchId}/auto`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ enabled: true, timespanId: 'y3' })
      })
      expect(auto.status).toBe(200)
      for (let index = 0; index < 40 && !lines.some((line) => line.event === 'round-error'); index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      unsubscribe()

      const states = lines.filter((line) => line.event === 'auto-state')
      expect(states[0]?.data).toMatchObject({ enabled: true, timespanId: 'y3' })
      expect(states.at(-1)?.data).toMatchObject({ enabled: false })
      const errors = lines.filter((line) => line.event === 'round-error')
      expect(errors.length).toBeGreaterThanOrEqual(1)
      expect(typeof errors[0]!.data.message).toBe('string')
    } finally {
      await app.cleanup()
    }
  })
})
