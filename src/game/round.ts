import {
  askCandidateWeights,
  askEventEligibility,
  buildStateContext,
  contributionQuestions,
  generationRoutingQuestions,
  matchFailureQuestion,
  matchSuccessQuestion,
  routingFromAnswers,
  successQuestion,
  worldQuestion
} from '../ai/questions.ts'
import { generationPrompt, historyTexts, knownConflictKeys, parseGenerationResult } from '../ai/prompts.ts'
import type { JevPort, LlmPort, JevQuestion } from '../ai/ports.ts'
import { eligibleWeightTotal, filterEligible, pickMostLikely, recallByPool, selectEventPool } from './events.ts'
import type { RandomSource } from './random.ts'
import { rollCheck } from './roll.ts'
import { observationOver, resolveTimespanYears } from './time.ts'
import { getSnapshot, synthesizeSnapshot } from './state.ts'
import type { CompletedNode, CheckEventRef, ContributionAnswer, EventPoolId, EventPools, PendingPhase, PendingRound, RuleConfig, RoundInput, RoundRecord, SaveDocument, Snapshot } from '../shared/types.ts'

export type PendingPhaseName = PendingRound['phase']

export class RoundError extends Error {
  phase: PendingPhaseName
  constructor(phase: PendingPhaseName, message: string) {
    super(message)
    this.phase = phase
    this.name = 'RoundError'
  }
}

export interface RoundProgress {
  requestId: string
  step: number
  totalSteps: number
  phase: PendingPhase
}

export interface RoundEnvironment {
  rules: RuleConfig
  jev: JevPort
  llm: LlmPort
  random: RandomSource
  idGen: () => string
  now: () => Date
  persist: (mutator: (document: SaveDocument) => SaveDocument) => Promise<SaveDocument>
  eventPools?: EventPools
  progress?: (progress: RoundProgress) => void
  progressStep?: number
  progressTotal?: number
  onCommit?: (result: SaveDocument) => void
}

export interface AdvanceRequest {
  text?: string
  constraints?: string[]
  timespanId: string
  totalTimespanId?: string
  poolId?: EventPoolId
}

function currentNode(document: SaveDocument): CompletedNode {
  const node = document.nodes.find((item) => item.nodeId === document.currentNodeId)
  if (!node) throw new RoundError('判断', '存档缺少当前完成节点')
  return node
}

function currentWorldText(document: SaveDocument): string {
  const node = currentNode(document)
  return worldTextOf(document, node.worldVersionId)
}

function worldTextOf(document: SaveDocument, worldVersionId: string): string {
  return document.worldVersions.find((world) => world.worldVersionId === worldVersionId)?.text ?? ''
}

function withPending(document: SaveDocument, pending: PendingRound): SaveDocument {
  return { ...document, pendingRound: pending, updatedAt: new Date().toISOString() }
}

export async function startRound(document: SaveDocument, request: AdvanceRequest, env: RoundEnvironment): Promise<SaveDocument> {
  if (document.pendingRound) {
    throw new RoundError(document.pendingRound.phase, '同一分支已有进行中的一轮，请等待完成或使用重试')
  }
  const node = currentNode(document)
  const snapshot = node.snapshot
  const text = request.text?.trim() ?? ''
  const input: RoundInput | null =
    text === ''
      ? null
      : {
          text,
          constraints: (request.constraints ?? []).map((item) => item.trim()).filter((item) => item !== ''),
          timespanId: request.timespanId
        }
  if (input && !observationOver(snapshot.protagonist.age)) {
    throw new RoundError('判断', '观察期内（9 岁前）不能介入，只能旁观或推进时间')
  }
  const timespanYears = resolveTimespanYears(env.rules, request.timespanId)
  const poolId =
    request.poolId ??
    (env.eventPools ? selectEventPool(env.eventPools, snapshot.protagonist.age) : null)
  const now = env.now().toISOString()
  const pending: PendingRound = {
    roundId: env.idGen(),
    startNodeId: node.nodeId,
    poolId,
    phase: '判断',
    updatedAt: now,
    error: null,
    input,
    timespanYears,
    worldVersionId: node.worldVersionId,
    adoptedWorldVersionId: null,
    eventEligibility: null,
    eventWeights: null,
    needsCurrentEventGeneration: null,
    needsDerivedEvents: null,
    needsWorldGeneration: null,
    autonomousEventIds: [],
    matchSuccessEventId: null,
    matchFailureEventId: null,
    check: null,
    generatedEvent: null,
    selectedAutonomousIds: null,
    narration: null,
    llmEffects: null,
    derivedEvents: null,
    newNpcs: null,
    contributions: null,
    snapshotB: null
  }
  return advanceRound(await persistPending(withPending(document, pending), env), env)
}

export async function retryRound(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  if (!document.pendingRound) {
    throw new RoundError('判断', '没有待重试的进行中轮次')
  }
  return advanceRound(document, env)
}

export async function runAdvanceRequest(document: SaveDocument, request: AdvanceRequest, env: RoundEnvironment): Promise<SaveDocument> {
  const granularityYears = resolveTimespanYears(env.rules, request.timespanId)
  const totalYears = resolveTimespanYears(env.rules, request.totalTimespanId ?? request.timespanId)
  if (totalYears < granularityYears || totalYears % granularityYears !== 0) {
    throw Object.assign(
      new Error(`单次推进时间（${totalYears} 年）必须是模拟时间颗粒度（${granularityYears} 年）的正整数倍`),
      { code: 'invalid_field' }
    )
  }
  const steps = totalYears / granularityYears
  const currentNode = document.nodes.find((item) => item.nodeId === document.currentNodeId)
  if (!currentNode) throw new RoundError('判断', '存档缺少当前完成节点')
  const requestPoolId = env.eventPools ? selectEventPool(env.eventPools, currentNode.snapshot.protagonist.age) : undefined
  let current = document
  for (let step = 1; step <= steps; step += 1) {
    if (current.pendingRound) break
    env.progressStep = step
    env.progressTotal = steps
    current = await startRound(
      current,
      {
        text: step === 1 ? request.text : undefined,
        constraints: step === 1 ? request.constraints : undefined,
        timespanId: request.timespanId,
        poolId: requestPoolId
      },
      env
    )
    env.onCommit?.(current)
  }
  return current
}

async function persistPending(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const saved = await env.persist((current) => {
    if (current.pendingRound && current.pendingRound.roundId !== document.pendingRound?.roundId) {
      throw new RoundError(document.pendingRound!.phase, '存档的进行中轮次已被其他操作改变')
    }
    return withPending(current, document.pendingRound!)
  })
  const pending = document.pendingRound
  if (pending && env.progress) {
    env.progress({
      requestId: pending.roundId,
      step: env.progressStep ?? 1,
      totalSteps: env.progressTotal ?? 1,
      phase: pending.phase
    })
  }
  return saved
}

async function advanceRound(input: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  let document = input
  let guard = 0
  while (document.pendingRound && guard < 16) {
    guard += 1
    const pending = document.pendingRound!
    try {
      switch (pending.phase) {
        case '判断':
          document = await runJudgment(document, env)
          break
        case '补全':
          document = await runCompletion(document, env)
          break
        case '选择':
          document = pending.selectedAutonomousIds === null ? await runSelection(document, env) : await markPhase(document, '演绎')
          break
        case '演绎':
          document = await runNarration(document, env)
          break
        case '合成':
          document = await runSynthesis(document, env)
          break
        case '提交':
          document = await runCommit(document, env)
          break
      }
    } catch (error) {
      const phase = document.pendingRound!.phase
      const message = error instanceof Error ? error.message : String(error)
      const failedPending: PendingRound = { ...document.pendingRound!, error: message }
      document = withPending(document, failedPending)
      await persistPending(document, env)
      throw error instanceof Error && error.name === 'RoundError' ? error : new RoundError(phase, message)
    }
  }
  return document
}

async function markPhase(document: SaveDocument, phase: PendingPhaseName): Promise<SaveDocument> {
  return { ...document, pendingRound: { ...document.pendingRound!, phase, error: null } }
}

async function runJudgment(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const state = buildStateContext(snapshot, currentWorldText(document), pending.timespanYears)
  const candidates = recallByPool(
    document.eventCatalog,
    snapshot.candidateEventIds,
    env.eventPools,
    pending.poolId ?? undefined
  )
  const basicQuestions: JevQuestion[] = []
  const currentWorldId = startNode.worldVersionId
  const readyWorlds = document.worldVersions.filter((world) => world.worldVersionId !== currentWorldId)
  if (readyWorlds.length > 0) {
    basicQuestions.push(worldQuestion(readyWorlds))
  }
  if (pending.input) {
    basicQuestions.push(matchSuccessQuestion(pending.input, candidates))
    basicQuestions.push(matchFailureQuestion(pending.input, candidates))
    basicQuestions.push(successQuestion(pending.input, pending.timespanYears))
  }
  const answers = await env.jev.ask(state, [
    ...basicQuestions,
    ...generationRoutingQuestions({
      candidateCount: candidates.length,
      candidateSamples: candidates.slice(0, 6).map((candidate) => candidate.text)
    })
  ])
  const worldAnswer = answers['world']
  const adoptedWorldVersionId =
    worldAnswer && worldAnswer.choice !== 'stay' && readyWorlds.some((world) => world.worldVersionId === worldAnswer.choice)
      ? worldAnswer.choice!
      : currentWorldId

  let check: PendingRound['check'] = null
  if (pending.input) {
    const successAnswer = answers['match.success']!
    const failureAnswer = answers['match.failure']!
    const resultAnswer = answers['success']!
    const successEventId = successAnswer.choice === 'no_match' ? null : successAnswer.choice!
    const failureEventId = failureAnswer.choice === 'no_match' ? null : failureAnswer.choice!
    const result = rollCheck(resultAnswer.noul!, env.random)
    const eventRef = (eventId: string | null): CheckEventRef => {
      if (eventId === null) return { source: 'none', text: null }
      const matched = document.eventCatalog.find((event) => event.eventId === eventId)
      return { source: 'existing', text: matched?.text ?? null, eventId }
    }
    check = {
      intent: pending.input.text,
      successEvent: eventRef(successEventId),
      failureEvent: eventRef(failureEventId),
      p: result.p,
      r: result.r,
      result: result.success ? 'success' : 'failure'
    }
  }
  const routing = routingFromAnswers(answers)
  // 裁决 (a)：只有被骰子结果采用的一侧缺失时才补全；自主轮仍由路由决定当前事件生成
  const adoptedEventId = check ? (check.result === 'success' ? check.successEvent : check.failureEvent) : null
  const playerNeedsCompletion = adoptedEventId !== null && adoptedEventId.source === 'none'
  const needsGenerationPhase =
    playerNeedsCompletion ||
    routing.needsDerivedEvents ||
    (!pending.input && routing.needsCurrentEventGeneration)
  const phase: PendingRound['phase'] = needsGenerationPhase ? '补全' : '选择'
  const updated: PendingRound = {
    ...pending,
    adoptedWorldVersionId,
    matchSuccessEventId: check ? (check.successEvent.eventId ?? null) : null,
    matchFailureEventId: check ? (check.failureEvent.eventId ?? null) : null,
    check,
    needsCurrentEventGeneration: routing.needsCurrentEventGeneration,
    needsDerivedEvents: routing.needsDerivedEvents,
    needsWorldGeneration: routing.needsWorldGeneration,
    phase,
    error: null
  }
  return await persistPending(withPending(document, updated), env)
}

async function runCompletion(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  // 裁决 (a)：只有被骰子结果采用的一侧缺失时才补全；自主轮仍由路由决定当前事件生成
  const adoptedEvent = pending.check ? (pending.check.result === 'success' ? pending.check.successEvent : pending.check.failureEvent) : null
  const playerNeedsCompletion = pending.input !== null && adoptedEvent?.source === 'none'
  const requireCurrentEvent = playerNeedsCompletion || pending.needsCurrentEventGeneration === true
  // 设计 §6.1：失败事件允许什么都不发生——失败侧补全可返回空；成功侧与自主轮生成事件必选
  const currentEventMandatory = !playerNeedsCompletion || pending.check!.result === 'success'
  if (!requireCurrentEvent && pending.needsDerivedEvents !== true) {
    const updated: PendingRound = { ...pending, error: null, phase: '选择' }
    return await persistPending(withPending(document, updated), env)
  }
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const prompt = generationPrompt({
    input: pending.input,
    success: pending.check?.result === 'success' ? true : pending.check ? false : null,
    p: pending.check?.p ?? null,
    r: pending.check?.r ?? null,
    generateCurrentEvent: requireCurrentEvent,
    generateDerivedEvents: pending.needsDerivedEvents === true,
    completionSide: playerNeedsCompletion ? (pending.check!.result === 'success' ? 'success' : 'failure') : null,
    gameTimeYears: startNode.gameTimeYears,
    granularityYears: pending.timespanYears,
    protagonist: snapshot.protagonist,
    npcs: snapshot.npcs,
    relationships: snapshot.relationships,
    recentHistory: historyTexts(snapshot, 5),
    world: worldTextOf(document, pending.adoptedWorldVersionId ?? pending.worldVersionId),
    knownConflictKeys: knownConflictKeys(document.eventCatalog),
    dimensions: env.rules.dimensions.map((dimension) => ({ id: dimension.id, name: dimension.name }))
  })
  const draft = parseGenerationResult(
    await env.llm.completeJson(prompt.system, prompt.user),
    knownConflictKeys(document.eventCatalog).map((item) => item.key),
    currentEventMandatory
  )
  let check = pending.check
  if (requireCurrentEvent && draft.currentEvent && check) {
    // 即时补全沿用原 P/R：只把被采用侧的事件引用换成 LLM 文本，不重新裁定
    const side: 'successEvent' | 'failureEvent' = check.result === 'success' ? 'successEvent' : 'failureEvent'
    check = { ...check, [side]: { source: 'llm', text: draft.currentEvent.text } }
  }
  const updated: PendingRound = {
    ...pending,
    check,
    generatedEvent: requireCurrentEvent ? draft.currentEvent : null,
    llmEffects: draft.effects,
    derivedEvents: draft.derivedEvents,
    newNpcs: draft.newNpcs,
    error: null,
    phase: '选择'
  }
  return await persistPending(withPending(document, updated), env)
}

async function runSelection(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  // 裁决 (a)：玩家轮不含自主事件；Jev 要求生成当前事件时，生成事件是自主轮必选事件，不经过候选选取
  if (pending.input !== null || pending.needsCurrentEventGeneration === true) {
    const updated: PendingRound = { ...pending, selectedAutonomousIds: [], error: null, phase: '演绎' }
    return await persistPending(withPending(document, updated), env)
  }
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const state = buildStateContext(snapshot, currentWorldText(document), pending.timespanYears)
  const candidates = recallByPool(
    document.eventCatalog,
    snapshot.candidateEventIds,
    env.eventPools,
    pending.poolId ?? undefined
  )
  const [eventEligibility, eventWeights] = await Promise.all([
    pending.eventEligibility ?? askEventEligibility(state, env.jev, candidates),
    pending.eventWeights ?? askCandidateWeights(state, env.jev, candidates)
  ])
  let scored = filterEligible(
    candidates.map((event) => ({ event, probability: eventWeights[event.eventId] ?? 0 })),
    eventEligibility,
    env.rules.eventEligibilityThreshold
  )
  if (scored.length > 0 && eligibleWeightTotal(scored) <= 0) {
    const reasked = await askCandidateWeights(state, env.jev, scored.map((item) => item.event))
    scored = scored.map((item) => ({ event: item.event, probability: reasked[item.event.eventId] ?? 0 }))
    // 补问后仍全零：零事件，不选取零权重候选（design 决策 1「仍为零则零事件」）
    if (eligibleWeightTotal(scored) <= 0) scored = []
  }
  const picked = pickMostLikely(scored)
  const updated: PendingRound = {
    ...pending,
    eventEligibility,
    eventWeights,
    selectedAutonomousIds: picked ? [picked.event.eventId] : [],
    error: null,
    phase: '演绎'
  }
  return await persistPending(withPending(document, updated), env)
}

async function runNarration(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot

  // 叙事由程序按固定句式拼接：玩家轮用检定与被采用侧事件；自主轮为事件原文或平淡模板
  let narrative: string
  if (pending.input && pending.check) {
    const adopted = pending.check.result === 'success' ? pending.check.successEvent : pending.check.failureEvent
    const adoptedText = adopted.text ?? ''
    narrative =
      pending.check.result === 'success'
        ? `${snapshot.protagonist.name}尝试了${pending.check.intent}，成功了。${adoptedText}`
        : adoptedText === ''
          ? `${snapshot.protagonist.name}尝试了${pending.check.intent}，但是失败了。`
          : `${snapshot.protagonist.name}尝试了${pending.check.intent}，但是失败了。${adoptedText}`
  } else {
    const generatedText = pending.generatedEvent?.text ?? null
    const selectedText =
      (pending.selectedAutonomousIds ?? [])
        .map((eventId) => document.eventCatalog.find((event) => event.eventId === eventId)?.text)
        .find((text) => text !== undefined) ?? null
    narrative = generatedText ?? selectedText ?? `这是平淡的 ${pending.timespanYears} 年，什么都没发生。`
  }
  const roundEvents: string[] =
    pending.input && pending.check
      ? [pending.check.result === 'success' ? pending.check.successEvent : pending.check.failureEvent]
          .filter((ref) => ref.text !== null)
          .map((ref) => ref.text!)
      : [
        ...(pending.generatedEvent ? [pending.generatedEvent.text] : []),
        ...(pending.selectedAutonomousIds ?? []).map(
          (eventId) => document.eventCatalog.find((event) => event.eventId === eventId)?.text ?? ''
        )
      ]

  let updated: PendingRound
  if (pending.narration === null) {
    // 叙事由程序拼接；保留补全阶段已产生的效果、衍生事件与人物
    updated = {
      ...pending,
      narration: narrative,
      error: null
    }
    document = await persistPending(withPending(document, updated), env)
  }

  const pendingNow = document.pendingRound!
  if (pendingNow.contributions === null) {
    const answers = await env.jev.ask(buildStateContext(snapshot, currentWorldText(document), pendingNow.timespanYears), contributionQuestions(env.rules, {
      success: pendingNow.check ? pendingNow.check.result === 'success' : true,
      events: roundEvents
    }))
    const deltas = env.rules.contributionDeltas
    const contributions: ContributionAnswer[] = env.rules.dimensions.map((dimension) => {
      const answer = answers[`contrib.${dimension.id}`]
      if (!answer || typeof answer.score !== 'number') {
        throw new RoundError('演绎', `缺少 ${dimension.id} 的贡献判断`)
      }
      const level = Math.min(deltas.length - 1, Math.max(0, Math.round(answer.score)))
      return { dimensionId: dimension.id, score: answer.score, appliedDelta: deltas[level] ?? 0 }
    })
    updated = { ...pendingNow, contributions, error: null, phase: '合成' }
    document = await persistPending(withPending(document, updated), env)
  }
  return document
}

async function runSynthesis(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshotB = synthesizeSnapshot(startNode.snapshot, env.rules, {
    adoptWorldVersionId: pending.adoptedWorldVersionId,
    timespanYears: pending.timespanYears,
    gameTimeYears: startNode.gameTimeYears + pending.timespanYears,
    contributions: pending.contributions ?? [],
    llmEffects: pending.llmEffects ?? [],
    newNpcs: pending.newNpcs ?? [],
    narrative: pending.narration ?? '',
    input: pending.input
  })
  const updated: PendingRound = { ...pending, snapshotB, error: null, phase: '提交' }
  return await persistPending(withPending(document, updated), env)
}

async function runCommit(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  if (!pending.snapshotB) throw new RoundError('提交', '缺少合成后的候选快照')
  const roundId = pending.roundId
  const now = env.now().toISOString()
  const derivedEventRefs: string[] = []
  const committed = await env.persist((current) => {
    if (current.pendingRound?.roundId !== roundId) {
      throw new RoundError('提交', '存档的进行中轮次已被其他操作改变')
    }
    const duplicate = current.nodes.some(
      (node) =>
        node.record.kind === 'round' && node.record.roundId === roundId && node.parentNodeId === pending.startNodeId
    )
    if (duplicate) {
      return { ...current, pendingRound: null, updatedAt: now }
    }
    const parentNode = current.nodes.find((node) => node.nodeId === pending.startNodeId)
    if (!parentNode) throw new RoundError('提交', '起始节点不存在')
    const catalog = current.eventCatalog.map((event) => ({ ...event }))
    for (const derived of pending.derivedEvents ?? []) {
      const eventId = env.idGen()
      derivedEventRefs.push(eventId)
      catalog.push({ eventId, text: derived.text, conflictKeys: [...derived.conflictKeys], source: 'derived', sourceRef: roundId })
    }
    const snapshotB = cloneSnapshot(pending.snapshotB!)
    snapshotB.candidateEventIds = [...snapshotB.candidateEventIds, ...derivedEventRefs]
    const record: RoundRecord = {
      kind: 'round',
      roundId,
      createdAt: now,
      input: pending.input,
      timespanYears: pending.timespanYears,
      worldVersionId: pending.worldVersionId,
      check: pending.check,
      generatedEvent: pending.generatedEvent ? { ...pending.generatedEvent } : null,
      needsWorldGeneration: pending.needsWorldGeneration === true,
      autonomousEventIds: [...(pending.selectedAutonomousIds ?? [])],
      contributions: [...(pending.contributions ?? [])],
      narrative: pending.narration ?? '',
      derivedEventRefs
    }
    const adoptedWorldVersionId = pending.adoptedWorldVersionId ?? pending.worldVersionId
    const node: CompletedNode = {
      nodeId: env.idGen(),
      parentNodeId: pending.startNodeId,
      gameTimeYears: parentNode.gameTimeYears + pending.timespanYears,
      worldVersionId: adoptedWorldVersionId,
      snapshot: snapshotB,
      record
    }
    return {
      ...current,
      nodes: [...current.nodes, node],
      eventCatalog: catalog,
      currentNodeId: node.nodeId,
      pendingRound: null,
      updatedAt: now
    }
  })
  return committed
}

function cloneSnapshot(snapshot: Snapshot): Snapshot {
  return JSON.parse(JSON.stringify(snapshot)) as Snapshot
}

export function describePending(document: SaveDocument): { roundId: string; phase: PendingPhaseName; error: string | null; canRetry: boolean } {
  const pending = document.pendingRound
  if (!pending) throw new RoundError('判断', '没有进行中的轮次')
  return { roundId: pending.roundId, phase: pending.phase, error: pending.error, canRetry: true }
}

export function snapshotOf(document: SaveDocument): Snapshot {
  return getSnapshot(document)
}
