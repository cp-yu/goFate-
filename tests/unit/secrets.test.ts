import { mkdtemp } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { createTypeSafeJudge, guardedJudge } from '../../src/foundation/judge.ts'
import { createLifeStore } from '../../src/foundation/save.ts'
import { createChatWriter, guardedWriter } from '../../src/foundation/writer.ts'
import { LIFE_VERSION, type LifeRecord } from '../../src/gameplay/model.ts'
import { createApp } from '../../src/server/app.ts'
import { loadCatalog } from '../../src/server/catalog-file.ts'
import { ALLOCATED_ATTRS, type Offer, type Resolved } from '../../src/shared/types.ts'

const JEV_KEY = 'sentinel-jev-key-0123456789'
const LLM_KEY = 'sentinel-llm-key-9876543210'
const servers: Server[] = []
afterEach(() => servers.splice(0).forEach((server) => server.close()))

/** 上游：把收到的鉴权头原样写进错误响应体，模拟最坏情况下上游回显密钥。 */
async function upstream(status: number) {
  const hits: IncomingMessage[] = []
  const server = createServer((req, res) => {
    hits.push(req)
    req.resume()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: `bad request, authorization=${req.headers.authorization} x-api-key=${req.headers['x-api-key']}` } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits }
}

describe('密钥不外泄', () => {
  it('上游在错误响应里回显密钥时，开局、推进以及所有错误响应里都没有密钥', async () => {
    const jev = await upstream(401)
    const llm = await upstream(401)
    const store = createLifeStore<LifeRecord>(await mkdtemp(join(tmpdir(), 'gofate-secret-')), LIFE_VERSION)
    const server = createApp({
      catalog: loadCatalog('data/remake.json'),
      judge: guardedJudge(createTypeSafeJudge({ url: jev.url, key: JEV_KEY }), { backoffMs: 0 }),
      writer: guardedWriter(createChatWriter({ url: llm.url, model: 'm', key: LLM_KEY }), { backoffMs: 0 }),
      store
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const bodies: string[] = []
    const call = async (path: string, body?: unknown) => {
      const response = await fetch(base + path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const text = await response.text()
      bodies.push(text)
      return { status: response.status, text }
    }

    const offer = JSON.parse((await call('/api/offer')).text) as Offer
    const picks = offer.talents.slice(0, 3).map((t) => t.id)
    const { totalPoints } = JSON.parse((await call('/api/offer/resolve', { seed: offer.seed, talents: picks })).text) as Resolved
    const allocation = { charm: 0, intelligence: 0, strength: 0, money: 0 }
    let left = totalPoints
    for (const key of ALLOCATED_ATTRS) {
      allocation[key] = Math.min(10, left)
      left -= allocation[key]
    }
    const created = await call('/api/lives', { seed: offer.seed, talents: picks, allocation, traits: { ambition: -5, adventure: -5, loyalty: -5, discipline: -5, rebellion: -5 } })
    const { id } = JSON.parse(created.text) as { id: string }
    await call(`/api/lives/${id}`)
    // 0 岁没有可判断的候选就不会调用 Jev，连推几年直到真的调用了上游
    for (let i = 0; i < 5 && jev.hits.length === 0; i += 1) await call(`/api/lives/${id}/advance`, {})
    expect(jev.hits.length).toBeGreaterThan(0)
    expect(bodies.join('\n')).toContain('Jev')
    for (const body of bodies) {
      expect(body).not.toContain(JEV_KEY)
      expect(body).not.toContain(LLM_KEY)
    }
    expect(JSON.stringify(await store.get(id))).not.toContain(JEV_KEY)
  })

  it('撰写失败的最终错误里也没有密钥', async () => {
    const llm = await upstream(401)
    const error = await guardedWriter(createChatWriter({ url: llm.url, model: 'm', key: LLM_KEY }), { backoffMs: 0 })
      .write({ system: 's', user: 'u' }, { onChunk: () => {}, onReset: () => {} })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CallFailedError)
    expect((error as Error).message).not.toContain(LLM_KEY)
    expect(llm.hits[0]?.headers.authorization).toBe(`Bearer ${LLM_KEY}`)
  })
})

describe('Jev 请求失败的分类', () => {
  const ask = (url: string) => guardedJudge(createTypeSafeJudge({ url, key: JEV_KEY }), { backoffMs: 0 }).ask({}, { q: { type: 'noul', instructions: '问' } }).catch((e: unknown) => e)

  it('请求超出上下文长度这类 4xx 不重试，只尝试 1 次并报告失败', async () => {
    const jev = await upstream(413)
    const error = await ask(jev.url)
    expect(error).toBeInstanceOf(CallFailedError)
    expect((error as CallFailedError).attempts).toBe(1)
    expect(jev.hits).toHaveLength(1)
  })

  it('服务端 5xx 与限流按契约重试，共 3 次', async () => {
    for (const status of [503, 429]) {
      const jev = await upstream(status)
      expect(((await ask(jev.url)) as CallFailedError).attempts).toBe(3)
      expect(jev.hits).toHaveLength(3)
    }
  })
})
