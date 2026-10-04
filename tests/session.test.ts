import { describe, expect, it } from 'vitest'
import { createLifeDocument } from '../src/game/creation.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { SessionStore } from '../src/server/session.ts'
import { loadConfig } from '../src/server/config.ts'
import { createApp } from '../src/server/app.ts'
import { deterministicIdGen, withTempDir, api, cookiesFrom, type TestServerHandle } from './support/fixtures.ts'
import { sampleBirth, sampleEvents, sampleLabels, sampleRules } from './support/samples.ts'
import type { Server } from 'node:http'

const SECRET_ENV = {
  TYPE_SAFE_API_KEY: 'ts-secret-abc',
  LLM_API_KEY: 'llm-secret-xyz'
}

async function startServer(saveDir: string): Promise<{ handle: TestServerHandle; server: Server }> {
  const repository = new SaveRepository(saveDir)
  await repository.init()
  const source = createLifeDocument({
    config: sampleBirth,
    rules: sampleRules,
    events: sampleEvents,
    labels: sampleLabels(),
    idGen: deterministicIdGen('src')
  })
  source.nodes[0]!.snapshot.protagonist.age = 24
  await repository.create(source)
  const config = loadConfig({ ...SECRET_ENV, SAVE_DIR: saveDir })
  const app = createApp({ config, repository, sessions: new SessionStore(), rules: sampleRules, events: sampleEvents, labels: sampleLabels() })
  return await new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') return reject(new Error('no port'))
      resolve({ handle: { port: address.port, close: () => new Promise((done) => server.close(() => done())) }, server })
    })
    server.on('error', reject)
  })
}

async function createSession(port: number): Promise<string> {
  const response = await api(port, 'POST', '/api/sessions')
  expect(response.status).toBe(200)
  return cookiesFrom(response.setCookie)
}

describe('共享读取与会话副本', () => {
  it('两个会话都能读取源存档并各自创建副本', async () => {
    await withTempDir(async (dir) => {
      const { handle } = await startServer(dir)
      try {
        const cookieA = await createSession(handle.port)
        const cookieB = await createSession(handle.port)
        const listA = await api(handle.port, 'GET', '/api/saves', { cookie: cookieA })
        const listB = await api(handle.port, 'GET', '/api/saves', { cookie: cookieB })
        expect(listA.status).toBe(200)
        expect((listA.json() as { saveId: string }[]).length).toBe(1)
        expect((listB.json() as { saveId: string }[]).length).toBe(1)
        const summary = (listA.json() as Record<string, unknown>[])[0]!
        expect(summary).toMatchObject({ startNodeId: expect.any(String), currentAge: expect.any(Number), derivedFrom: null })

        const created = await api(handle.port, 'POST', '/api/lives', {
          cookie: cookieA,
          body: { mode: 'birth', config: { kind: 'birth', name: '新生', gender: '女', personality: '沉稳', buffs: [], desire: 30 } }
        })
        expect(created.status).toBe(200)
        const branchA = (created.json() as { branchId: string }).branchId

        const sourceId = (listA.json() as { saveId: string }[])[0]!.saveId
        const loaded = await api(handle.port, 'POST', `/api/saves/${sourceId}/load`, { cookie: cookieB, body: {} })
        expect(loaded.status).toBe(200)
        const branchB = (loaded.json() as { branchId: string }).branchId
        expect(branchB).not.toBe(branchA)
        expect(branchB).not.toBe(sourceId)

        const stateA = await api(handle.port, 'GET', `/api/branches/${branchA}/state`, { cookie: cookieB })
        expect(stateA.status).toBe(200)
        const stateB = await api(handle.port, 'GET', `/api/branches/${branchB}/state`)
        expect(stateB.status).toBe(200)
      } finally {
        await handle.close()
      }
    })
  })

  it('不持有对应凭据时不能写他人副本', async () => {
    await withTempDir(async (dir) => {
      const { handle } = await startServer(dir)
      try {
        await createSession(handle.port)
        expect((await api(handle.port, 'POST', '/api/lives', { body: { mode: 'birth', config: { kind: 'birth', name: '新生', gender: '女', personality: '沉稳', buffs: [], desire: 30 } } })).status).toBe(403)
        expect(
          (await api(handle.port, 'POST', '/api/lives', { cookie: 'gf_session=forged; gf_write=forged', body: { mode: 'birth', config: { kind: 'birth', name: '新生', gender: '女', personality: '沉稳', buffs: [], desire: 30 } } })).status
        ).toBe(403)

        const sessions = new SessionStore()
        const sessionB = sessions.create()
        const sessionA = sessions.create()
        expect(() => sessions.assertCanWrite(sessionB.sessionId, sessionB.writeToken, sessionA.branchId ?? 'branch-a')).toThrow()
      } finally {
        await handle.close()
      }
    })
  })

  it('伪造路径不能越出存档目录', async () => {
    await withTempDir(async (dir) => {
      const { handle } = await startServer(dir)
      try {
        expect((await api(handle.port, 'GET', '/api/saves/..%2F..%2F.env')).status).toBe(400)
        expect((await api(handle.port, 'GET', '/api/saves/has%2Fslash')).status).toBe(400)
        expect((await api(handle.port, 'GET', '/api/branches/..%2Fsecret/state')).status).toBe(400)
      } finally {
        await handle.close()
      }
    })
  })

  it('响应不包含注入的密钥值', async () => {
    await withTempDir(async (dir) => {
      const { handle } = await startServer(dir)
      try {
        const cookie = await createSession(handle.port)
        const bodies: string[] = []
        bodies.push((await api(handle.port, 'GET', '/api/rules')).body)
        bodies.push((await api(handle.port, 'GET', '/api/saves')).body)
        const created = await api(handle.port, 'POST', '/api/lives', { cookie, body: { mode: 'birth', config: { kind: 'birth', name: '新生', gender: '女', personality: '沉稳', buffs: [], desire: 30 } } })
        bodies.push(created.body)
        const branchId = (created.json() as { branchId: string }).branchId
        bodies.push((await api(handle.port, 'GET', `/api/branches/${branchId}/state`)).body)
        bodies.push((await api(handle.port, 'GET', `/api/branches/${branchId}/history`)).body)
        for (const body of bodies) {
          expect(body).not.toContain('ts-secret-abc')
          expect(body).not.toContain('llm-secret-xyz')
        }
      } finally {
        await handle.close()
      }
    })
  })
})

describe('会话只透传单一输入', () => {
  it('携带独立约束字段的推进请求被拒绝；单一文本原样进入待提交轮次', async () => {
    await withTempDir(async (dir) => {
      const { handle } = await startServer(dir)
      try {
        const cookie = await createSession(handle.port)
        const sourceId = ((await api(handle.port, 'GET', '/api/saves')).json() as { saveId: string }[])[0]!.saveId
        const branchId = ((await api(handle.port, 'POST', `/api/saves/${sourceId}/load`, { cookie, body: {} })).json() as { branchId: string }).branchId
        const rejected = await api(handle.port, 'POST', `/api/branches/${branchId}/advance`, {
          cookie,
          body: { text: '开工坊', constraints: ['不能借债'], timespanId: 'y1' }
        })
        expect(rejected.status, rejected.body).toBe(400)
        expect(rejected.body).toContain('constraints')
        const repository = new SaveRepository(dir)
        expect((await repository.read(branchId)).pendingRound).toBeNull()

        // 未配置 TypeSafe：首轮判断失败并保留 pending，可读出透传的单一输入
        await api(handle.port, 'POST', `/api/branches/${branchId}/advance`, { cookie, body: { text: '开工坊，但不能借债', timespanId: 'y1' } })
        expect((await repository.read(branchId)).pendingRound?.input).toEqual({ text: '开工坊，但不能借债', timespanId: 'y1' })
      } finally {
        await handle.close()
      }
    })
  })
})
