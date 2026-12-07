import { describe, expect, it } from 'vitest'
import { applicable, needsRefill, withPool } from '../../src/gameplay/pool.ts'
import type { PoolEvent } from '../../src/gameplay/model.ts'
import { PoolFormatError, parsePool, writePoolEvents } from '../../src/gameplay/story.ts'
import type { PushRecord } from '../../src/shared/types.ts'
import { fakeWriter, makeCatalog, makeLife } from './helpers.ts'

const catalog = makeCatalog({}, {})
const event = (from: number, to: number, positive = true): PoolEvent => ({ text: `事件${from}-${to}`, positive, from, to })
const pushed: PushRecord = { age: 9, text: '练电竞', kind: 'now', status: 'done', p: 0.5, level: 3, roll: 0.1, success: true }
const batch = (from: number, to: number) =>
  JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ text: `事件${i}`, positive: i < 3, from: from + (i % 2), to })))

describe('剧情池的适用与续写条件', () => {
  it('只有适用年龄覆盖今年（含两端）的事件才是候选', () => {
    const pool = [event(11, 12), event(12, 13), event(10, 10)]
    expect(applicable(pool, 11).map(({ index }) => index)).toEqual([0])
    expect(applicable(pool, 12).map(({ index }) => index)).toEqual([0, 1])
    expect(applicable(pool, 14)).toEqual([])
  })

  it('推过一把后，适用于接下来 2 年的未用事件剩 1 个要续写，剩 2 个不续写', () => {
    const base = (pool: PoolEvent[]) => makeLife(catalog, { lastAge: 20, pool, pushes: [pushed] })
    expect(needsRefill(base([event(21, 21)]))).toBe(true)
    expect(needsRefill(base([event(21, 21), event(22, 22)]))).toBe(false)
    expect(needsRefill(base([event(23, 24), event(23, 24)]))).toBe(true) // 第 3 年起的事件不算
  })

  it('从没推过一把、或人生已结束时不续写', () => {
    expect(needsRefill(makeLife(catalog, { lastAge: 20 }))).toBe(false)
    expect(needsRefill({ ...makeLife(catalog, { lastAge: 20, pushes: [pushed] }), ended: true })).toBe(false)
  })

  it('加入新事件时，已经过了最晚适用年龄的事件作废', () => {
    const life = makeLife(catalog, { lastAge: 20, pool: [event(19, 20), event(21, 22)] })
    expect(withPool(life, [event(22, 23)]).pool).toEqual([event(21, 22), event(22, 23)])
  })
})

describe('剧情池一批事件的格式', () => {
  it('6 个事件、正反各 3、适用年龄都在范围内时通过', () => {
    expect(parsePool(`好的：${batch(21, 23)}`, 21, 23)).toHaveLength(6)
  })

  it.each([
    ['只有 5 个', JSON.stringify(JSON.parse(batch(21, 23)).slice(0, 5))],
    ['正面 4 个负面 2 个', JSON.stringify(JSON.parse(batch(21, 23)).map((item: object, i: number) => ({ ...item, positive: i < 4 })))],
    ['适用年龄超出范围', JSON.stringify(JSON.parse(batch(21, 23)).map((item: object, i: number) => (i === 0 ? { ...item, to: 24 } : item)))],
    ['最早晚于最晚', JSON.stringify(JSON.parse(batch(21, 23)).map((item: object, i: number) => (i === 0 ? { ...item, from: 23, to: 22 } : item)))],
    ['缺少文字', JSON.stringify(JSON.parse(batch(21, 23)).map((item: object, i: number) => (i === 0 ? { ...item, text: ' ' } : item)))],
    ['根本不是 JSON', '我写不出来']
  ])('%s：按这次生成失败处理', (_name, raw) => {
    expect(() => parsePool(raw, 21, 23)).toThrow(PoolFormatError)
  })

  it('写一批事件的请求覆盖接下来 3 年，与当年事件分开，不要求写出目标的成败', async () => {
    const life = makeLife(catalog, { lastAge: 20, goal: { text: '考上清华', age: 12 } })
    const writer = fakeWriter(batch(21, 23))
    const events = await writePoolEvents({ catalog, writer }, life)
    expect(events).toHaveLength(6)
    expect(writer.requests).toHaveLength(1)
    expect(writer.requests[0]?.system).toMatch(/第二人称.*“你”/)
    expect(writer.requests[0]?.system).toContain('21～23')
    expect(writer.requests[0]?.system).toContain('不要写出长期目标的成败')
    expect(writer.requests[0]?.user).toContain('考上清华（12岁起）')
  })

  it('返回的内容不符合要求时，撰写者报告这次生成失败', async () => {
    await expect(writePoolEvents({ catalog, writer: fakeWriter('不是 JSON') }, makeLife(catalog, { lastAge: 20 }))).rejects.toBeInstanceOf(PoolFormatError)
  })
})
