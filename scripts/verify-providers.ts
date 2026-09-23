import { performance } from 'node:perf_hooks'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig, readDotEnv } from '../src/server/config.ts'
import { TypeSafeJev } from '../src/ai/jev.ts'
import { ChatCompletionsLlm } from '../src/ai/llm.ts'
import { buildStateContext, askCandidateWeights, contributionQuestions, countQuestion, matchQuestion, successQuestion, eventEligibilityQuestion, generationRoutingQuestions } from '../src/ai/questions.ts'
import { generationPrompt, parseGenerationResult, worldGenerationPrompt } from '../src/ai/prompts.ts'
import type { EventDescriptor, Snapshot } from '../src/shared/types.ts'
import type { JevQuestion } from '../src/ai/ports.ts'

interface CheckResult {
  id: string
  passed: boolean
  detail: string
  latencyMs?: number
}

const results: CheckResult[] = []

function record(id: string, passed: boolean, detail: string, latencyMs?: number): void {
  results.push({ id, passed, detail, latencyMs })
  console.error(`${passed ? '✓' : '✗'} ${id}${latencyMs ? `（${latencyMs}ms）` : ''}：${detail}`)
}

const gameState = {
  protagonist: { name: '验收员', age: 24, personality: '好奇', desire: 40 },
  world: '港口城市的雨季，码头灯火通明。',
  history: [{ gameTimeYears: 2, text: '在出版社工作两年' }]
}

async function main(): Promise<void> {
  const config = loadConfig({ ...readDotEnv(), ...process.env })
  const report = {
    timestamp: new Date().toISOString(),
    providers: {
      typeSafe: config.typeSafeApi ? { model: config.typeSafeApi.model } : null,
      llm: config.llm ? { model: config.llm.model } : null
    },
    checks: results,
    allPassed: false
  }

  if (!config.typeSafeApi) {
    record('config', false, 'TypeSafe 未配置（需要 TYPE_SAFE_API_URL / TYPE_SAFE_API_KEY 或主机别名键）')
  }
  if (!config.llm) {
    record('config-llm', false, 'LLM 未配置（需要 LLM_BASE_URL / LLM_API_KEY 或主机别名键）')
  }

  if (config.typeSafeApi) {
    const jev = new TypeSafeJev(config.typeSafeApi)

    try {
      const start = performance.now()
      const answers = await jev.ask('1 加 1 是否等于 2？', [{ id: 'sanity', type: 'noul', instructions: '这句话描述的算式正确吗？' }])
      const noul = answers['sanity']!.noul!
      record('jev_smoke', noul >= 0.5, `常识判断 noul=${noul.toFixed(3)}`, Math.round(performance.now() - start))
    } catch (error) {
      record('jev_smoke', false, `失败：${String(error)}`)
    }

    try {
      const start = performance.now()
      const questions: JevQuestion[] = [
        countQuestion({ ...sampleRulesLike(), eventCountOptions: sampleRulesLike().eventCountOptions } as never, false),
        matchQuestion({ text: '开一家工坊', constraints: ['不能借债'], timespanId: 'y1' }, []),
        successQuestion({ text: '开一家工坊', constraints: ['不能借债'], timespanId: 'y1' }, 1),
        ...contributionQuestions(sampleRulesLike(), { success: false, events: ['摆摊失败'] })
      ]
      const answers = await jev.ask(buildStateContext(prototypeSnapshot(), gameState.world, 1), questions)
      const ids = Object.keys(answers)
      const typed = ids.every((id) => ['choice', 'noul', 'score'].includes(answers[id]!.type))
      record('jev_batch', ids.length === questions.length && typed, `同批 ${ids.length} 个类型化答案`, Math.round(performance.now() - start))
    } catch (error) {
      record('jev_batch', false, `失败：${String(error)}`)
    }

    try {
      const short = await jev.ask(gameState, [successQuestion({ text: '开一家工坊', constraints: ['不能借债'], timespanId: 'y1' }, 1)])
      const long = await jev.ask(gameState, [successQuestion({ text: '开一家工坊', constraints: ['不能借债'], timespanId: 'y1' }, 5)])
      const pShort = short['success']!.noul!
      const pLong = long['success']!.noul!
      record(
        'jev_timespans',
        Number.isFinite(pShort) && Number.isFinite(pLong),
        `不同时间跨度的 P：1 年=${pShort.toFixed(3)}，5 年=${pLong.toFixed(3)}（仅记录，不宣称校准）`
      )
    } catch (error) {
      record('jev_timespans', false, `失败：${String(error)}`)
    }

    try {
      const start = performance.now()
      const layoff: EventDescriptor = {
        eventId: 'evt-layoff',
        text: '公司传出裁员的消息，你听说自己的岗位岌岌可危',
        conflictKeys: ['career-crisis'],
        source: 'remake',
        sourceRef: '900'
      }
      const childSnapshot = { ...prototypeSnapshot(), protagonist: { ...prototypeSnapshot().protagonist, name: '小满', age: 5 } }
      const childState = buildStateContext(childSnapshot, gameState.world, 1)
      const adultState = buildStateContext(prototypeSnapshot(), gameState.world, 1)
      const question = eventEligibilityQuestion(layoff)
      const answers = await jev.ask(adultState, [question, ...generationRoutingQuestions().slice(0, 1)])
      const childAnswers = await jev.ask(childState, [question])
      const adultNoul = answers[question.id]!.noul!
      const childNoul = childAnswers[question.id]!.noul!
      record(
        'jev_eligibility_age',
        childNoul < adultNoul && adultNoul >= 0.5,
        `裁员事件发生前提：5 岁=${childNoul.toFixed(3)}，24 岁=${adultNoul.toFixed(3)}（阈值校准证据，阈值初值 0.5）`,
        Math.round(performance.now() - start)
      )
    } catch (error) {
      record('jev_eligibility_age', false, `失败：${String(error)}`)
    }

    try {
      const routing = generationRoutingQuestions()
      const answers = await jev.ask(buildStateContext(prototypeSnapshot(), gameState.world, 1), routing)
      const typed = routing.every((question) => typeof answers[question.id]?.noul === 'number')
      record('jev_routing', typed, '三个 LLM 生成路由 Noul 返回类型化数值')
    } catch (error) {
      record('jev_routing', false, `失败：${String(error)}`)
    }

    try {
      const start = performance.now()
      const candidates = Array.from({ length: 300 }, (_, index) => ({
        eventId: `evt-${String(index).padStart(3, '0')}`,
        text: `候选事件 ${index}：城市生活的不同切面`,
        conflictKeys: [],
        source: 'sample' as const
      }))
      const weights = await askCandidateWeights(buildStateContext(prototypeSnapshot(), gameState.world, 1), jev, candidates)
      const total = Object.values(weights).reduce((sum, value) => sum + value, 0)
      record(
        'jev_tree',
        Object.keys(weights).length === 300 && Math.abs(total - 1) < 0.01,
        `300 个候选全覆盖，权重总和=${total.toFixed(4)}`,
        Math.round(performance.now() - start)
      )
    } catch (error) {
      record('jev_tree', false, `失败：${String(error)}`)
    }
  }

  if (config.llm) {
    const llm = new ChatCompletionsLlm(config.llm)

    try {
      const start = performance.now()
      const snapshot: Snapshot = prototypeSnapshot()
      const prompt = generationPrompt({
        input: { text: '开一家工坊', constraints: ['不能借债'], timespanId: 'y1' },
        success: false,
        p: 0.35,
        r: 0.8,
        generateCurrentEvent: true,
        generateDerivedEvents: true,
        gameTimeYears: 24,
        granularityYears: 1,
        protagonist: snapshot.protagonist,
        npcs: snapshot.npcs,
        relationships: snapshot.relationships,
        recentHistory: ['曾两次尝试小生意'],
        world: gameState.world,
        knownConflictKeys: [{ key: 'market', meaning: '商业竞争类事件' }],
        dimensions: [{ id: 'joy', name: '快乐' }]
      })
      const raw = await llm.completeJson(prompt.system, prompt.user)
      const draft = parseGenerationResult(raw, ['market'], true)
      const keepsFailure = !/顺利开张|大获成功/.test(draft.narrative)
      const derivedFuture = draft.derivedEvents.every((event) => event.text.length > 0)
      record(
        'llm_generation',
        draft.currentEvent !== null && draft.narrative.length > 0 && keepsFailure && derivedFuture,
        `单次生成：当前事件「${(draft.currentEvent?.text ?? '').slice(0, 24)}…」，叙事 ${draft.narrative.length} 字，效果 ${draft.effects.length} 条，衍生 ${draft.derivedEvents.length} 个（失败语境未被改写=${keepsFailure}）`,
        Math.round(performance.now() - start)
      )
    } catch (error) {
      record('llm_generation', false, `失败：${String(error)}`)
    }

    try {
      const prompt = worldGenerationPrompt({ previousWorld: gameState.world, sourceSummary: '24 件事 · 一次失败的开工坊尝试' })
      const raw = await llm.completeJson(prompt.system, prompt.user)
      const text = (raw as { text?: unknown }).text
      record('llm_world', typeof text === 'string' && text.length > 20, `世界文本 ${typeof text === 'string' ? text.length : 0} 字`)
    } catch (error) {
      record('llm_world', false, `失败：${String(error)}`)
    }
  }

  report.checks = results
  report.allPassed = results.length > 0 && results.every((result) => result.passed)
  const reportDir = join(process.cwd(), '.xirang', 'changes', 'expand-event-driven-life', 'verification')
  await mkdir(reportDir, { recursive: true })
  await writeFile(join(reportDir, 'verify-providers-report.json'), JSON.stringify(report, null, 2), 'utf8')
  console.error(`报告已写入 .xirang/changes/expand-event-driven-life/verification/verify-providers-report.json（不含任何密钥）`)
  if (!report.allPassed) {
    console.error('验收未通过：存在失败或未满足的检查。')
    process.exit(1)
  }
  console.error('供应商验收通过。')
}

function sampleRulesLike() {
  return {
    formatVersion: 1 as const,
    dimensions: [
      { id: 'joy', name: '快乐', min: 0, max: 10, start: 5 }
    ],
    personalities: ['好奇'],
    buffs: [],
    desireMax: 100,
    contributionDeltas: [-2, -1, 0, 1, 2],
    timespans: [{ id: 'y1', name: '1 年', years: 1 }],
    eventCountOptions: [
      { id: 'few', name: '一两件事', min: 1, max: 2 },
      { id: 'busy', name: '多事之秋', min: 2, max: 4 }
    ],
    startWorld: { id: 'w0', text: '港口城市' }
  }
}

function prototypeSnapshot() {
  return {
    protagonist: {
      ...gameState.protagonist,
      buffs: ['lucky'],
      abilities: { joy: 5 },
      assets: []
    },
    npcs: [],
    relationships: [],
    history: gameState.history,
    declarations: [],
    pendingEffects: [],
    candidateEventIds: [],
    reachableWorldVersionIds: []
  }
}

void main()
