import {
  askJev,
  buildJudgmentState,
  judgmentQuestions,
  parseJudgmentAnswers,
  parseProfileAnswers,
  profileQuestions,
  type CandidateSides,
  type ProfileContext
} from '../ai/questions.ts'
import { generationPrompt, knownConflictKeys, parseGenerationResult } from '../ai/prompts.ts'
import { worldTextOf } from './world.ts'
import type { JevPort, LlmPort } from '../ai/ports.ts'
import { validateLabelLibrary } from '../shared/schema.ts'
import { DEFAULT_RECALL_K, recallByPool, recallCandidates, selectEventPool, type RecalledCandidate } from './events.ts'
import type { RandomSource } from './random.ts'
import { rollCheck } from './roll.ts'
import { observationOver, resolveTimespanYears } from './time.ts'
import { synthesizeSnapshot } from './state.ts'
import type {
  CheckEventRef,
  CompletedNode,
  EventPoolId,
  EventPools,
  PendingPhase,
  PendingRound,
  RecalledRef,
  RecalledSets,
  RoundInput,
  RoundRecord,
  RuleConfig,
  SaveDocument,
  Snapshot,
  WorldVersion
} from '../shared/types.ts'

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
  /** 召回同距打散的随机源；缺省复用 random */
  recallRandom?: RandomSource
  /** 每路召回候选上限 K，默认 32 */
  recallK?: number
  /** 单次 Jev 请求上限；缺省使用默认服务边界 */
  maxRequestChars?: number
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
  timespanId: string
  totalTimespanId?: string
  poolId?: EventPoolId
}

function currentNode(document: SaveDocument): CompletedNode {
  const node = document.nodes.find((item) => item.nodeId === document.currentNodeId)
  if (!node) throw new RoundError('判断', '存档缺少当前完成节点')
  return node
}

function worldOf(document: SaveDocument, worldVersionId: string): WorldVersion {
  const world = document.worldVersions.find((item) => item.worldVersionId === worldVersionId)
  if (!world) throw new RoundError('判断', `世界版本 ${worldVersionId} 不存在`)
  return world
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
      : { text, timespanId: request.timespanId }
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
    profile: null,
    recalled: null,
    needsDerivedEvents: null,
    needsWorldGeneration: null,
    matchSuccessEventId: null,
    matchFailureEventId: null,
    check: null,
    generatedEvent: null,
    selectedAutonomousIds: null,
    narration: null,
    llmEffects: null,
    derivedEvents: null,
    newLabels: null,
    newNpcs: null,
    appliedEffects: null,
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
      const roundId = document.pendingRound!.roundId
      // 只在已持久化的 pending 上记录错误：阶段内已保存的画像与召回不被旧副本覆盖
      document = await env.persist((current) =>
        current.pendingRound?.roundId === roundId ? withPending(current, { ...current.pendingRound, error: message }) : current
      )
      throw error instanceof Error && error.name === 'RoundError' ? error : new RoundError(phase, message)
    }
  }
  return document
}

/** 固定打散源：未注入 recallRandom 时同距保持原序，避免消耗投骰随机源 */
const STABLE_RECALL: RandomSource = { next: () => 0.999999 }

function refsOf(candidates: RecalledCandidate[]): RecalledRef[] {
  return candidates.map(({ event, labelFallback }) => ({ eventId: event.eventId, labelFallback }))
}

function eventIndex(document: SaveDocument): Map<string, SaveDocument['eventCatalog'][number]> {
  return new Map(document.eventCatalog.map((event) => [event.eventId, event]))
}

function resolveRefs(
  index: Map<string, SaveDocument['eventCatalog'][number]>,
  refs: RecalledRef[] | undefined
): RecalledCandidate[] | undefined {
  if (refs === undefined) return undefined
  return refs.map((ref) => {
    const event = index.get(ref.eventId)
    if (!event) throw new RoundError('判断', `召回候选 ${ref.eventId} 不在事件目录中`)
    return { event, labelFallback: ref.labelFallback, distance: 0 }
  })
}

/** 判断阶段：首轮画像 → 程序召回 → 第二轮裁决 → 投骰；每步结果先持久化，重试从已完成步继续 */
async function runJudgment(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const index = eventIndex(document)
  let pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const world = worldOf(document, startNode.worldVersionId)
  const labels = validateLabelLibrary(document.eventLabels)
  const context: ProfileContext = {
    input: pending.input,
    timespanYears: pending.timespanYears,
    buffs: snapshot.protagonist.buffs,
    desire: snapshot.protagonist.desire,
    desireMax: env.rules.desireMax,
    labels: document.eventLabels,
    readyWorlds: document.worldVersions.filter((item) => item.worldVersionId !== startNode.worldVersionId)
  }
  const stateFor = (stage: 'profile' | 'judgment') =>
    buildJudgmentState({ stage, snapshot, world, granularityYears: pending.timespanYears, input: pending.input })

  if (!pending.profile) {
    const answers = await askJev(env.jev, stateFor('profile'), profileQuestions(context), env.maxRequestChars)
    const profile = parseProfileAnswers(answers, context)
    pending = { ...pending, profile, adoptedWorldVersionId: profile.adoptedWorldVersionId, error: null }
    document = await persistPending(withPending(document, pending), env)
  }
  const profile = pending.profile!

  if (!pending.recalled) {
    const pool = recallByPool(document.eventCatalog, snapshot.candidateEventIds, env.eventPools, pending.poolId ?? undefined)
    const options = { k: env.recallK ?? DEFAULT_RECALL_K, random: env.recallRandom ?? STABLE_RECALL }
    let recalled: RecalledSets
    try {
      recalled = pending.input
        ? {
            success: refsOf(recallCandidates(pool, labels, { context: profile.context, labels: profile.labels, outcome: profile.success!.outcome, outcomeLabels: profile.success!.labels }, options)),
            failure: refsOf(recallCandidates(pool, labels, { context: profile.context, labels: profile.labels, outcome: profile.failure!.outcome, outcomeLabels: profile.failure!.labels }, options))
          }
        : { autonomous: refsOf(recallCandidates(pool, labels, { context: profile.context, labels: profile.labels }, options)) }
    } catch (error) {
      throw new RoundError('判断', error instanceof Error ? error.message : String(error))
    }
    pending = { ...pending, recalled, error: null }
    document = await persistPending(withPending(document, pending), env)
  }

  const sides: CandidateSides = {
    autonomous: resolveRefs(index, pending.recalled!.autonomous),
    success: resolveRefs(index, pending.recalled!.success),
    failure: resolveRefs(index, pending.recalled!.failure)
  }
  const judgment = parseJudgmentAnswers(
    await askJev(env.jev, stateFor('judgment'), judgmentQuestions(pending.input, sides), env.maxRequestChars),
    sides
  )
  let check: PendingRound['check'] = null
  if (pending.input) {
    // P 来自首轮画像，与第二轮匹配独立；骰子只决定采用哪一侧
    const result = rollCheck(profile.p!, env.random)
    const eventRef = (eventId: string | null): CheckEventRef => {
      if (eventId === null) return { source: 'none', text: null }
      return { source: 'existing', text: index.get(eventId)!.text, eventId }
    }
    check = {
      intent: pending.input.text,
      successEvent: eventRef(judgment.successEventId),
      failureEvent: eventRef(judgment.failureEventId),
      p: result.p,
      r: result.r,
      result: result.success ? 'success' : 'failure'
    }
  }
  const adopted = check ? (check.result === 'success' ? check.successEvent : check.failureEvent) : null
  const needsCompletion = adopted !== null && adopted.source === 'none'
  const updated: PendingRound = {
    ...pending,
    check,
    matchSuccessEventId: judgment.successEventId,
    matchFailureEventId: judgment.failureEventId,
    selectedAutonomousIds: judgment.autonomousEventId ? [judgment.autonomousEventId] : [],
    needsDerivedEvents: judgment.needsDerivedEvents,
    needsWorldGeneration: judgment.needsWorldGeneration,
    phase: needsCompletion || judgment.needsDerivedEvents ? '补全' : '演绎',
    error: null
  }
  return await persistPending(withPending(document, updated), env)
}

async function runCompletion(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  // 只有被骰中且为 no_match 的一侧才即时补全；自主轮 no_event 为平淡时间，不生成替代事件
  const adoptedEvent = pending.check ? (pending.check.result === 'success' ? pending.check.successEvent : pending.check.failureEvent) : null
  const requireCurrentEvent = pending.input !== null && adoptedEvent?.source === 'none'
  // 失败侧补全可返回空；成功侧补全必选
  const currentEventMandatory = requireCurrentEvent && pending.check!.result === 'success'
  const playerNeedsCompletion = requireCurrentEvent
  if (!requireCurrentEvent && pending.needsDerivedEvents !== true) {
    const updated: PendingRound = { ...pending, error: null, phase: '演绎' }
    return await persistPending(withPending(document, updated), env)
  }
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const usedLabelIds = [...new Set(document.eventCatalog.flatMap((event) => event.labels))]
  const index = eventIndex(document)
  const selectedIds = adoptedEvent?.source === 'existing'
    ? [adoptedEvent.eventId!]
    : pending.input ? [] : pending.selectedAutonomousIds ?? []
  const selectedEvents = selectedIds.map((id) => {
    const event = index.get(id)
    if (!event) throw new RoundError('补全', `采用事件 ${id} 不在事件目录中`)
    return event
  })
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
    history: snapshot.history,
    declarations: snapshot.declarations.map(({ text, madeAtGameTimeYears }) => ({ text, madeAtGameTimeYears })),
    // 当前轮始终使用子步开始时已采用的世界；本轮选中的 ready 世界只从下一子步生效
    world: worldTextOf(document, pending.worldVersionId),
    knownConflictKeys: knownConflictKeys(document.eventCatalog),
    eventLabels: document.eventLabels,
    dimensions: env.rules.dimensions.map((dimension) => ({ id: dimension.id, name: dimension.name })),
    judgment: {
      autonomousEventId: pending.selectedAutonomousIds?.[0] ?? null,
      successEventId: pending.matchSuccessEventId,
      failureEventId: pending.matchFailureEventId,
      needsDerivedEvents: pending.needsDerivedEvents === true,
      needsWorldGeneration: pending.needsWorldGeneration === true
    },
    selectedEvents,
    usedLabelIds
  })
  const draft = parseGenerationResult(
    await env.llm.completeJson(prompt.system, prompt.user),
    {
      conflictKeys: knownConflictKeys(document.eventCatalog).map((item) => item.key),
      labels: document.eventLabels,
      dimensionIds: env.rules.dimensions.map((dimension) => dimension.id),
      usedLabelIds
    },
    {
      generateCurrentEvent: requireCurrentEvent,
      generateDerivedEvents: pending.needsDerivedEvents === true,
      requireCurrentEvent: currentEventMandatory
    }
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
    newLabels: draft.newLabels,
    newNpcs: draft.newNpcs,
    error: null,
    phase: '演绎'
  }
  return await persistPending(withPending(document, updated), env)
}

async function runNarration(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshot = startNode.snapshot
  const index = eventIndex(document)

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
        .map((eventId) => index.get(eventId)?.text)
        .find((text) => text !== undefined) ?? null
    narrative = generatedText ?? selectedText ?? `这是平淡的 ${pending.timespanYears} 年，什么都没发生。`
  }

  // 此处仅拼接叙事；采用事件的静态能力效果在合成阶段应用
  const updated: PendingRound = {
    ...pending,
    narration: narrative,
    error: null,
    phase: '合成'
  }
  return await persistPending(withPending(document, updated), env)
}

/** 最终采用的既有事件才带静态能力效果；即时补全与平淡时间不改变能力 */
function adoptedEffects(index: Map<string, SaveDocument['eventCatalog'][number]>, pending: PendingRound): Record<string, number> {
  const adopted = pending.check ? (pending.check.result === 'success' ? pending.check.successEvent : pending.check.failureEvent) : null
  const eventId = adopted ? (adopted.source === 'existing' ? adopted.eventId : undefined) : pending.selectedAutonomousIds?.[0]
  return { ...(index.get(eventId ?? '')?.effects ?? {}) }
}

async function runSynthesis(document: SaveDocument, env: RoundEnvironment): Promise<SaveDocument> {
  const pending = document.pendingRound!
  const index = eventIndex(document)
  const effects = adoptedEffects(index, pending)
  const startNode = document.nodes.find((node) => node.nodeId === pending.startNodeId) ?? currentNode(document)
  const snapshotB = synthesizeSnapshot(startNode.snapshot, env.rules, {
    adoptWorldVersionId: pending.adoptedWorldVersionId,
    timespanYears: pending.timespanYears,
    gameTimeYears: startNode.gameTimeYears + pending.timespanYears,
    effects,
    llmEffects: pending.llmEffects ?? [],
    newNpcs: pending.newNpcs ?? [],
    narrative: pending.narration ?? '',
    input: pending.input
  })
  const updated: PendingRound = { ...pending, snapshotB, appliedEffects: effects, error: null, phase: '提交' }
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
      catalog.push({
        eventId,
        text: derived.text,
        conflictKeys: [...derived.conflictKeys],
        source: 'derived',
        sourceRef: roundId,
        relatedCharacters: [...derived.relatedCharacters],
        cause: derived.cause,
        conditions: derived.conditions.join('；'),
        contextProfile: derived.contextProfile,
        outcomeProfile: derived.outcomeProfile,
        labels: [...derived.labels],
        effects: { ...derived.effects }
      })
    }
    const knownLabelIds = new Set(current.eventLabels.map((label) => label.id))
    const eventLabels = [...current.eventLabels, ...(pending.newLabels ?? []).filter((label) => !knownLabelIds.has(label.id))]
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
      appliedEffects: { ...(pending.appliedEffects ?? {}) },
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
      eventLabels,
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

