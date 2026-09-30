export interface AbilityDimension {
  id: string
  name: string
  min: number
  max: number
  start: number
}

export interface BuffDefinition {
  id: string
  name: string
  description: string
  adjustments?: Record<string, number>
  sourceRef?: string
}

export interface TimespanOption {
  id: string
  name: string
  years: number
}

export interface RuleConfig {
  formatVersion: 1
  dimensions: AbilityDimension[]
  buffs: BuffDefinition[]
  desireMax: number
  timespans: TimespanOption[]
  startWorld: { id: string; text: string; summary: string }
}

export interface BirthConfig {
  kind: 'birth'
  name: string
  gender: string
  personality: string
  buffs: string[]
  desire: number
}

export type CreationConfig = BirthConfig

export interface Character {
  name: string
  gender: string
  age: number
  personality: string
  buffs: string[]
  desire: number
  abilities: Record<string, number>
  assets: string[]
}

export interface Npc {
  name: string
  gender: string
  age: number
  personality: string
  abilities: Record<string, number>
  assets: string[]
}

export interface Relationship {
  npcName: string
  description: string
  sinceGameTimeYears: number
}

export interface HistoryEntry {
  gameTimeYears: number
  text: string
}

export interface Declaration {
  text: string
  /** 旧存档遗留的独立约束，仅供历史展示 */
  constraints?: string[]
  madeAtGameTimeYears: number
}

export type EventSource = 'sample' | 'derived' | 'imported' | 'remake'

export type EventPoolId = 'child-observation' | 'intervention'

export interface EventPools {
  'child-observation': string[]
  intervention: string[]
}

export type ProfileAxis = 'stage' | 'capability' | 'resources' | 'relations' | 'pressure' | 'change'

/** 事件轴适用区间：null 表示不限 */
export type AxisRange = [number, number] | null

export type RangeProfile = Record<ProfileAxis, AxisRange>

export type PointProfile = Record<ProfileAxis, number>

export interface EventLabel {
  id: string
  name: string
  parentId: string | null
}

export interface EventStaticData {
  contextProfile: RangeProfile
  outcomeProfile: RangeProfile
  /** 最具体标签（互不为祖先），祖先由层级推导 */
  labels: string[]
  /** 按能力维度索引的最终整数增减 */
  effects: Record<string, number>
}

export interface EventDescriptor extends EventStaticData {
  eventId: string
  text: string
  conflictKeys: string[]
  source: EventSource
  sourceRef?: string
  conditions?: string
  relatedCharacters?: string[]
  cause?: string
  /** 旧存档读取时的兼容默认：空标签、六轴不限、零效果 */
  compat?: true
}

export interface DerivedEventDraft extends EventStaticData {
  text: string
  conflictKeys: string[]
  relatedCharacters: string[]
  cause: string
  conditions: string[]
}

export interface Snapshot {
  protagonist: Character
  npcs: Npc[]
  relationships: Relationship[]
  history: HistoryEntry[]
  declarations: Declaration[]
  pendingEffects: string[]
  candidateEventIds: string[]
  reachableWorldVersionIds: string[]
}

export interface CreationRecord {
  kind: 'creation'
  origin: 'birth'
  createdAt: string
  summary: string
}

export interface WorldVersion {
  worldVersionId: string
  text: string
  summary: string
  sourceBranchId: string
  sourceNodeId: string
  createdAt: string
  status: 'ready'
}

/** 玩家本轮的单一自然语言输入：意图与限制都在 text 中表达 */
export interface RoundInput {
  text: string
  timespanId: string
}

/** 历次玩家输入的展示视图；旧记录中的独立限制仅作为历史文字保留 */
export interface DeclarationView {
  text: string
  madeAtGameTimeYears: number
  legacyLimits: string[]
}

export interface LlmEffect {
  category: 'resource' | 'relationship' | 'fact'
  target?: string
  description: string
}

export interface NewNpcInput {
  name: string
  gender: string
  age: number
  personality: string
  abilities: Record<string, number>
  assets: string[]
}

export interface CheckEventRef {
  source: 'existing' | 'llm' | 'none'
  text: string | null
  eventId?: string
}

export interface CheckRecord {
  intent: string
  successEvent: CheckEventRef
  failureEvent: CheckEventRef
  p: number
  r: number
  result: 'success' | 'failure'
}

export interface RoundRecord {
  kind: 'round'
  roundId: string
  createdAt: string
  input: RoundInput | null
  timespanYears: number
  worldVersionId: string
  check: CheckRecord | null
  generatedEvent: { text: string; conflictKeys: string[] } | null
  needsWorldGeneration: boolean
  autonomousEventIds: string[]
  /** 采用事件的静态能力效果（钳制前的原始增减） */
  appliedEffects: Record<string, number>
  narrative: string
  derivedEventRefs: string[]
}

export type NodeRecord = CreationRecord | RoundRecord

export type PendingPhase = '判断' | '补全' | '演绎' | '合成' | '提交'

export interface SideProfileRecord {
  outcome: PointProfile
  labels: string[]
}

/** 首轮 Jev 画像结果：处境画像、原意图 P 与双侧结果画像，固定后不重算 */
export interface PendingProfile {
  context: PointProfile
  labels: string[]
  p: number | null
  success: SideProfileRecord | null
  failure: SideProfileRecord | null
  adoptedWorldVersionId: string | null
}

export interface RecalledRef {
  eventId: string
  labelFallback: boolean
}

export interface RecalledSets {
  autonomous?: RecalledRef[]
  success?: RecalledRef[]
  failure?: RecalledRef[]
}

export interface PendingRound {
  roundId: string
  startNodeId: string
  phase: PendingPhase
  updatedAt: string
  error: string | null
  input: RoundInput | null
  timespanYears: number
  worldVersionId: string
  adoptedWorldVersionId: string | null
  poolId: EventPoolId | null
  profile: PendingProfile | null
  recalled: RecalledSets | null
  needsDerivedEvents: boolean | null
  needsWorldGeneration: boolean | null
  matchSuccessEventId: string | null
  matchFailureEventId: string | null
  check: CheckRecord | null
  generatedEvent: { text: string; conflictKeys: string[] } | null
  selectedAutonomousIds: string[] | null
  narration: string | null
  llmEffects: LlmEffect[] | null
  derivedEvents: DerivedEventDraft[] | null
  newLabels: EventLabel[] | null
  newNpcs: NewNpcInput[] | null
  appliedEffects: Record<string, number> | null
  snapshotB: Snapshot | null
}

export interface CompletedNode {
  nodeId: string
  parentNodeId: string | null
  gameTimeYears: number
  worldVersionId: string
  snapshot: Snapshot
  record: NodeRecord
}

export interface SaveDocument {
  formatVersion: 1
  saveId: string
  branchId: string
  title: string
  derivedFrom: { sourceSaveId: string; sourceNodeId: string } | null
  createdAt: string
  updatedAt: string
  currentNodeId: string
  worldVersions: WorldVersion[]
  nodes: CompletedNode[]
  eventCatalog: EventDescriptor[]
  eventLabels: EventLabel[]
  pendingRound: PendingRound | null
}

export interface SaveSummary {
  saveId: string
  title: string
  updatedAt: string
  currentNodeId: string
  nodeCount: number
  startNodeId: string
  currentAge: number
  derivedFrom: { sourceSaveId: string; sourceNodeId: string } | null
}

export interface RestorePointInfo {
  nodeId: string
  gameTimeYears: number
  createdAt: string
  summary: string
  origin: 'birth' | 'round'
  isCurrent: boolean
}

export interface BranchState {
  saveId: string
  branchId: string
  currentNodeId: string
  gameTimeYears: number
  snapshot: Snapshot
  declarations: DeclarationView[]
  currentWorldText: string
  pending: { phase: string; error: string | null } | null
}
