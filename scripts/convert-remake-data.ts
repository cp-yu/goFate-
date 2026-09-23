import { readFile, writeFile } from 'node:fs/promises'
import { loadConfig, readDotEnv } from '../src/server/config.ts'
import { ChatCompletionsLlm } from '../src/ai/llm.ts'

interface SourceEvent {
  id: number
  event: string | null
  postEvent: string | null
  norandom: number | null
}

interface SourceTalent {
  id: number
  name: string
  desc: string | null
  INT?: number | null
  STR?: number | null
  CHR?: number | null
  MNY?: number | null
  SPR?: number | null
  RND?: number | null
}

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
  sourceRef: string
}

interface EventPools {
  'child-observation': string[]
  intervention: string[]
}

type DimensionMap = Record<string, string>

const DIMENSION_MAP: DimensionMap = { INT: 'intellect', STR: 'physique', CHR: 'charm', MNY: 'wealth', SPR: 'joy' }
const CHILD_MAX_AGE = 8
const CONFLICT_BATCH_SIZE = 10
const CONFLICT_CONCURRENCY = 4
const CONFLICT_REQUEST_TIMEOUT_MS = 90_000
const CONFLICT_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, undefined, 1)}\n`, 'utf8')
}

function transformText(raw: string | null, post: string | null): string {
  const placeholder = /\{CurrentYear\}/g
  let text = (raw ?? '').replace(placeholder, '这一年').trim()
  const postText = (post ?? '').replace(placeholder, '这一年').trim()
  if (postText !== '') text = text === '' ? postText : `${text}\n${postText}`
  return text
}

function sanitizeConflictKeys(keys: unknown): string[] {
  if (!Array.isArray(keys)) return []
  const result: string[] = []
  for (const raw of keys) {
    if (typeof raw !== 'string') continue
    const key = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    if (key !== '' && key.length <= 40 && CONFLICT_KEY_PATTERN.test(key) && !result.includes(key)) {
      result.push(key)
    }
  }
  return result
}

async function buildConverted(): Promise<{
  events: ConvertedEvent[]
  buffs: ConvertedBuff[]
  pools: EventPools
  stats: { sourceEvents: number; norandom: number; noPool: number; conflictsAssigned: number; buffsWithAdjustments: number }
}> {
  const source = await readJson<SourceEvent[]>('data/remake-source/events.json')
  const ages = await readJson<Record<string, number[]>>('data/remake-source/ages.json')
  const talents = await readJson<SourceTalent[]>('data/remake-source/talents.json')
  const cache = (await readJson<Record<string, string[]>>('data/remake-conflicts.json').catch(() => ({}))) as Record<string, string[]>

  const sourceById = new Map(source.map((event) => [event.id, event]))
  const poolIds = Object.keys(ages).map(Number).sort((left, right) => left - right)

  const events: ConvertedEvent[] = []
  for (const sourceId of poolIds) {
    const raw = sourceById.get(sourceId)
    if (!raw) throw new Error(`年龄池引用了不存在的事件 ${sourceId}`)
    const eventId = `rmk-${sourceId}`
    events.push({
      eventId,
      text: transformText(raw.event, raw.postEvent),
      conflictKeys: sanitizeConflictKeys(cache[eventId] ?? []),
      source: 'remake',
      sourceRef: String(sourceId)
    })
  }

  const pools: EventPools = { 'child-observation': [], intervention: [] }
  for (const [sourceId, ageList] of Object.entries(ages)) {
    if (ageList.some((age) => age <= CHILD_MAX_AGE)) pools['child-observation'].push(`rmk-${sourceId}`)
    if (ageList.some((age) => age > CHILD_MAX_AGE)) pools.intervention.push(`rmk-${sourceId}`)
  }

  const buffs: ConvertedBuff[] = talents.map((talent) => {
    const adjustments: Record<string, number> = {}
    for (const [sourceKey, dimensionId] of Object.entries(DIMENSION_MAP)) {
      const value = talent[sourceKey as keyof SourceTalent]
      if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
        adjustments[dimensionId] = Math.trunc(value)
      }
    }
    const name = String(talent.name ?? '').trim()
    const description = String(talent.desc ?? '').trim() || name
    return {
      id: `rmk-talent-${talent.id}`,
      name,
      description,
      ...(Object.keys(adjustments).length > 0 ? { adjustments } : {}),
      sourceRef: String(talent.id)
    }
  })

  return {
    events,
    buffs,
    pools,
    stats: {
      sourceEvents: source.length,
      norandom: source.filter((event) => event.norandom).length,
      noPool: source.length - source.filter((event) => event.norandom).length - poolIds.length,
      conflictsAssigned: events.filter((event) => event.conflictKeys.length > 0).length,
      buffsWithAdjustments: buffs.filter((buff) => buff.adjustments !== undefined).length
    }
  }
}

async function validateOutputs(): Promise<string[]> {
  const problems: string[] = []
  const ages = await readJson<Record<string, number[]>>('data/remake-source/ages.json')
  const talents = await readJson<SourceTalent[]>('data/remake-source/talents.json')
  const rules = await readJson<{ dimensions: { id: string }[]; buffs: { id: string }[] }>('data/sample-rules.json')
  const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
  const buffs = await readJson<ConvertedBuff[]>('data/remake-buffs.json')
  const pools = await readJson<EventPools>('data/remake-event-pools.json')

  const poolSourceIds = Object.keys(ages).map(Number)
  const byId = new Map(events.map((event) => [event.eventId, event]))
  if (byId.size !== events.length) problems.push('转换事件存在重复 eventId')
  if (events.length !== poolSourceIds.length) {
    problems.push(`转换事件数量 ${events.length} 与年龄池源事件数量 ${poolSourceIds.length} 不一致`)
  }
  for (const event of events) {
    if (event.text.trim() === '') problems.push(`${event.eventId} 文本为空`)
    if (event.source !== 'remake') problems.push(`${event.eventId} 来源不是 remake`)
    if (!/^\d+$/.test(event.sourceRef)) problems.push(`${event.eventId} sourceRef 不是原始数字 ID`)
    if (new Set(event.conflictKeys).size !== event.conflictKeys.length) {
      problems.push(`${event.eventId} conflictKeys 重复`)
    }
    for (const key of event.conflictKeys) {
      if (!CONFLICT_KEY_PATTERN.test(key)) problems.push(`${event.eventId} 冲突标记 ${key} 不合法`)
    }
  }
  for (const sourceId of poolSourceIds) {
    if (!byId.has(`rmk-${sourceId}`)) problems.push(`缺少 rmk-${sourceId}`)
  }
  for (const [poolName, expected] of [
    ['child-observation', poolSourceIds.filter((id) => ages[String(id)]!.some((age) => age <= CHILD_MAX_AGE))],
    ['intervention', poolSourceIds.filter((id) => ages[String(id)]!.some((age) => age > CHILD_MAX_AGE))]
  ] as const) {
    const actual = [...pools[poolName]].sort()
    const wanted = expected.map((id) => `rmk-${id}`).sort()
    if (actual.join(',') !== wanted.join(',')) problems.push(`${poolName} 池归属与源年龄数据不一致`)
  }
  const dimensionIds = new Set(rules.dimensions.map((dimension) => dimension.id))
  const baseBuffIds = new Set(rules.buffs.map((buff) => buff.id))
  if (buffs.length !== talents.length) problems.push(`Buff 数量 ${buffs.length} 与源天赋数量 ${talents.length} 不一致`)
  const buffIds = new Set(buffs.map((buff) => buff.id))
  if (buffIds.size !== buffs.length) problems.push('Buff 存在重复 id')
  for (const buff of buffs) {
    if (buff.name.trim() === '' || buff.description.trim() === '') problems.push(`${buff.id} 名称或描述为空`)
    if (baseBuffIds.has(buff.id)) problems.push(`${buff.id} 与基础 Buff 冲突`)
    for (const [dimensionId, value] of Object.entries(buff.adjustments ?? {})) {
      if (!dimensionIds.has(dimensionId)) problems.push(`${buff.id} 引用未知能力维度 ${dimensionId}`)
      if (!Number.isInteger(value)) problems.push(`${buff.id} 的 ${dimensionId} 调整不是整数`)
    }
  }
  return problems
}

async function assignConflicts(): Promise<void> {
  const config = loadConfig({ ...readDotEnv(), ...process.env })
  if (!config.llm) throw new Error('缺少 LLM 配置（.env 的 llm_api / llm_api_url / llm_model），无法执行冲突标记分配')
  const llm = new ChatCompletionsLlm(config.llm)
  const cache = (await readJson<Record<string, string[]>>('data/remake-conflicts.json').catch(() => ({}))) as Record<string, string[]>
  const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
  const pending = events.filter((event) => !(event.eventId in cache))
  console.log(`待分配冲突标记的事件：${pending.length} / ${events.length}`)

  const batches: ConvertedEvent[][] = []
  for (let index = 0; index < pending.length; index += CONFLICT_BATCH_SIZE) {
    batches.push(pending.slice(index, index + CONFLICT_BATCH_SIZE))
  }
  let cursor = 0
  let done = 0
  let failed = 0
  async function persist(): Promise<void> {
    await writeFile('data/remake-conflicts.json', `${JSON.stringify(cache, undefined, 1)}\n`, 'utf8')
  }
  async function worker(): Promise<void> {
    while (cursor < batches.length) {
      const batch = batches[cursor++]!
      const system = [
        '你是人生模拟游戏的候选事件冲突标记助手。',
        '对每条事件判断：在同一段较短时间内，它与哪些事件明显不能同时发生在同一个人身上，给出描述该主题的英文 kebab-case 冲突标记（例如 career-crisis、romance、illness、pregnancy、education、crime）。',
        '同一主题必须使用完全相同的标记；可能同时发生的事件之间不得有共同标记。',
        '大多数事件彼此不冲突，返回空数组；不确定就返回空数组。',
        '只输出 JSON：{"assign": [{"id": string, "conflictKeys": string[]}]}。'
      ].join('\n')
      const user = {
        events: batch.map((event) => ({ id: event.eventId, text: event.text.slice(0, 120) }))
      }
      try {
        const raw = (await Promise.race([
          llm.completeJson(system, user) as Promise<unknown>,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('请求超时')), CONFLICT_REQUEST_TIMEOUT_MS)
          )
        ])) as { assign?: { id?: unknown; conflictKeys?: unknown } }
        for (const entry of (raw as { assign?: { id?: unknown; conflictKeys?: unknown }[] }).assign ?? []) {
          if (typeof entry.id !== 'string') continue
          const keys = sanitizeConflictKeys(entry.conflictKeys)
          if (batch.some((event) => event.eventId === entry.id)) cache[entry.id] = keys
        }
      } catch (error) {
        failed += 1
        console.warn(`批次失败（保留未分配，可重跑补齐）：${String(error)}`)
      }
      done += 1
      if (done % 10 === 0 || done === batches.length) {
        await persist()
        console.log(`进度 ${done}/${batches.length}（失败批次 ${failed}，已缓存 ${Object.keys(cache).length}）`)
      }
    }
  }
  await Promise.all(Array.from({ length: CONFLICT_CONCURRENCY }, worker))
  await persist()
  console.log(`冲突标记缓存已更新：${Object.keys(cache).length} 条`)
}

async function main(): Promise<void> {
  const mode = process.argv[2] ?? ''
  if (mode === '--conflicts') {
    await assignConflicts()
    return
  }
  if (mode === '--verify') {
    const problems = await validateOutputs()
    if (problems.length > 0) {
      for (const problem of problems) console.error(`校验失败：${problem}`)
      process.exit(1)
    }
    const events = await readJson<ConvertedEvent[]>('data/remake-events.json')
    const buffs = await readJson<ConvertedBuff[]>('data/remake-buffs.json')
    const pools = await readJson<EventPools>('data/remake-event-pools.json')
    console.log(`转换校验通过：事件 ${events.length}（child-observation ${pools['child-observation'].length} / intervention ${pools.intervention.length}，带冲突标记 ${events.filter((event) => event.conflictKeys.length > 0).length}），Buff ${buffs.length}`)
    return
  }
  const { events, buffs, pools, stats } = await buildConverted()
  await writeJson('data/remake-events.json', events)
  await writeJson('data/remake-buffs.json', buffs)
  await writeJson('data/remake-event-pools.json', pools)
  await writeFile(
    'data/THIRD_PARTY_NOTICES.md',
    [
      '# 第三方内容来源说明',
      '',
      '`data/remake-events.json`、`data/remake-buffs.json` 与 `data/remake-event-pools.json` 由',
      '[VickScarlet/remake](https://github.com/VickScarlet/remake)（人生重开模拟器）的开放数据转换而来。',
      '',
      '## 来源与许可',
      '',
      '- 仓库：https://github.com/VickScarlet/remake （MIT License，Copyright (c) 2021-2026 神戸小鳥 and 神户小德）',
      '- 源文件：`packages/data/src/event.xlsx`、`packages/data/src/age.xlsx`、`packages/data/src/talent.xlsx`',
      '- 提取中间件：`data/remake-source/{events,ages,talents}.json`（由上述 xlsx 一次性提取）',
      '',
      '## 转换边界',
      '',
      '- 仅保留事件文本、冲突标记与年龄池归属；remake 的固定数值效果、`include`/`exclude`、branch 条件树与独立天赋规则不进入 goFate! 运行时。',
      '- 事件是否具备发生前提由 goFate! 的 Jev 判断；年龄池只做粗召回。',
      '- 天赋仅映射为 goFate! Buff 名称、描述与既有能力维度的初始调整，不引入天赋抽取、互斥或触发系统。',
      '',
      '## 许可证全文',
      '',
      '```',
      'MIT License',
      '',
      'Copyright (c) 2021-2026 神戸小鳥 and 神户小德',
      '',
      'Permission is hereby granted, free of charge, to any person obtaining a copy',
      'of this software and associated documentation files (the "Software"), to deal',
      'in the Software without restriction, including without limitation the rights',
      'to use, copy, modify, merge, publish, distribute, sublicense, and/or sell',
      'copies of the Software, and to permit persons to whom the Software is',
      'furnished to do so, subject to the following conditions:',
      '',
      'The above copyright notice and this permission notice shall be included in all',
      'copies or substantial portions of the Software.',
      '',
      'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
      'IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,',
      'FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE',
      'AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER',
      'LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,',
      'OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE',
      'SOFTWARE.',
      '```',
      ''
    ].join('\n'),
    'utf8'
  )
  console.log(
    `转换完成：源事件 ${stats.sourceEvents}（NoRandom 跳过 ${stats.norandom}，无池跳过 ${stats.noPool}）→ 转换事件 ${events.length}` +
      `（child-observation ${pools['child-observation'].length} / intervention ${pools.intervention.length}，带冲突标记 ${stats.conflictsAssigned}）` +
      `；Buff ${buffs.length}（带能力调整 ${stats.buffsWithAdjustments}）`
  )
}

main().catch((error: unknown) => {
  console.error('转换失败：', error)
  process.exit(1)
})
