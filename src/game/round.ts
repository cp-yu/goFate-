import {
  askCandidateWeights,
  askEventEligibility,
  buildStateContext,
  contributionQuestions,
  countQuestion,
  generationRoutingQuestions,
  matchQuestion,
  routingFromAnswers,
  successQuestion,
  worldQuestion
} from '../ai/questions.ts'
import { generationPrompt, historyTexts, knownConflictKeys, parseGenerationResult } from '../ai/prompts.ts'
import type { JevPort, LlmPort } from '../ai/ports.ts'
import { eligibleWeightTotal, excludeConflictingWithKeys, excludeEventId, filterEligible, recallByPool, resolveConflicts, sampleAutonomous, sampleCount, selectEventPool } from './events.ts'
import type { RandomSource } from './random.ts'
import { rollCheck } from './roll.ts'
import { observationOver, resolveTimespanYears } from './time.ts'
import { getSnapshot, synthesizeSnapshot } from './state.ts'
import type { CompletedNode, ContributionAnswer, EventPoolId, EventPools, PendingPhase, PendingRound, RuleConfig, RoundInput, RoundRecord, SaveDocument, Snapshot } from '../shared/types.ts'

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
    countDistribution: null,
    requestedEventCount: null,
    eventEligibility: null,
    eventWeights: null,
    needsCurrentEventGeneration: null,
    needsDerivedEvents: null,
    needsWorldGeneration: null,
    autonomousEventIds: [],
    playerEvent: null,
    immediateEvent: null,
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
  const hasInput = pending.input !== null

  const basicQuestions = [countQuestion(env.rules, hasInput)]
  const currentWorldId = startNode.worldVersionId
  const readyWorlds = document.worldVersions.filter((world) => world.worldVersionId !== currentWorldId)
  if (readyWorlds.length > 0) {
    basicQuestions.push(worldQuestion(readyWorlds))
  }
  if (pending.input) {
    basicQuestions.push(matchQuestion(pending.input, candidates))
    basicQuestions.push(successQuestion(pending.input, pending.timespanYears))
  }
  const answers = await env.jev.ask(state, [
    ...basicQuestions,
    ...generationRoutingQuestions({
      candidateCount: candidates.length,
      candidateSamples: candidates.slice(0, 6).map((candidate) => candidate.text)
    })
  ])
  const countAnswer = answers['count']!
  const distribution = countAnswer.probabilities ?? {}
  const requested = sampleCount(distribution, env.rules.eventCountOptions, env.random)
  const worldAnswer = answers['world']
  const adoptedWorldVersionId =
    worldAnswer && worldAnswer.choice !== 'stay' && readyWorlds.some((world) => world.worldVersionId === worldAnswer.choice)
      ? worldAnswer.choice!
      : currentWorldId

  let playerEvent: PendingRound['playerEvent'] = null
  if (pending.input) {
    const matchAnswer = answers['match']!
    const successAnswer = answers['success']!
    const matchedEventId = matchAnswer.choice === 'no_match' ? null : matchAnswer.choice!
    const check = rollCheck(successAnswer.noul!, env.random)
    playerEvent = {
      eventId: matchedEventId,
      text: pending.input.text,
      success: check.success,
      p: check.p,
      r: check.r
    }
  }
  const routing = routingFromAnswers(answers)
  const needsGenerationPhase =
    (playerEvent !== null && playerEvent.eventId === null) ||
    routing.needsCurrentEventGeneration ||
    routing.needsDerivedEvents
  const phase: PendingRound['phase'] = needsGenerationPhase ? '补全' : '选择'
  const [eventEligibility, eventWeights] = await Promise.all([
    askEventEligibility(state, env.jev, candidates),
    askCandidateWeights(state, env.jev, candidates)
  ])
  const promotedRequested =
    !pending.input && requested === 0 && routing.needsCurrentEventGeneration ? 1 : requested
  const updated: PendingRound = {
    ...pending,
    adoptedWorldVersionId,
    countDistribution: distribution,
    requestedEventCount: promotedRequested,
    eventEligibility,
    eventWeights,
    needsCurrentEventGeneration: routing.needsCurrentEventGeneration,
    needsDerivedEvents: routing.needsDerivedEvents,
    needsWorldGeneration: routing.needsWorldGeneration,
    playerEvent,
    phase,
    error: null
  }
  return await persistPending(withPending(document, updated), env)
}

async function runCompletion(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  if (!pending.needsCurrentEventGeneration && !pending.needsDerivedEvents) {
    const updated: PendingRound = { ...pending, error: null, phase: '选择' }
    return await persistPending(withPending(document, updated), env)
  }
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const prompt = generationPrompt({
    input: pending.input,
    success: pending.playerEvent?.success ?? null,
    p: pending.playerEvent?.p ?? null,
    r: pending.playerEvent?.r ?? null,
    generateCurrentEvent: pending.needsCurrentEventGeneration === true,
    generateDerivedEvents: pending.needsDerivedEvents === true,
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
    pending.needsCurrentEventGeneration === true
  )
  const updated: PendingRound = {
    ...pending,
    generatedEvent: pending.needsCurrentEventGeneration ? draft.currentEvent : null,
    narration: draft.narrative,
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
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const state = buildStateContext(snapshot, currentWorldText(document), pending.timespanYears)
  const candidateSet = new Set(snapshot.candidateEventIds)
  const candidates = document.eventCatalog.filter((event) => candidateSet.has(event.eventId))
  const weights = pending.eventWeights ?? (await askCandidateWeights(state, env.jev, candidates))

  const playerEventId = pending.playerEvent?.eventId ?? null
  const playerConflictKeys =
    playerEventId !== null
      ? document.eventCatalog.find((event) => event.eventId === playerEventId)?.conflictKeys ?? []
      : pending.immediateEvent?.conflictKeys ?? pending.generatedEvent?.conflictKeys ?? []

  let scored = candidates.map((event) => ({ event, probability: weights[event.eventId] ?? 0 }))
  if (playerEventId !== null) scored = excludeEventId(scored, playerEventId)
  scored = excludeConflictingWithKeys(scored, playerConflictKeys)
  scored = filterEligible(scored, pending.eventEligibility ?? {}, env.rules.eventEligibilityThreshold)
  scored = resolveConflicts(scored)
  if (scored.length > 0 && eligibleWeightTotal(scored) <= 0) {
    const reasked = await askCandidateWeights(state, env.jev, scored.map((item) => item.event))
    scored = scored.map((item) => ({ event: item.event, probability: reasked[item.event.eventId] ?? 0 }))
  }
  const generatedSlot = pending.generatedEvent !== null || pending.needsCurrentEventGeneration ? 1 : 0
  const slots =
    (pending.requestedEventCount ?? 0) -
    (playerEventId !== null || pending.immediateEvent !== null ? 1 : 0) -
    generatedSlot
  const picked = sampleAutonomous(scored, Math.max(0, slots), env.random)
  const updated: PendingRound = {
    ...pending,
    selectedAutonomousIds: picked.map((item) => item.event.eventId),
    error: null,
    phase: '演绎'
  }
  return await persistPending(withPending(document, updated), env)
}

async function runNarration(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const allEvents: { eventId: string; text: string }[] = []
  if (pending.immediateEvent) {
    allEvents.push({ eventId: 'immediate', text: pending.immediateEvent.text })
  } else if (pending.generatedEvent) {
    allEvents.push({ eventId: 'generated', text: pending.generatedEvent.text })
  } else if (pending.playerEvent?.eventId) {
    const matched = document.eventCatalog.find((event) => event.eventId === pending.playerEvent!.eventId)
    if (matched) allEvents.push({ eventId: matched.eventId, text: matched.text })
  }
  for (const eventId of pending.selectedAutonomousIds ?? []) {
    const event = document.eventCatalog.find((item) => item.eventId === eventId)
    if (event) allEvents.push({ eventId, text: event.text })
  }

  let updated: PendingRound
  if (pending.narration === null) {
    // 无生成路由：不调用 LLM，直接以事件原文或平淡模板记录
    const narrative =
      allEvents.length > 0
        ? allEvents.map((event) => event.text).join('；')
        : `这是平淡的 ${pending.timespanYears} 年，什么都没发生。`
    updated = {
      ...pending,
      narration: narrative,
      llmEffects: [],
      derivedEvents: [],
      newNpcs: [],
      error: null
    }
    document = await persistPending(withPending(document, updated), env)
  }

  const pendingNow = document.pendingRound!
  if (pendingNow.contributions === null) {
    const answers = await env.jev.ask(buildStateContext(snapshot, currentWorldText(document), pendingNow.timespanYears), contributionQuestions(env.rules, {
      success: pendingNow.playerEvent?.success ?? true,
      events: allEvents.map((event) => event.text)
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
      requestedEventCount: pending.requestedEventCount ?? 0,
      actualEventCount:
        (pending.playerEvent !== null || pending.immediateEvent !== null || pending.generatedEvent !== null ? 1 : 0) +
        (pending.selectedAutonomousIds?.length ?? 0),
      playerEvent: pending.playerEvent,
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
