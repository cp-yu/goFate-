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

export interface EventCountOption {
  id: string
  name: string
  min: number
  max: number
}

export interface RuleConfig {
  formatVersion: 1
  dimensions: AbilityDimension[]
  personalities: string[]
  buffs: BuffDefinition[]
  desireMax: number
  contributionDeltas: number[]
  timespans: TimespanOption[]
  eventCountOptions: EventCountOption[]
  eventEligibilityThreshold: number
  startWorld: { id: string; text: string }
}

export interface BirthConfig {
  kind: 'birth'
  name: string
  personality: string
  buffs: string[]
  desire: number
}

export interface SeedHistoryEntry {
  gameTimeYears: number
  text: string
}

export interface SeedNpc {
  name: string
  age: number
  relationship: string
}

export interface SeedConfig {
  kind: 'seed'
  name: string
  age: number
  personality: string
  buffs: string[]
  desire: number
  abilities?: Record<string, number>
  background: string
  history: SeedHistoryEntry[]
  npcs?: SeedNpc[]
}

export type CreationConfig = BirthConfig | SeedConfig

export interface Character {
  name: string
  age: number
  personality: string
  buffs: string[]
  desire: number
  abilities: Record<string, number>
  assets: string[]
}

export interface Npc {
  name: string
  age: number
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
  origin: 'birth' | 'seed'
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
  age: number
}

export interface PlayerEventRecord {
  eventId: string | null
  text: string
  success: boolean | null
  p: number
  r: number
}

export interface RoundRecord {
  kind: 'round'
  roundId: string
  createdAt: string
  input: RoundInput | null
  timespanYears: number
  worldVersionId: string
  requestedEventCount: number
  actualEventCount: number
  playerEvent: PlayerEventRecord | null
  generatedEvent: { text: string; conflictKeys: string[] } | null
  needsWorldGeneration: boolean
  autonomousEventIds: string[]
  contributions: ContributionAnswer[]
  narrative: string
  derivedEventRefs: string[]
}

export type NodeRecord = CreationRecord | RoundRecord

export type PendingPhase = '判断' | '补全' | '选择' | '演绎' | '合成' | '提交'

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
  countDistribution: Record<string, number> | null
  requestedEventCount: number | null
  poolId: EventPoolId | null
  eventEligibility: Record<string, number> | null
  eventWeights: Record<string, number> | null
  needsCurrentEventGeneration: boolean | null
  needsDerivedEvents: boolean | null
  needsWorldGeneration: boolean | null
  autonomousEventIds: string[] | null
  playerEvent: PlayerEventRecord | null
  immediateEvent: { text: string; conflictKeys: string[] } | null
  generatedEvent: { text: string; conflictKeys: string[] } | null
  selectedAutonomousIds: string[] | null
  narration: string | null
  llmEffects: LlmEffect[] | null
  derivedEvents: { text: string; conflictKeys: string[] }[] | null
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
}

export interface RestorePointInfo {
  nodeId: string
  gameTimeYears: number
  createdAt: string
  summary: string
  origin: 'birth' | 'seed' | 'round'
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
