import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'

interface ConvertedEvent {
  eventId: string
  text: string
  conflictKeys: string[]
  source: 'remake'
  sourceRef: string
}

interface ConvertedBuff {
  id: string
  name: string
  description: string
  adjustments?: Record<string, number>
  sourceRef?: string
}

interface EventPools {
  'child-observation': string[]
  intervention: string[]
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8')) as T
}

const EVENT_KEYS = ['eventId', 'text', 'conflictKeys', 'source', 'sourceRef'].sort()

describe('remake 事件全量转换与来源追踪', () => {
  it('池内源事件全部转换为唯一 goFate 事件且来源可追溯', async () => {
    const ages = await readJson<Record<string, number[]>>('data/remake-source/ages.json')
    const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
    const pools = await readJson<EventPools>('data/remake-event-pools.json')

    const poolSourceIds = Object.keys(ages).map(Number)
    expect(poolSourceIds.length).toBeGreaterThan(1000)

    const byId = new Map(events.map((event) => [event.eventId, event]))
    expect(byId.size).toBe(events.length)
    expect(events.length).toBe(poolSourceIds.length)

    for (const sourceId of poolSourceIds) {
      const converted = byId.get(`rmk-${sourceId}`)
      expect(converted, `缺少 rmk-${sourceId}`).toBeDefined()
      expect(converted!.text.trim()).not.toBe('')
      expect(converted!.source).toBe('remake')
      expect(converted!.sourceRef).toBe(String(sourceId))
      expect(Array.isArray(converted!.conflictKeys)).toBe(true)
      expect(new Set(converted!.conflictKeys).size).toBe(converted!.conflictKeys.length)
      for (const key of converted!.conflictKeys) {
        expect(key.trim()).not.toBe('')
      }
    }

    const expectedChild = poolSourceIds.filter((id) => ages[String(id)]!.some((age) => age <= 8))
    const expectedIntervention = poolSourceIds.filter((id) => ages[String(id)]!.some((age) => age >= 9))
    expect([...pools['child-observation']].sort()).toEqual(expectedChild.map((id) => `rmk-${id}`).sort())
    expect([...pools.intervention].sort()).toEqual(expectedIntervention.map((id) => `rmk-${id}`).sort())
    for (const pool of [pools['child-observation'], pools.intervention]) {
      expect(new Set(pool).size).toBe(pool.length)
      for (const eventId of pool) {
        expect(byId.has(eventId)).toBe(true)
      }
    }
  })

  it('每条转换事件的字段恰为 goFate 事件语义', async () => {
    const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
    for (const event of events) {
      expect(Object.keys(event).sort()).toEqual(EVENT_KEYS)
    }
  })

  it('冲突标记缓存已合并且运行时目录规模受守护', async () => {
    const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
    const withConflicts = events.filter((event) => event.conflictKeys.length > 0)
    expect(withConflicts.length).toBeGreaterThan(400)
    // 运行时目录规模守护：转换事件必须构成候选主体（样例事件之外）
    expect(events.length).toBeGreaterThan(1000)
  })
})

describe('remake 天赋适配不携带独立天赋系统', () => {
  it('Buff 只落入 goFate 语义且数值映射使用既有能力维度', async () => {
    const talents = await readJson<Record<string, unknown>[]>('data/remake-source/talents.json')
    const buffs = await readJson<ConvertedBuff[]>('data/remake-buffs.json')
    const rules = await readJson<{ dimensions: { id: string }[]; buffs: { id: string }[] }>('data/sample-rules.json')
    const dimensionIds = new Set(rules.dimensions.map((dimension) => dimension.id))

    expect(buffs.length).toBe(talents.length)
    const buffIds = new Set(buffs.map((buff) => buff.id))
    expect(buffIds.size).toBe(buffs.length)

    for (const buff of buffs) {
      expect(Object.keys(buff).filter((key) => buff[key as keyof ConvertedBuff] !== undefined).sort())
        .toEqual(expect.arrayContaining(['description', 'id', 'name']))
      expect(buff.id.startsWith('rmk-talent-')).toBe(true)
      expect(buff.name.trim()).not.toBe('')
      expect(buff.description.trim()).not.toBe('')
      if (buff.adjustments) {
        for (const [dimensionId, value] of Object.entries(buff.adjustments)) {
          expect(dimensionIds.has(dimensionId), `未知能力维度 ${dimensionId}`).toBe(true)
          expect(Number.isInteger(value)).toBe(true)
        }
      }
      for (const forbidden of ['condition', 'max', 'grade', 'exclusive', 'points', 'replacement', 'exclude', 'RND']) {
        expect(buff).not.toHaveProperty(forbidden)
      }
    }
    for (const base of rules.buffs) {
      expect(buffIds.has(base.id)).toBe(false)
    }
  })
})
