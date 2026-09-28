import { describe, expect, it } from 'vitest'
import { WorldTaskManager } from '../src/game/world.ts'
import { createApp } from '../src/server/app.ts'
import { SessionStore } from '../src/server/session.ts'
import { loadConfig } from '../src/server/config.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { startTypeSafeFake } from './support/ai.ts'
import { sampleBirth, sampleEvents, sampleRules } from './support/samples.ts'
import type { AddressInfo } from 'node:net'
import type { LlmPort } from '../src/ai/ports.ts'

async function startTypeSafe(options: { world: boolean }): Promise<{ url: string; close: () => Promise<void> }> {
  const typeSafe = await startTypeSafeFake({
    respond: (body) => {
      const answers: Record<string, unknown> = {}
      for (const [id, question] of Object.entries(body.questions as Record<string, { type: string; criteria?: unknown }>)) {
        if (question.type === 'score') {
          answers[id] = { type: 'score', score: 2, legend: {}, probabilities: { 0: 0, 1: 0, 2: 1, 3: 0, 4: 0 }, confidence: 0.9 }
        } else if (question.type === 'choice') {
          const optionIds = Object.keys((question.criteria as Record<string, unknown>) ?? {})
          const probabilities: Record<string, number> = {}
          for (const optionId of optionIds) probabilities[optionId] = 1 / Math.max(1, optionIds.length)
          answers[id] = { type: 'choice', choice: optionIds[0] ?? '', probabilities, confidence: 0.8 }
        } else if (id === 'needsWorldGeneration') {
          answers[id] = { type: 'noul', noul: options.world ? 1 : 0 }
        } else if (id === 'needsCurrentEventGeneration' || id === 'needsDerivedEvents') {
          answers[id] = { type: 'noul', noul: 0 }
        } else {
          answers[id] = { type: 'noul', noul: 0.9 }
        }
      }
      return { payload: { model: 'fake', answers } }
    }
  })
  return typeSafe
}

async function boot(options: { world: boolean; llm?: LlmPort }) {
  const typeSafe = await startTypeSafe({ world: options.world })
  let llmUrl = 'http://127.0.0.1:1/chat/completions'
  const llmServer: import('node:http').Server | undefined = options.llm
    ? (await import('node:http')).createServer((request, response) => {
        void new Promise<Buffer>((resolve) => {
          const chunks: Buffer[] = []
          request.on('data', (chunk: Buffer) => chunks.push(chunk))
          request.on('end', () => resolve(Buffer.concat(chunks)))
        }).then(() => {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(
            JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: '路由生成的新世界' }) } }] })
          )
        })
      })
    : undefined
  if (llmServer) {
    await new Promise<void>((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
    llmUrl = `http://127.0.0.1:${(llmServer.address() as AddressInfo).port}/chat/completions`
  }
  const dir = await import('node:fs/promises').then((fs) => fs.mkdtemp('gofate-world-routing-'))
  const repository = new SaveRepository(dir)
  await repository.init()
  const config = loadConfig({
    SAVE_DIR: dir,
    TYPE_SAFE_API_URL: typeSafe.url,
    TYPE_SAFE_API_MODEL: 'fake',
    TYPE_SAFE_API_KEY: 'k',
    LLM_BASE_URL: llmUrl,
    LLM_MODEL: 'fake',
    LLM_API_KEY: 'k'
  })
  const worldTasks = new WorldTaskManager(repository as never)
  const server = createApp({
    config,
    repository,
    sessions: new SessionStore(),
    rules: sampleRules,
    events: sampleEvents,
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
    startWorldVersionId: (await repository.read(created.branchId)).worldVersions[0]!.worldVersionId,
    cleanup: async () => {
      server.close()
      if (llmServer) llmServer.close()
      await typeSafe.close()
      await import('node:fs/promises').then((fs) => fs.rm(dir, { recursive: true, force: true }))
    }
  }
}

describe('世界生成 Jev 路由', () => {
  it('路由为假时普通提交不启动世界任务', async () => {
    const app = await boot({ world: false, llm: undefined as never })
    try {
      const advance = await fetch(`${app.base}/api/branches/${app.branchId}/advance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ timespanId: 'y1' })
      })
      if (advance.status !== 200) {
        throw new Error(`advance ${advance.status}: ${await advance.text()}`)
      }
      expect(advance.status).toBe(200)
      const after = await app.repository.read(app.branchId)
      const record = after.nodes.at(-1)!.record
      expect(record.kind === 'round' && record.needsWorldGeneration).toBe(false)
      expect(after.nodes.length).toBe(2)
      expect(app.worldTasks.list(app.branchId)).toEqual([])
    } finally {
      await app.cleanup()
    }
  })

  it('路由为真时子步提交后才启动后台任务，ready 不等于进入', async () => {
    const app = await boot({
      world: true,
      llm: { completeJson: async () => ({ text: '路由生成的新世界' }) }
    })
    try {
      const advance = await fetch(`${app.base}/api/branches/${app.branchId}/advance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: app.cookie },
        body: JSON.stringify({ timespanId: 'y1' })
      })
      if (advance.status !== 200) {
        throw new Error(`advance ${advance.status}: ${await advance.text()}`)
      }
      expect(advance.status).toBe(200)

      const after = await app.repository.read(app.branchId)
      const record = after.nodes.at(-1)!.record
      expect(record.kind === 'round' && record.needsWorldGeneration).toBe(true)
      expect(record.kind === 'round' && record.worldVersionId).toBe(app.startWorldVersionId)

      let ready = false
      for (let index = 0; index < 60 && !ready; index += 1) {
        ready = app.worldTasks.list(app.branchId).some((task) => task.status === 'ready')
        if (!ready) await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(ready).toBe(true)

      const latest = await app.repository.read(app.branchId)
      expect(latest.currentNodeId).toBe(after.currentNodeId)
      expect(latest.nodes.find((node) => node.nodeId === latest.currentNodeId)!.worldVersionId).toBe(
        app.startWorldVersionId
      )
      expect(latest.worldVersions.length).toBe(2)
    } finally {
      await app.cleanup()
    }
  })
})
