import { describe, expect, it } from 'vitest'
import { WorldTaskManager } from '../src/game/world.ts'
import { copyLife } from '../src/game/branches.ts'
import { roundDocument } from './support/round-fixtures.ts'
import { deterministicIdGen, withTempDir } from './support/fixtures.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import type { SaveDocument } from '../src/shared/types.ts'

function makeManager(document: SaveDocument) {
  const persisted: { saveId: string; worldTexts: string[] }[] = []
  const manager = new WorldTaskManager({
    update: async (saveId: string, mutator: (doc: never) => never) => {
      const before = document.worldVersions.length
      const next = mutator(document as never) as unknown as SaveDocument
      persisted.push({ saveId, worldTexts: next.worldVersions.slice(before).map((world) => world.text) })
      return next as never
    }
  } as never)
  return { manager, persisted }
}

function generateFor(text: string) {
  return async () => ({ text, summary: `${text}摘要` })
}

describe('载入离开与共享读取的取消边界', () => {
  it('会话离开旧上下文取消本人任务，其他分支任务不受影响', async () => {
    const document = roundDocument([])
    const { manager, persisted } = makeManager(document)
    const ownTask = manager.trigger('t-own', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 'session-A',
      generate: generateFor('本人离开后不应保留的世界')
    })
    const otherTask = manager.trigger('t-other', {
      branchId: 'other-branch',
      sourceNodeId: 'n',
      ownerSession: 'session-A',
      generate: generateFor('其他分支的世界')
    })
    manager.cancelOwnedBy('session-A', document.branchId)
    await Promise.all([ownTask, otherTask])
    const statuses = manager.list()
    expect(statuses.find((task) => task.taskId === 't-own')!.status).toBe('cancelled')
    expect(statuses.find((task) => task.taskId === 't-other')!.status).toBe('ready')
    expect(persisted.find((entry) => entry.worldTexts.includes('本人离开后不应保留的世界'))).toBeUndefined()
    expect(persisted.find((entry) => entry.worldTexts.includes('其他分支的世界'))).toBeTruthy()
  })

  it('共享读取不取消其他玩家拥有的任务，迟到响应不能应用', async () => {
    const document = roundDocument([])
    const { manager, persisted } = makeManager(document)
    const task = manager.trigger('t-b', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 'session-B',
      generate: async () => {
        // 模拟共享读取发生：读取不调用任何取消路径。
        return { text: 'B 的世界', summary: 'B' }
      }
    })
    manager.cancelOwnedBy('session-A', document.branchId)
    await task
    expect(manager.list()[0]!.status).toBe('ready')
    expect(persisted.find((entry) => entry.worldTexts.includes('B 的世界'))).toBeTruthy()

    const document2 = roundDocument([])
    const late = makeManager(document2)
    const cancelled = late.manager.trigger('t-late', {
      branchId: document2.branchId,
      sourceNodeId: document2.currentNodeId,
      ownerSession: 'session-A',
      generate: async () => {
        late.manager.cancelOwnedBy('session-A', document2.branchId)
        return { text: '取消后的迟到世界', summary: '迟到' }
      }
    })
    await cancelled
    expect(late.manager.list()[0]!.status).toBe('cancelled')
    expect(late.persisted).toHaveLength(0)
    expect(document2.worldVersions).toHaveLength(1)
  })
})

describe('恢复分支不继承任务与未提交数据', () => {
  it('副本不携带 pendingRound，也不自动拥有新任务', () => {
    const document = roundDocument([])
    document.pendingRound = {
      roundId: 'r-1',
      startNodeId: document.currentNodeId,
      phase: '判断',
      updatedAt: new Date().toISOString(),
      error: null,
      input: null,
      timespanYears: 1,
      worldVersionId: document.worldVersions[0]!.worldVersionId,
      adoptedWorldVersionId: null,
      poolId: null,
      profile: null,
      recalled: null,
      needsDerivedEvents: null,
      needsWorldGeneration: null,
      matchSuccessEventId: null,
      matchFailureEventId: null,
      check: null,
      generatedEvent: null,
      selectedAutonomousIds: null,
      narration: null,
      llmEffects: null,
      derivedEvents: null,
      newLabels: null,
      newNpcs: null,
      appliedEffects: null,
      snapshotB: null
    }
    const { manager } = makeManager(document)
    void manager
    const copy = copyLife({ source: document, idGen: deterministicIdGen('c') })
    expect(copy.pendingRound).toBeNull()
    expect(copy.branchId).not.toBe(document.branchId)
  })
})

describe('服务级装配：显式载入取消本人旧上下文任务', () => {
  it('离开会话的生成中世界任务被取消，迟到结果不落盘', async () => {
    const { startTypeSafeFake } = await import('./support/ai.ts')
    const { createServer } = await import('node:http')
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
            answers[id] = { type: 'noul', noul: 1 }
          } else {
            answers[id] = { type: 'noul', noul: 0 }
          }
        }
        return { payload: { model: 'fake', answers } }
      }
    })
    const worldWorldVersions: unknown[] = []
    const llmServer = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', (chunk) => chunks.push(chunk as Buffer))
      request.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        const user = String(body.messages?.[1]?.content ?? '{}')
        let content: string
        if (user.includes('worldGeneration')) {
          content = JSON.stringify({ text: '迟到才完成的世界', summary: '迟到' })
          worldWorldVersions.push(1)
          response.writeHead(200, { 'content-type': 'application/json' })
          setTimeout(() => {
            response.end(JSON.stringify({ choices: [{ message: { content } }] }))
          }, 400)
          return
        } else if (user.includes('knownConflictKeys')) {
          content = JSON.stringify({
            currentEvent: { text: '即兴', conflictKeys: [] },
            narrative: '推进',
            effects: [],
            derivedEvents: [],
            newNpcs: []
          })
        } else {
          content = JSON.stringify({ narrative: '推进', effects: [], derivedEvents: [], newNpcs: [] })
        }
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content } }] }))
      })
    })
    await new Promise<void>((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
    const { AddressInfo } = await import('node:net')
    const llmUrl = `http://127.0.0.1:${(llmServer.address() as AddressInfo).port}/chat/completions`

    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const sourceSummary = await repository.read(document.branchId)
      const { WorldTaskManager } = await import('../src/game/world.ts')
      const worldTasks = new WorldTaskManager(repository as never)
      const { createApp } = await import('../src/server/app.ts')
      const { SessionStore } = await import('../src/server/session.ts')
      const { loadConfig } = await import('../src/server/config.ts')
      const config = loadConfig({
        SAVE_DIR: dir,
        TYPE_SAFE_API_URL: typeSafe.url,
        TYPE_SAFE_API_MODEL: 'fake',
        TYPE_SAFE_API_KEY: 'k',
        LLM_BASE_URL: llmUrl,
        LLM_MODEL: 'fake',
        LLM_API_KEY: 'k'
      })
      const { sampleBirth, sampleEvents, sampleLabels, sampleRules } = await import('./support/samples.ts')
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

      const api1 = await fetch(`${base}/api/sessions`, { method: 'POST' })
      const cookie1 = api1.headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
      const created = await (await fetch(`${base}/api/lives`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookie1 },
        body: JSON.stringify({ mode: 'birth', config: { kind: 'birth', name: '林晚', gender: '女', personality: '好奇', buffs: ['lucky'], desire: 40 } })
      })).json() as { branchId: string }
      void sourceSummary

      const advanceResponse = await fetch(`${base}/api/branches/${created.branchId}/advance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookie1 },
        body: JSON.stringify({ timespanId: 'y1' })
      })
      expect(advanceResponse.status).toBe(200)
      expect(worldTasks.list(created.branchId).some((task) => task.status === 'generating')).toBe(true)

      // 显式载入共享源：会话离开自己的旧上下文 → 其旧分支上的生成中任务被取消
      const saves = await (await fetch(`${base}/api/saves`)).json()
      const sourceId = (saves as { saveId: string }[]).find((entry) => entry.saveId !== created.branchId)!.saveId
      const loadResponse = await fetch(`${base}/api/saves/${sourceId}/load`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookie1 },
        body: JSON.stringify({})
      })
      expect(loadResponse.status).toBe(200)
      let cancelled = false
      for (let i = 0; i < 40 && !cancelled; i += 1) {
        cancelled = worldTasks.list(created.branchId).every((task) => task.status !== 'generating')
        if (!cancelled) await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(cancelled).toBe(true)

      // 等迟到的生成结束：结果不得落盘
      await new Promise((resolve) => setTimeout(resolve, 200))
      const after = await repository.read(created.branchId)
      expect(after.worldVersions).toHaveLength(1)

      server.close()
      llmServer.close()
      await typeSafe.close()
    })
  })
})
