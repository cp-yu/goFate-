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
  timespans: TimespanOption[]
  eventCountOptions: EventCountOption[]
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

export type EventSource = 'sample' | 'derived' | 'imported'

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

export interface CompletedNode {
  nodeId: string
  parentNodeId: string | null
  gameTimeYears: number
  worldVersionId: string
  snapshot: Snapshot
  record: CreationRecord
}

export interface PendingRound {
  roundId: string
  startNodeId: string
  phase: string
  updatedAt: string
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
  origin: 'birth' | 'seed'
  isCurrent: boolean
}

export interface BranchState {
  saveId: string
  branchId: string
  currentNodeId: string
  gameTimeYears: number
  snapshot: Snapshot
  currentWorldText: string
}
