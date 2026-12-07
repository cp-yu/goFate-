// 一次性验收：用 .env 里的真实 Jev 和 LLM 跑一段人生，打印每一轮的耗时与事件，最后给出汇总。
// 用法：npm run verify:providers [推进轮数，默认 40]
// 脚本在 9 岁推一个多年目标（“考上清华”），之后每个提交后按服务端同样的规则在后台生成剧情池（这里串行执行并计时）。
import { createTypeSafeJudge, guardedJudge } from '../src/foundation/judge.ts'
import { createChatWriter, guardedWriter } from '../src/foundation/writer.ts'
import { advanceLife } from '../src/gameplay/advance.ts'
import { createLife, newSeed, offerFor, resolveTalents } from '../src/gameplay/creation.ts'
import { withPool } from '../src/gameplay/pool.ts'
import { writeSummary } from '../src/gameplay/summary.ts'
import { writePoolEvents } from '../src/gameplay/story.ts'
import { loadCatalog } from '../src/server/catalog-file.ts'
import { loadConfig } from '../src/server/config.ts'
import { pushLine } from '../src/shared/format.ts'
import { ALLOCATED_ATTRS, type Allocation } from '../src/shared/types.ts'

const rounds = Number(process.argv[2] ?? 40)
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
let life = createLife(catalog, { seed, talents: picks, allocation, traits: { ambition: 3, adventure: 0, loyalty: 0, discipline: 3, rebellion: -5 } })

const idleMs: number[] = []
const llmFirstChunk: number[] = []
const poolStats: { ms: number; ok: boolean; note: string }[] = []
let fillerStreak = 0
let maxFillerStreak = 0

for (let i = 0; i < rounds && !life.ended; i += 1) {
  const age = life.state.props.current.age + 1
  const push = age === 9 ? '考上清华' : undefined
  const started = Date.now()
  let firstChunk = 0
  const advanced = await advanceLife(deps, life, push, { onText: () => (firstChunk ||= Date.now() - started) })
  const ms = Date.now() - started
  life = advanced.life
  const { entry } = advanced
  if (entry.source === 'llm' && !push) llmFirstChunk.push(firstChunk)
  if (!push && entry.source !== 'llm') idleMs.push(ms)
  fillerStreak = entry.filler ? fillerStreak + 1 : 0
  maxFillerStreak = Math.max(maxFillerStreak, fillerStreak)
  console.log(`${String(age).padStart(3)} 岁 ${String(ms).padStart(5)}ms${firstChunk ? `（首字 ${firstChunk}ms）` : ''} [${entry.source}${entry.filler ? '/填充' : ''}] ${entry.lines.join(' / ')}`)
  if (entry.push) console.log(`      ${pushLine(entry.push)}${entry.push.level !== undefined ? ` 等级 ${entry.push.level}` : ''}`)
  if (advanced.generatePool) {
    const poolStarted = Date.now()
    try {
      const events = await writePoolEvents(deps, life)
      life = withPool(life, events)
      poolStats.push({ ms: Date.now() - poolStarted, ok: true, note: events.map((event) => `${event.positive ? '+' : '-'}${event.from}～${event.to}`).join(' ') })
    } catch (error) {
      poolStats.push({ ms: Date.now() - poolStarted, ok: false, note: error instanceof Error ? error.message : String(error) })
    }
    const last = poolStats.at(-1)
    console.log(`      剧情池 ${last?.ok ? '生成' : '失败'} ${last?.ms}ms ${last?.note}`)
  }
}

const avg = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0)
console.log('\n—— 汇总 ——')
console.log(`没推且没用 LLM 的年份：${idleMs.length} 年，平均 ${avg(idleMs)}ms，最慢 ${Math.max(0, ...idleMs)}ms`)
console.log(`没推但由 LLM 当场写的年份：${llmFirstChunk.length} 年，首字平均 ${avg(llmFirstChunk)}ms`)
console.log(`填充事件最长连续 ${maxFillerStreak} 年（应不超过 1）`)
console.log(`剧情池生成：${poolStats.length} 次，成功 ${poolStats.filter((stat) => stat.ok).length} 次，平均 ${avg(poolStats.map((stat) => stat.ms))}ms`)
console.log(`推一把记录：${life.pushes.map(pushLine).join('；') || '无'}`)

life = { ...life, ended: true, endReason: 'death' }
const started = Date.now()
try {
  let firstChunk = 0
  const done = await writeSummary(deps, life, { onText: () => (firstChunk ||= Date.now() - started) })
  console.log(`总结（${Date.now() - started}ms，首字 ${firstChunk}ms）：${done.summary?.title}\n${done.summary?.text}`)
} catch (error) {
  console.log(`总结失败：${error instanceof Error ? error.message : String(error)}`)
}
