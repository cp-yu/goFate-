// 一次性验收：用 .env 里的真实 Jev 和 LLM 跑一段人生，打印每一轮的耗时、事件和（推一把时的）成功率组成。
// 用法：npm run verify:providers [推进轮数，默认 14]
import { createTypeSafeJudge, guardedJudge } from '../src/foundation/judge.ts'
import { createChatWriter, guardedWriter } from '../src/foundation/writer.ts'
import { advanceLife } from '../src/gameplay/advance.ts'
import { loadCatalog } from '../src/server/catalog-file.ts'
import { createLife, newSeed, offerFor, resolveTalents } from '../src/gameplay/creation.ts'
import { writeSummary } from '../src/gameplay/summary.ts'
import { loadConfig } from '../src/server/config.ts'
import { ALLOCATED_ATTRS, type Allocation } from '../src/shared/types.ts'

const rounds = Number(process.argv[2] ?? 14)
const config = loadConfig()
const catalog = loadCatalog(config.dataPath)
const deps = { catalog, judge: guardedJudge(createTypeSafeJudge(config.judge)), writer: guardedWriter(createChatWriter(config.writer)) }

const seed = newSeed()
const picks = offerFor(catalog, seed).talents.slice(0, 3).map((t) => t.id)
let left = resolveTalents(catalog, seed, picks).totalPoints
const allocation = { charm: 0, intelligence: 0, strength: 0, money: 0 } as Allocation
for (const key of ALLOCATED_ATTRS) {
  allocation[key] = Math.min(10, left)
  left -= allocation[key]
}
let life = createLife(catalog, { seed, talents: picks, allocation, traits: { ambition: -5, adventure: -5, loyalty: -5, discipline: 3, rebellion: -5 } })

const times: number[] = []
for (let i = 0; i < rounds && !life.ended; i += 1) {
  const age = life.state.props.current.age + 1
  const push = age === 12 ? '去考清华' : undefined
  const started = Date.now()
  let firstChunk = 0
  const { life: next, entry } = await advanceLife(deps, life, push, { onText: () => (firstChunk ||= Date.now() - started) })
  const ms = Date.now() - started
  times.push(ms)
  life = next
  console.log(`${String(age).padStart(3)} 岁 ${String(ms).padStart(5)}ms${firstChunk ? `（首字 ${firstChunk}ms）` : ''} [${entry.source}] ${entry.lines.join(' / ')}`)
  if (entry.push) console.log(`      推一把「${entry.push.text}」难度 ${entry.push.difficulty} ${entry.push.base}% 属性 ${entry.push.attr.key}:${entry.push.attr.delta}% 性格 ${entry.push.trait.key}:${entry.push.trait.delta}% → P=${Math.round(entry.push.p * 100)}% ${entry.push.success ? '成功' : '失败'}`)
}
const sorted = [...times].sort((a, b) => a - b)
console.log(`\n共 ${times.length} 轮：平均 ${Math.round(times.reduce((a, b) => a + b, 0) / times.length)}ms，最慢 ${sorted.at(-1)}ms`)

life = { ...life, ended: true, endReason: 'death' }
const started = Date.now()
try {
  let firstChunk = 0
  const done = await writeSummary(deps, life, { onText: () => (firstChunk ||= Date.now() - started) })
  console.log(`总结（${Date.now() - started}ms，首字 ${firstChunk}ms）：${done.summary?.title}\n${done.summary?.text}`)
} catch (error) {
  console.log(`总结失败：${error instanceof Error ? error.message : String(error)}`)
}
