import type {
  Character,
  CreationConfig,
  HistoryEntry,
  Npc,
  Relationship,
  RuleConfig,
  SaveDocument,
  SeedConfig,
  Snapshot
} from '../shared/types.ts'

export function getSnapshot(document: SaveDocument): Snapshot {
  const current = document.nodes.find((node) => node.nodeId === document.currentNodeId)
  if (!current) {
    throw Object.assign(new Error('存档缺少当前完成节点'), { code: 'reference' })
  }
  return current.snapshot
}

export function buildProtagonist(config: CreationConfig, rules: RuleConfig): Character {
  const abilities: Record<string, number> = {}
  for (const dimension of rules.dimensions) {
    abilities[dimension.id] = dimension.start
  }
  if (config.kind === 'seed' && config.abilities) {
    Object.assign(abilities, config.abilities)
  }
  return {
    name: config.name,
    age: config.kind === 'seed' ? config.age : 0,
    personality: config.personality,
    buffs: [...config.buffs],
    desire: config.desire,
    abilities
  }
}

export function buildInitialHistory(config: SeedConfig): HistoryEntry[] {
  return config.history.map((entry) => ({ gameTimeYears: entry.gameTimeYears, text: entry.text }))
}

export function buildSeedCaste(config: SeedConfig, gameTimeYears: number): { npcs: Npc[]; relationships: Relationship[] } {
  const npcs: Npc[] = (config.npcs ?? []).map((npc) => ({ name: npc.name, age: npc.age }))
  const relationships: Relationship[] = (config.npcs ?? []).map((npc) => ({
    npcName: npc.name,
    description: npc.relationship,
    sinceGameTimeYears: gameTimeYears
  }))
  return { npcs, relationships }
}

export function buildInitialSnapshot(options: {
  config: CreationConfig
  rules: RuleConfig
  startWorldVersionId: string
  candidateEventIds: string[]
}): Snapshot {
  const { config, rules, startWorldVersionId, candidateEventIds } = options
  const protagonist = buildProtagonist(config, rules)
  const { npcs, relationships } =
    config.kind === 'seed' ? buildSeedCaste(config, 0) : { npcs: [], relationships: [] }
  return {
    protagonist,
    npcs,
    relationships,
    history: config.kind === 'seed' ? buildInitialHistory(config) : [],
    declarations: [],
    pendingEffects: [],
    candidateEventIds,
    reachableWorldVersionIds: [startWorldVersionId]
  }
}
