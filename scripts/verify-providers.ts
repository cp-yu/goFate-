import { performance } from 'node:perf_hooks'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig, readDotEnv } from '../src/server/config.ts'
import { TypeSafeJev } from '../src/ai/jev.ts'
import { ChatCompletionsLlm } from '../src/ai/llm.ts'
import { buildJudgmentState, judgmentQuestions, parseJudgmentAnswers, parseProfileAnswers, profileQuestions, successQuestion } from '../src/ai/questions.ts'
import { generationPrompt, parseGenerationResult, worldGenerationPrompt } from '../src/ai/prompts.ts'
import type { EventDescriptor, EventLabel, Snapshot } from '../src/shared/types.ts'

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
  protagonist: { name: '验收员', gender: '女', age: 24, personality: '好奇', desire: 40, buffs: [], abilities: {}, assets: [] },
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

    const profileContext = {
      input: { text: '开一家工坊，但不能借债', timespanId: 'y1' },
      timespanYears: 1,
      buffs: ['lucky'],
      desire: 40,
      desireMax: 100,
      labels: verifyLabels,
      readyWorlds: []
    }
    const world = { text: gameState.world, summary: gameState.world }
    const stateOf = (snapshot: Snapshot, stage: 'profile' | 'judgment') =>
      buildJudgmentState({ stage, snapshot, world, granularityYears: 1, input: profileContext.input })

    try {
      const start = performance.now()
      const answers = await jev.ask(stateOf(prototypeSnapshot(), 'profile'), profileQuestions(profileContext))
      const profile = parseProfileAnswers(answers, profileContext)
      record('jev_profile', profile.p !== null && profile.success !== null && profile.failure !== null, `首轮画像：P=${profile.p!.toFixed(3)}，处境标签 ${profile.labels.join('、')}`, Math.round(performance.now() - start))
    } catch (error) {
      record('jev_profile', false, `失败：${String(error)}`)
    }

    try {
      const short = await jev.ask(gameState, [successQuestion(profileContext.input, { ...profileContext, timespanYears: 1 })])
      const long = await jev.ask(gameState, [successQuestion(profileContext.input, { ...profileContext, timespanYears: 5 })])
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
      const layoff = {
        eventId: 'evt-layoff',
        text: '公司传出裁员的消息，你听说自己的岗位岌岌可危',
        conflictKeys: ['career-crisis'],
        source: 'remake',
        sourceRef: '900'
      } as EventDescriptor
      const sides = { autonomous: [{ event: layoff, labelFallback: false, distance: 0 }] }
      const childSnapshot = { ...prototypeSnapshot(), protagonist: { ...prototypeSnapshot().protagonist, name: '小满', age: 5 } }
      const ask = async (snapshot: Snapshot) => {
        const state = buildJudgmentState({ stage: 'judgment', snapshot, world, granularityYears: 1, input: null })
        const answers = await jev.ask(state, judgmentQuestions(null, sides))
        parseJudgmentAnswers(answers, sides)
        return answers['pick.autonomous']!.probabilities!['evt-layoff'] ?? 0
      }
      const [child, adult] = [await ask(childSnapshot), await ask(prototypeSnapshot())]
      record(
        'jev_judgment_age',
        child < adult,
        `第二轮裁员事件选择概率：5 岁=${child.toFixed(3)}，24 岁=${adult.toFixed(3)}（no_event 为保底选项）`,
        Math.round(performance.now() - start)
      )
    } catch (error) {
      record('jev_judgment_age', false, `失败：${String(error)}`)
    }
  }

  if (config.llm) {
    const llm = new ChatCompletionsLlm(config.llm)

    try {
      const start = performance.now()
      const snapshot: Snapshot = prototypeSnapshot()
      const prompt = generationPrompt({
        input: { text: '开一家工坊，但不能借债', timespanId: 'y1' },
        success: false,
        p: 0.35,
        r: 0.8,
        generateCurrentEvent: true,
        generateDerivedEvents: true,
        completionSide: 'failure',
        gameTimeYears: 24,
        granularityYears: 1,
        protagonist: snapshot.protagonist,
        npcs: snapshot.npcs,
        relationships: snapshot.relationships,
        history: [{ gameTimeYears: 22, text: '曾两次尝试小生意' }],
        declarations: [],
        world: gameState.world,
        knownConflictKeys: [{ key: 'market', meaning: '商业竞争类事件' }],
        eventLabels: verifyLabels,
        dimensions: [{ id: 'joy', name: '快乐' }],
        judgment: {
          autonomousEventId: null,
          successEventId: null,
          failureEventId: null,
          needsDerivedEvents: true,
          needsWorldGeneration: false
        },
        selectedEvents: [],
        usedLabelIds: [...new Set(verifyLabels.map((label) => label.id))]
      })
      const raw = await llm.completeJson(prompt.system, prompt.user)
      const draft = parseGenerationResult(
        raw,
        { conflictKeys: ['market'], labels: verifyLabels, dimensionIds: ['joy'], usedLabelIds: [] },
        { generateCurrentEvent: true, generateDerivedEvents: true, requireCurrentEvent: true }
      )
      const derivedFuture = draft.derivedEvents.every((event) => event.text.length > 0)
      record(
        'llm_generation',
        draft.currentEvent !== null && draft.currentEvent.text.length > 0 && derivedFuture,
        `单次生成：失败侧即时事件「${(draft.currentEvent?.text ?? '').slice(0, 24)}…」，效果 ${draft.effects.length} 条，衍生 ${draft.derivedEvents.length} 个`,
        Math.round(performance.now() - start)
      )
    } catch (error) {
      record('llm_generation', false, `失败：${String(error)}`)
    }

    try {
      const prompt = worldGenerationPrompt({ previousWorld: gameState.world, sourceSummary: '港口城市入秋 · 一次失败的开工坊尝试' })
      const raw = await llm.completeJson(prompt.system, prompt.user)
      const { text, summary } = raw as { text?: unknown; summary?: unknown }
      const ok = typeof text === 'string' && text.length > 20 && typeof summary === 'string' && summary.trim() !== ''
      record('llm_world', ok, `世界文本 ${typeof text === 'string' ? text.length : 0} 字，摘要 ${typeof summary === 'string' ? summary.length : 0} 字`)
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

const verifyLabels: EventLabel[] = [
  { id: 'career', name: '职业与事业', parentId: null },
  { id: 'career-startup', name: '创业', parentId: 'career' },
  { id: 'family', name: '家庭与亲人', parentId: null }
]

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
