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
  contributionDeltas: number[]
  timespans: TimespanOption[]
  eventEligibilityThreshold: number
  startWorld: { id: string; text: string }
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
  constraints: string[]
  madeAtGameTimeYears: number
}

export type EventSource = 'sample' | 'derived' | 'imported' | 'remake'

export type EventPoolId = 'child-observation' | 'intervention'

export interface EventPools {
  'child-observation': string[]
  intervention: string[]
}

export interface EventDescriptor {
  eventId: string
  text: string
  conflictKeys: string[]
  source: EventSource
  sourceRef?: string
  conditions?: string
  relatedCharacters?: string[]
  cause?: string
}

export interface DerivedEventDraft {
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
  sourceBranchId: string
  sourceNodeId: string
  createdAt: string
  status: 'ready'
}

export interface RoundInput {
  text: string
  constraints: string[]
  timespanId: string
}

export interface ContributionAnswer {
  dimensionId: string
  score: number
  appliedDelta: number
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
  contributions: ContributionAnswer[]
  narrative: string
  derivedEventRefs: string[]
}

export type NodeRecord = CreationRecord | RoundRecord

export type PendingPhase = '判断' | '补全' | '演绎' | '合成' | '提交'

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
  eventEligibility: Record<string, number> | null
  eventWeights: Record<string, number> | null
  needsCurrentEventGeneration: boolean | null
  needsDerivedEvents: boolean | null
  needsWorldGeneration: boolean | null
  autonomousEventIds: string[] | null
  matchSuccessEventId: string | null
  matchFailureEventId: string | null
  check: CheckRecord | null
  generatedEvent: { text: string; conflictKeys: string[] } | null
  selectedAutonomousIds: string[] | null
  narration: string | null
  llmEffects: LlmEffect[] | null
  derivedEvents: DerivedEventDraft[] | null
  newNpcs: NewNpcInput[] | null
  contributions: ContributionAnswer[] | null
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
  currentWorldText: string
  pending: { phase: string; error: string | null } | null
}
