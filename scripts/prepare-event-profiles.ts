// 离线事件画像准备：LLM 产出标签根层级与画像/效果（写入 .tmp/event-profiles 暂存），
// Jev 从封闭标签库标注事件，校验全部通过后才写入 data/。
//   --export             导出待处理事件批次
//   --check              结构校验暂存的标签与画像批次
//   --assign             用 Jev 为事件标注标签（读取 .env 的 TypeSafe 配置，可断点续跑）
//   --commit             合并暂存结果，严格校验后写入 data/event-profiles.json 与 data/sample-events.json
//   --validate           校验已交付数据
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig, readDotEnv } from '../src/server/config.ts'
import { TypeSafeJev } from '../src/ai/jev.ts'
import { ChatCompletionsLlm } from '../src/ai/llm.ts'
import type { JevQuestion } from '../src/ai/ports.ts'
import { loadStaticCatalog, type EventProfileFile } from '../src/storage/event-files.ts'
import {
  labelLineage,
  validateLabelLibrary,
  validateRangeProfile,
  validateRuleConfig,
  validateStaticData
} from '../src/shared/schema.ts'
import type { EventLabel, EventStaticData } from '../src/shared/types.ts'

const WORK = '.tmp/event-profiles'
const BATCH_SIZE = 50
// TypeSafe 单次请求受 token 上限约束（实测约 7–9 万字符即 max_tokens_exceeded）：按实际序列化体量装箱
const JEV_REQUEST_BUDGET = 60_000
const JEV_CONCURRENCY = 4
const MAX_LABELS = 254

interface RawEvent {
  eventId: string
  text: string
  [key: string]: unknown
}

type ProfileEntry = Omit<EventStaticData, 'labels'>

const readJson = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, 'utf8')) as T
const writeJson = (path: string, value: unknown) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')

async function loadRules() {
  const config = loadConfig({ ...readDotEnv(), ...process.env })
  const rules = validateRuleConfig(await readJson(join(config.dataDir, 'sample-rules.json')))
  return { config, dimensionIds: rules.dimensions.map((dimension) => dimension.id) }
}

async function sourceEvents(dataDir: string): Promise<{ samples: RawEvent[]; remakes: RawEvent[] }> {
  return {
    samples: await readJson<RawEvent[]>(join(dataDir, 'sample-events.json')),
    remakes: await readJson<RawEvent[]>(join(dataDir, 'remake-events.json'))
  }
}

async function generateLabels(): Promise<void> {
  const { config } = await loadRules()
  if (!config.llm) throw new Error('.env 缺少 LLM 配置（LLM_BASE_URL、LLM_MODEL、LLM_API_KEY）')
  const { samples, remakes } = await sourceEvents(config.dataDir)
  const llm = new ChatCompletionsLlm(config.llm)
  const raw = await llm.completeJson(
    '你为人生模拟游戏建立封闭事件标签库。只返回 JSON，不要解释。',
    {
      task: '根据全部事件文本建立可复用的显式标签树，标签要具体、互斥关系清楚，事件只能引用叶子标签。',
      events: [...samples, ...remakes].map(({ eventId, text }) => ({ eventId, text }))
    }
  )
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { labels?: unknown }).labels)) {
    throw new Error('LLM 根标签响应必须包含 labels 数组')
  }
  const labels = validateLabelLibrary((raw as { labels: unknown[] }).labels)
  if (labels.size === 0 || labels.size > MAX_LABELS) throw new Error(`LLM 根标签数量必须在 1-${MAX_LABELS} 之间`)
  await mkdir(WORK, { recursive: true })
  await writeJson(join(WORK, 'labels.json'), [...labels.values()])
  console.log(`✓ LLM 已生成并校验 ${labels.size} 个根/叶子标签 → ${WORK}/labels.json`)
}

async function generateProfiles(): Promise<void> {
  const { config, dimensionIds } = await loadRules()
  if (!config.llm) throw new Error('.env 缺少 LLM 配置（LLM_BASE_URL、LLM_MODEL、LLM_API_KEY）')
  const labels = await stagedLabels()
  const criteria = labelCriteria(labels)
  const { samples, remakes } = await sourceEvents(config.dataDir)
  const events = [...samples, ...remakes].map(({ eventId, text }) => ({ eventId, text }))
  const llm = new ChatCompletionsLlm(config.llm)
  const outputs: Record<string, Record<string, unknown>> = {}
  for (let start = 0; start < events.length; start += BATCH_SIZE) {
    const batch = events.slice(start, start + BATCH_SIZE)
    const raw = await llm.completeJson(
      '你为人生模拟游戏生成静态事件画像。只返回 JSON 对象，不要解释。',
      {
        task: '为每个事件生成 contextProfile、outcomeProfile 和每个能力维度的整数 effects。画像六轴必须为 0-10 整数或 [min,max] 区间；标签从封闭叶子标签中选择。',
        labels: criteria,
        dimensions: dimensionIds,
        events: batch
      }
    )
    if (!raw || typeof raw !== 'object') throw new Error(`批次 ${start} 的画像响应不是对象`)
    const records = raw as Record<string, unknown>
    for (const event of batch) {
      const entry = records[event.eventId]
      if (!entry || typeof entry !== 'object') throw new Error(`批次 ${start} 缺少事件 ${event.eventId} 的画像`)
      const value = entry as Record<string, unknown>
      const effects = value.effects
      if (!effects || typeof effects !== 'object' || Object.keys(effects).length !== dimensionIds.length || dimensionIds.some((id) => !Number.isInteger((effects as Record<string, unknown>)[id]))) {
        throw new Error(`事件 ${event.eventId} 的 effects 必须恰好覆盖全部能力维度`)
      }
      validateRangeProfile(value.contextProfile, `事件 ${event.eventId} 处境画像`)
      validateRangeProfile(value.outcomeProfile, `事件 ${event.eventId} 结果画像`)
      outputs[event.eventId] = { contextProfile: value.contextProfile, outcomeProfile: value.outcomeProfile, effects }
    }
    console.log(`已生成并校验画像 ${Math.min(start + BATCH_SIZE, events.length)} / ${events.length}`)
  }
  await mkdir(join(WORK, 'profiles'), { recursive: true })
  for (let start = 0; start < events.length; start += BATCH_SIZE) {
    const batch = events.slice(start, start + BATCH_SIZE)
    const name = `batch-${String(Math.floor(start / BATCH_SIZE)).padStart(3, '0')}.json`
    await writeJson(join(WORK, 'profiles', name), Object.fromEntries(batch.map(({ eventId }) => [eventId, outputs[eventId]])))
  }
  console.log(`✓ LLM 已生成并校验 ${events.length} 个事件画像 → ${WORK}/profiles`)
}

async function generate(): Promise<void> {
  await generateLabels()
  await exportBatches()
  await generateProfiles()
}

async function exportBatches(): Promise<void> {
  const { config } = await loadRules()
  const { samples, remakes } = await sourceEvents(config.dataDir)
  const events = [...samples, ...remakes].map((event) => ({ eventId: event.eventId, text: event.text }))
  await mkdir(join(WORK, 'batches'), { recursive: true })
  await mkdir(join(WORK, 'profiles'), { recursive: true })
  for (let index = 0; index * BATCH_SIZE < events.length; index += 1) {
    const name = `batch-${String(index).padStart(3, '0')}.json`
    await writeJson(join(WORK, 'batches', name), events.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE))
  }
  console.log(`已导出 ${events.length} 个事件，${Math.ceil(events.length / BATCH_SIZE)} 个批次 → ${WORK}/batches`)
}

async function stagedLabels(): Promise<Map<string, EventLabel>> {
  const labels = validateLabelLibrary(await readJson(join(WORK, 'labels.json')))
  if (labels.size > MAX_LABELS) throw new Error(`标签共 ${labels.size} 个，超过单个 Choice 上限 ${MAX_LABELS}`)
  return labels
}

/** 读取全部画像批次并结构校验；返回按事件 id 索引的画像与效果 */
async function stagedProfiles(dimensionIds: readonly string[]): Promise<{ profiles: Map<string, ProfileEntry>; errors: string[] }> {
  const profiles = new Map<string, ProfileEntry>()
  const errors: string[] = []
  const batchNames = (await readdir(join(WORK, 'batches'))).sort()
  for (const name of batchNames) {
    const batch = await readJson<RawEvent[]>(join(WORK, 'batches', name))
    let output: Record<string, unknown>
    try {
      output = await readJson(join(WORK, 'profiles', name))
    } catch {
      errors.push(`${name}：缺少画像输出`)
      continue
    }
    for (const event of batch) {
      const entry = output[event.eventId] as Record<string, unknown> | undefined
      try {
        if (!entry) throw new Error('缺少条目')
        const effects = entry.effects as Record<string, unknown> | undefined
        if (!effects || Object.keys(effects).length !== dimensionIds.length || dimensionIds.some((id) => !Number.isInteger(effects[id]))) {
          throw new Error(`effects 必须恰好包含整数维度 ${dimensionIds.join('/')}`)
        }
        profiles.set(event.eventId, {
          contextProfile: validateRangeProfile(entry.contextProfile, '处境画像'),
          outcomeProfile: validateRangeProfile(entry.outcomeProfile, '结果画像'),
          effects: effects as Record<string, number>
        })
      } catch (error) {
        errors.push(`${name} ${event.eventId}：${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  return { profiles, errors }
}

async function check(): Promise<void> {
  const { dimensionIds } = await loadRules()
  const labels = await stagedLabels()
  const roots = [...labels.values()].filter((label) => label.parentId === null)
  console.log(`✓ 标签 ${labels.size} 个（根 ${roots.length} 个）`)
  const { profiles, errors } = await stagedProfiles(dimensionIds)
  console.log(`✓ 画像 ${profiles.size} 个`)
  if (errors.length > 0) {
    console.error(`✗ ${errors.length} 处问题：\n${errors.slice(0, 40).join('\n')}`)
    process.exit(1)
  }
}

/** 事件只保存叶子标签：Jev 只从叶子中选择，选项显示完整父链 */
function labelCriteria(labels: Map<string, EventLabel>): Record<string, string> {
  const parents = new Set([...labels.values()].map((label) => label.parentId))
  return Object.fromEntries(
    [...labels.keys()]
      .filter((id) => !parents.has(id))
      .map((id) => [id, labelLineage(labels, id).reverse().map((item) => labels.get(item)!.name).join(' / ')])
  )
}

function labelQuestions(event: RawEvent, criteria: Record<string, string>): JevQuestion[] {
  return [
    {
      id: `ctx.${event.eventId}`,
      type: 'choice',
      instructions: {
        question: '人生模拟中，这件事通常发生在主角处于哪一类人生处境时？选择最贴切、最具体的处境标签。',
        event: event.text
      },
      criteria
    },
    {
      id: `out.${event.eventId}`,
      type: 'choice',
      instructions: {
        question: '这件事本身属于哪一类行动或结果？选择最贴切、最具体的事件标签。',
        event: event.text
      },
      criteria
    }
  ]
}


async function assign(): Promise<void> {
  const { config } = await loadRules()
  if (!config.typeSafeApi) throw new Error('.env 缺少 TypeSafe 配置（type_safe_api / type_safe_api_url）')
  const jev = new TypeSafeJev(config.typeSafeApi)
  const labels = await stagedLabels()
  const criteria = labelCriteria(labels)
  const assignedPath = join(WORK, 'assigned.json')
  const assigned: Record<string, string[]> = await readJson<Record<string, string[]>>(assignedPath).catch(() => ({}))
  const events: RawEvent[] = []
  for (const name of (await readdir(join(WORK, 'batches'))).sort()) {
    events.push(...(await readJson<RawEvent[]>(join(WORK, 'batches', name))))
  }
  const pending = events.filter((event) => !assigned[event.eventId]?.every((id) => id in criteria))
  console.log(`待标注 ${pending.length} / ${events.length}`)
  const chunks: RawEvent[][] = []
  let chunk: RawEvent[] = []
  let size = 0
  for (const event of pending) {
    const cost = JSON.stringify(labelQuestions(event, criteria)).length
    if (chunk.length > 0 && size + cost > JEV_REQUEST_BUDGET) {
      chunks.push(chunk)
      chunk = []
      size = 0
    }
    chunk.push(event)
    size += cost
  }
  if (chunk.length > 0) chunks.push(chunk)
  console.log(`共 ${chunks.length} 个请求`)
  let done = 0
  let failures = 0
  const worker = async () => {
    for (let chunk = chunks.shift(); chunk; chunk = chunks.shift()) {
      try {
        const answers = await jev.ask({ task: '为人生模拟游戏的事件从封闭标签库中选择标签' }, chunk.flatMap((event) => labelQuestions(event, criteria)))
        for (const event of chunk) {
          const picks = [answers[`ctx.${event.eventId}`]!.choice!, answers[`out.${event.eventId}`]!.choice!]
          assigned[event.eventId] = [...new Set(picks)]
        }
        done += chunk.length
        await writeJson(assignedPath, assigned)
        console.log(`已标注 ${done} / ${pending.length}`)
      } catch (error) {
        failures += 1
        console.error(`批次失败（稍后重跑 --assign 续标）：${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: JEV_CONCURRENCY }, worker))
  if (failures > 0) process.exit(1)
}

async function commit(): Promise<void> {
  const { config, dimensionIds } = await loadRules()
  const labels = await stagedLabels()
  const { profiles, errors } = await stagedProfiles(dimensionIds)
  const assigned = await readJson<Record<string, string[]>>(join(WORK, 'assigned.json'))
  const { samples, remakes } = await sourceEvents(config.dataDir)
  const context = { labels, dimensionIds }
  const build = (event: RawEvent): EventStaticData | null => {
    const profile = profiles.get(event.eventId)
    if (!profile || !assigned[event.eventId]) {
      errors.push(`${event.eventId}：缺少画像或标签`)
      return null
    }
    try {
      return validateStaticData({ ...profile, labels: assigned[event.eventId] }, context, `事件 ${event.eventId} `)
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
      return null
    }
  }
  const remakeStatic: Record<string, EventStaticData> = {}
  for (const event of remakes) {
    const data = build(event)
    if (data) remakeStatic[event.eventId] = data
  }
  const sampleStatic = samples.map((event) => {
    const { contextProfile: _c, outcomeProfile: _o, labels: _l, effects: _e, ...base } = event
    const data = build(event)
    return data ? { ...base, ...data } : null
  })
  if (errors.length > 0) {
    console.error(`✗ ${errors.length} 个事件未通过，未写入任何数据文件：\n${errors.slice(0, 40).join('\n')}`)
    process.exit(1)
  }
  const file: EventProfileFile = { formatVersion: 1, labels: [...labels.values()], events: remakeStatic }
  await writeJson(join(config.dataDir, 'event-profiles.json'), file)
  await writeJson(join(config.dataDir, 'sample-events.json'), sampleStatic)
  console.log(`✓ 已写入 ${labels.size} 个标签、${Object.keys(remakeStatic).length} 个 remake 事件与 ${samples.length} 个样例事件`)
}

async function validate(): Promise<void> {
  const { config, dimensionIds } = await loadRules()
  try {
    const { labels, sampleEvents, remakeEvents } = await loadStaticCatalog(config.dataDir, dimensionIds)
    if (labels.length > MAX_LABELS) throw new Error(`标签共 ${labels.length} 个，超过单个 Choice 上限 ${MAX_LABELS}`)
    console.log(`✓ 标签 ${labels.length} 个；样例事件 ${sampleEvents.length} 个；remake 事件 ${remakeEvents.length} 个，全部带完整静态数据`)
  } catch (error) {
    console.error(`✗ 校验失败：${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}

const modes: Record<string, () => Promise<void>> = {
  '--generate-labels': generateLabels,
  '--generate-profiles': generateProfiles,
  '--generate': generate,
  '--export': exportBatches,
  '--check': check,
  '--assign': assign,
  '--commit': commit,
  '--validate': validate
}

const run = modes[process.argv[2] ?? '']
if (!run) {
  console.error(`用法：node scripts/prepare-event-profiles.ts ${Object.keys(modes).join(' | ')}`)
  process.exit(1)
}
run().catch((error: unknown) => {
  console.error('执行失败：', error)
  process.exit(1)
})
