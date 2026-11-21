import { mkdtemp } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { createLifeStore } from '../../src/foundation/save.ts'
import { loadCatalog } from '../../src/server/catalog-file.ts'
import { ALLOCATED_ATTRS, type CreateInput, type LifeView, type Offer, type Resolved, type StreamEvent } from '../../src/shared/types.ts'
import { LIFE_VERSION, type LifeRecord } from '../../src/gameplay/model.ts'
import { createApp } from '../../src/server/app.ts'
import { fakeJudge, fakeWriter, noul } from './helpers.ts'

const catalog = loadCatalog('data/remake.json')
const servers: { close(): void }[] = []
afterEach(() => servers.splice(0).forEach((server) => server.close()))

async function start(judge = fakeJudge((_s, q) => Object.fromEntries(Object.keys(q).map((id) => [id, noul(0.9)]))), writer = fakeWriter('称号\n\n总结文字。')) {
  const store = createLifeStore<LifeRecord>(await mkdtemp(join(tmpdir(), 'gofate-app-')), LIFE_VERSION)
  const server = createApp({ catalog, judge, writer, store })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const json = async <T>(path: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const response = await fetch(base + path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: (await response.json()) as T }
  }
  const stream = async (path: string, body: unknown = {}, signal?: AbortSignal): Promise<{ status: number; events: StreamEvent[] }> => {
    const response = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal })
    const text = await response.text()
    const events = response.headers.get('content-type')?.includes('event-stream') ? text.split('\n\n').filter(Boolean).map((chunk) => JSON.parse(chunk.replace(/^data: /, '')) as StreamEvent) : []
    return { status: response.status, events }
  }
  return { store, json, stream, judge, writer }
}

type Harness = Awaited<ReturnType<typeof start>>

async function newLife(h: Harness): Promise<string> {
  const offer = (await h.json<Offer>('/api/offer')).body
  const picks = offer.talents.slice(0, 3).map((t) => t.id)
  const { totalPoints } = (await h.json<Resolved>('/api/offer/resolve', { seed: offer.seed, talents: picks })).body
  const allocation = { charm: 0, intelligence: 0, strength: 0, money: 0 }
  let left = totalPoints
  for (const key of ALLOCATED_ATTRS) {
    allocation[key] = Math.min(10, left)
    left -= allocation[key]
  }
  const traits = { ambition: -5, adventure: -5, loyalty: -5, discipline: -5, rebellion: -5 }
  const created = await h.json<{ id: string }>('/api/lives', { seed: offer.seed, talents: picks, allocation, traits } satisfies CreateInput)
  expect(created.status).toBe(200)
  return created.body.id
}

describe('HTTP 接口', () => {
  it('开局 → 读取 → 推进一年：响应里没有种子，推进结果已保存', async () => {
    const h = await start()
    const id = await newLife(h)
    const view = await h.json<LifeView>(`/api/lives/${id}`)
    expect(view.body).toMatchObject({ id, nextAge: 0, ended: false, history: [] })
    expect(JSON.stringify(view.body)).not.toContain('seed')

    const advanced = await h.stream(`/api/lives/${id}/advance`)
    expect(advanced.status).toBe(200)
    const done = advanced.events.at(-1)
    expect(done).toMatchObject({ type: 'done', life: { nextAge: 1 } })
    expect((await h.json<LifeView>(`/api/lives/${id}`)).body.history).toHaveLength(1)
  })

  it('9 岁以前推一把被拒绝，不存在的人生报 404，开局不合规被拒绝', async () => {
    const h = await start()
    const id = await newLife(h)
    expect((await h.stream(`/api/lives/${id}/advance`, { text: '去考清华' })).status).toBe(400)
    expect((await h.json<LifeView>(`/api/lives/${id}`)).body.history).toHaveLength(0)
    expect((await h.json('/api/lives/ffffffffffffffffffffffff')).status).toBe(404)
    expect((await h.json('/api/lives', { seed: 'bad' })).status).toBe(400)
  })

  it('同一局同时只处理一轮；页面关闭后进行中的这一轮仍会完成并保存', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const judge = fakeJudge(() => ({}))
    const h = await start({
      calls: judge.calls,
      async ask(_state, questions) {
        await gate
        return Object.fromEntries(Object.keys(questions).map((id) => [id, noul(0.9)]))
      }
    })
    const id = await newLife(h)
    const controller = new AbortController()
    const first = h.stream(`/api/lives/${id}/advance`, {}, controller.signal).catch(() => undefined)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect((await h.stream(`/api/lives/${id}/advance`)).status).toBe(409)
    controller.abort()
    await first
    release()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect((await h.json<LifeView>(`/api/lives/${id}`)).body.history).toHaveLength(1)
  })

  it('判断最终失败时流里报告错误，人生保持不变，之后可以重试', async () => {
    let broken = true
    const h = await start({
      calls: [],
      async ask(_state, questions) {
        if (broken) throw new CallFailedError('请求超时（5 秒）', 3)
        return Object.fromEntries(Object.keys(questions).map((id) => [id, noul(0.9)]))
      }
    })
    const id = await newLife(h)
    const failed = await h.stream(`/api/lives/${id}/advance`)
    expect(failed.events.at(-1)).toMatchObject({ type: 'error' })
    expect((failed.events.at(-1) as { message: string }).message).toContain('请求超时')
    expect((await h.json<LifeView>(`/api/lives/${id}`)).body.history).toHaveLength(0)
    broken = false
    expect((await h.stream(`/api/lives/${id}/advance`)).events.at(-1)).toMatchObject({ type: 'done' })
  })

  it('人生结束后才能生成总结；生成后写入存档，再次请求不重新生成', async () => {
    const h = await start()
    const id = await newLife(h)
    expect((await h.stream(`/api/lives/${id}/summary`)).status).toBe(409)
    const life = await h.store.get(id)
    await h.store.put({ ...life, ended: true, endReason: 'death' })
    const first = await h.stream(`/api/lives/${id}/summary`)
    expect(first.events.at(-1)).toMatchObject({ type: 'done', life: { summary: { title: '称号', text: '总结文字。' } } })
    expect((h.writer as ReturnType<typeof fakeWriter>).requests).toHaveLength(1)
    await h.stream(`/api/lives/${id}/summary`)
    expect((h.writer as ReturnType<typeof fakeWriter>).requests).toHaveLength(1)
    expect((await h.stream(`/api/lives/${id}/advance`)).status).toBe(409)
  })
})
