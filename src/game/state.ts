import type {
  Character,
  CreationConfig,
  DeclarationView,
  HistoryEntry,
  LlmEffect,
  NewNpcInput,
  NodeRecord,
  Npc,
  Relationship,
  RoundInput,
  RuleConfig,
  SaveDocument,
  Snapshot
} from '../shared/types.ts'
import { ageAllCast, integrateNewNpcs } from './characters.ts'

export function getSnapshot(document: SaveDocument): Snapshot {
  const current = document.nodes.find((node) => node.nodeId === document.currentNodeId)
  if (!current) {
    throw Object.assign(new Error('存档缺少当前完成节点'), { code: 'reference' })
  }
  return current.snapshot
}

export function declarationViews(snapshot: Snapshot): DeclarationView[] {
  return snapshot.declarations.map((declaration) => ({
    text: declaration.text,
    madeAtGameTimeYears: declaration.madeAtGameTimeYears,
    legacyLimits: declaration.constraints ?? []
  }))
}

export function recordTitle(record: NodeRecord): { summary: string; origin: 'birth' | 'round' } {
  if (record.kind === 'creation') {
    return { summary: record.summary, origin: record.origin }
  }
  const detail = record.narrative.trim() === '' ? '推进了一段时间' : record.narrative
  return {
    summary: detail.slice(0, 80),
    origin: 'round'
  }
}

export function buildProtagonist(config: CreationConfig, rules: RuleConfig): Character {
  const abilities: Record<string, number> = {}
  for (const dimension of rules.dimensions) {
    abilities[dimension.id] = dimension.start
  }
  const limits = new Map(rules.dimensions.map((dimension) => [dimension.id, dimension]))
  for (const buffId of config.buffs) {
    const definition = rules.buffs.find((buff) => buff.id === buffId)
    for (const [dimensionId, adjustment] of Object.entries(definition?.adjustments ?? {})) {
      const dimension = limits.get(dimensionId)
      if (!dimension) continue
      const current = abilities[dimensionId] ?? dimension.start
      abilities[dimensionId] = Math.min(dimension.max, Math.max(dimension.min, current + adjustment))
    }
  }
  return {
    name: config.name,
    gender: config.gender,
    age: 0,
    personality: config.personality,
    buffs: [...config.buffs],
    desire: config.desire,
    abilities,
    assets: []
  }
}

export function buildInitialSnapshot(options: {
  config: CreationConfig
  rules: RuleConfig
  startWorldVersionId: string
  candidateEventIds: string[]
}): Snapshot {
  const { config, rules, startWorldVersionId, candidateEventIds } = options
  const protagonist = buildProtagonist(config, rules)
  return {
    protagonist,
    npcs: [],
    relationships: [],
    history: [],
    declarations: [],
    pendingEffects: [],
    candidateEventIds,
    reachableWorldVersionIds: [startWorldVersionId]
  }
}

export interface RoundSynthesisPlan {
  adoptWorldVersionId?: string | null
  timespanYears: number
  gameTimeYears: number
  /** 采用事件的静态能力效果：每维一次应用并钳制 */
  effects: Record<string, number>
  llmEffects: LlmEffect[]
  newNpcs: NewNpcInput[]
  narrative: string
  input: RoundInput | null
}

export function synthesizeSnapshot(
  prev: Snapshot,
  rules: RuleConfig,
  plan: RoundSynthesisPlan
): Snapshot {
  const snapshot: Snapshot = {
    protagonist: { ...prev.protagonist, abilities: { ...prev.protagonist.abilities } },
    npcs: prev.npcs.map((npc) => ({ ...npc })),
    relationships: prev.relationships.map((relationship) => ({ ...relationship })),
    history: prev.history.map((entry) => ({ ...entry })),
    declarations: prev.declarations.map((declaration) => ({ ...declaration })),
    pendingEffects: [...prev.pendingEffects],
    candidateEventIds: [...prev.candidateEventIds],
    reachableWorldVersionIds: [...prev.reachableWorldVersionIds]
  }
  ageAllCast(snapshot, plan.timespanYears)
  const limits = new Map(rules.dimensions.map((dimension) => [dimension.id, dimension]))
  for (const [dimensionId, delta] of Object.entries(plan.effects)) {
    const dimension = limits.get(dimensionId)
    if (!dimension) throw Object.assign(new Error(`未知能力维度：${dimensionId}`), { code: 'invalid_field' })
    const current = snapshot.protagonist.abilities[dimension.id] ?? dimension.start
    snapshot.protagonist.abilities[dimension.id] = Math.min(dimension.max, Math.max(dimension.min, current + delta))
  }
  const { npcs, relationships } = integrateNewNpcs(snapshot, plan.newNpcs, plan.gameTimeYears)
  snapshot.npcs = npcs
  snapshot.relationships = relationships
  for (const effect of plan.llmEffects) {
    if (effect.category === 'resource') {
      snapshot.protagonist.assets.push(effect.description)
    } else if (effect.category === 'relationship') {
      if (!effect.target) throw Object.assign(new Error('关系效果缺少目标人物'), { code: 'invalid_field' })
      const relationship = snapshot.relationships.find((item) => item.npcName === effect.target)
      if (!relationship) {
        throw Object.assign(new Error(`关系效果指向未知人物：${effect.target}`), { code: 'invalid_field' })
      }
      relationship.description = effect.description
    } else {
      snapshot.pendingEffects.push(effect.description)
    }
  }
  if (plan.input) {
    snapshot.declarations.push({
      text: plan.input.text,
      madeAtGameTimeYears: snapshot.protagonist.age - plan.timespanYears
    })
  }
  snapshot.history.push({ gameTimeYears: plan.gameTimeYears, text: plan.narrative })
  if (plan.adoptWorldVersionId && !snapshot.reachableWorldVersionIds.includes(plan.adoptWorldVersionId)) {
    snapshot.reachableWorldVersionIds.push(plan.adoptWorldVersionId)
  }
  return snapshot
}
