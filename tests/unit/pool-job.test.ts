import { mkdtemp, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CallFailedError } from '../../src/foundation/failure.ts'
import { createLifeStore } from '../../src/foundation/save.ts'
import type { SafeWriter } from '../../src/foundation/writer.ts'
import { LIFE_VERSION, type LifeRecord } from '../../src/gameplay/model.ts'
import { createApp } from '../../src/server/app.ts'
import type { LifeView, StreamEvent } from '../../src/shared/types.ts'
import { level, makeCatalog, makeLife, scripted, type Script } from './helpers.ts'

const servers: { close(): void }[] = []
afterEach(() => servers.splice(0).forEach((server) => server.close()))

const batch = (count = 6) => JSON.stringify(Array.from({ length: count }, (_, i) => ({ text: `后续事件${i}`, positive: i < 3, from: 10, to: 12 })))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check: () => Promise<boolean>, ms = 1000): Promise<void> {
  const deadline = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('等待超时')
    await sleep(5)
  }
}

/** 撰写接口：写剧情池的请求（system 里有“编剧”）单独计数，可以被门挡住或失败。 */
function poolWriter(options: { pool?: () => Promise<string> } = {}) {
  const state = { poolRequests: 0 }
  const writer: SafeWriter = {
    async write(request, { onChunk }) {
      if (request.system.includes('编剧')) {
        state.poolRequests += 1
        return (options.pool ?? (async () => batch()))()
      }
      onChunk('他开始行动了。')
      return '他开始行动了。'
    }
  }
  return { writer, state }
}

async function setup(writer: SafeWriter, poolWaitMs?: number, script?: Script) {
  const catalog = makeCatalog({ 1: { text: '平安度过的一年。' } }, Object.fromEntries(Array.from({ length: 6 }, (_, i) => [8 + i, [[[1, 1]]]])))
  const dir = await mkdtemp(join(tmpdir(), 'gofate-pool-'))
  const store = createLifeStore<LifeRecord>(dir, LIFE_VERSION)
  const life = makeLife(catalog, { lastAge: 8, seed: '0'.repeat(16) })
  await store.create(life)
  const judge = scripted(script)
  const server = createApp({ catalog, judge, writer, store, poolWaitMs })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const advance = async (text?: string) => {
    const response = await fetch(`${base}/api/lives/${life.id}/advance`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })
    const body = await response.text()
    const events = body.split('\n\n').filter(Boolean).map((chunk) => JSON.parse(chunk.replace(/^data: /, '')) as StreamEvent)
    return { status: response.status, events }
  }
  return { store, id: life.id, judge, advance, dir, base }
}

describe('后台生成剧情池', () => {
  it('推一把的那一轮提交后，在后台生成一批事件并保存到存档', async () => {
    const { writer, state } = poolWriter()
    const t = await setup(writer)
    const pushed = await t.advance('练电竞')
    expect(pushed.events.at(-1)).toMatchObject({ type: 'done' })
    await until(async () => (await t.store.get(t.id)).pool.length === 6)
    expect(state.poolRequests).toBe(1)
    expect((await t.store.get(t.id)).pool.map((event) => event.positive)).toEqual([true, true, true, false, false, false])
  })

  it.each([
    [true, '你加入了校田径队。', '你参加了田径队的集训。'],
    [false, '校队这次没有录取你。', '你利用课余时间独自练习短跑。']
  ] as const)('生活方向当年起步结果为 %s：后台写作收到已提交的事实，不建立目标', async (success, event, followUp) => {
    const wish = '尝试往体育方向发展'
    const poolInputs: unknown[] = []
    const writer: SafeWriter = {
      async write(request, { onChunk }) {
        if (request.system.includes('编剧')) {
          poolInputs.push(JSON.parse(request.user))
          return JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ text: followUp, positive: i < 3, from: 10, to: 12 })))
        }
        onChunk(event)
        return event
      }
    }
    const t = await setup(writer, undefined, { score: level(success ? 6 : 0), plausible: (id) => id.startsWith('q') ? 0.9 : 0.1 })
    const pushed = await t.advance(wish)
    expect(pushed.events.at(-1)).toMatchObject({ type: 'done', entry: { push: { text: wish, kind: 'now', status: 'done', success } }, life: { goal: null } })
    const next = await t.advance()
    expect(poolInputs).toHaveLength(1)
    expect(poolInputs[0]).toMatchObject({ 人物: { 年龄: 9 }, 全部经历: [expect.stringContaining(`${event}（玩家推了一把「${wish}」，${success ? '成功' : '失败'}）`)] })
    expect(poolInputs[0]).not.toHaveProperty('进行中的长期目标')
    expect(next.events.at(-1)).toMatchObject({ type: 'done', entry: { age: 10, source: 'pool', lines: [followUp] }, life: { goal: null, pushes: [{ text: wish, success }] } })
    expect(t.judge.calls.some(({ questions }) => 'due' in questions)).toBe(false)
  })

  it('下一轮开始前等待进行中的生成，抽取时已经能用到剧情池', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { writer } = poolWriter({ pool: async () => (await gate, batch()) })
    const t = await setup(writer)
    await t.advance('练电竞')
    let finished = false
    const next = t.advance().then((result) => ((finished = true), result))
    await sleep(40)
    expect(finished).toBe(false)
    release()
    expect((await next).events.at(-1)).toMatchObject({ type: 'done' })
    const asked = t.judge.calls.find((call) => Object.keys(call.questions).includes('p0'))
    expect(Object.keys(asked?.questions ?? {})).toContain('q0')
  })

  it('等待超过上限就放弃这次生成：下一年只用事件库候选，之后即使完成也不写入', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { writer } = poolWriter({ pool: async () => (await gate, batch()) })
    const t = await setup(writer, 40)
    await t.advance('练电竞')
    const started = Date.now()
    const next = await t.advance()
    expect(next.events.at(-1)).toMatchObject({ type: 'done' })
    expect(Date.now() - started).toBeGreaterThanOrEqual(35)
    expect(t.judge.calls.some((call) => Object.keys(call.questions).includes('q0'))).toBe(false)
    release()
    await sleep(50)
    expect((await t.store.get(t.id)).pool).toEqual([])
  })

  it.each([
    ['生成最终失败', async () => {
      throw new CallFailedError('LLM 超时', 3)
    }],
    ['返回的事件数量不对', async () => batch(5)],
    ['返回的不是 JSON', async () => '我写不出来']
  ])('%s：不暂停游戏，下一年照常推进，剧情池为空', async (_name, pool) => {
    const { writer } = poolWriter({ pool })
    const t = await setup(writer)
    await t.advance('练电竞')
    const next = await t.advance()
    expect(next.events.map((event) => event.type)).not.toContain('error')
    expect(next.events.at(-1)).toMatchObject({ type: 'done', life: { nextAge: 11 } })
    expect((await t.store.get(t.id)).pool).toEqual([])
  })

  it('从没推过一把的人生不会发起任何剧情池生成', async () => {
    const { writer, state } = poolWriter()
    const t = await setup(writer)
    await t.advance()
    await t.advance()
    await sleep(30)
    expect(state.poolRequests).toBe(0)
    expect((await t.store.get(t.id)).pool).toEqual([])
  })

  it('页面看到的人生视图不含剧情池内容', async () => {
    const { writer } = poolWriter()
    const t = await setup(writer)
    await t.advance('练电竞')
    await until(async () => (await t.store.get(t.id)).pool.length === 6)
    const view = (await (await fetch(`${t.base}/api/lives/${t.id}`)).json()) as LifeView
    expect(JSON.stringify(view)).not.toContain('后续事件')
  })
})

describe('旧版本存档', () => {
  it('打开旧版本存档的链接：提示来自旧版本，原文件不变', async () => {
    const { writer } = poolWriter()
    const t = await setup(writer)
    const old = JSON.stringify({ version: 1, id: 'b'.repeat(24), fate: null })
    await writeFile(join(t.dir, `${'b'.repeat(24)}.json`), old)
    const response = await fetch(`${t.base}/api/lives/${'b'.repeat(24)}`)
    expect(response.status).toBe(410)
    expect(await response.json()).toEqual({ error: '这局人生来自旧版本，无法继续' })
  })
})
