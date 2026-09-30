import { validateSaveDocument } from '../shared/schema.ts'
import type { CompletedNode, SaveDocument, Snapshot } from '../shared/types.ts'

export interface CopyLifeInput {
  source: SaveDocument
  nodeId?: string
  idGen: () => string
  now?: Date
}

function ancestryOf(nodes: CompletedNode[], nodeId: string): CompletedNode[] {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]))
  const selected = byId.get(nodeId)
  if (!selected) {
    throw Object.assign(new Error(`恢复点 ${nodeId} 不存在于源存档`), { code: 'reference' })
  }
  const chain: CompletedNode[] = []
  let cursor: CompletedNode | undefined = selected
  while (cursor) {
    chain.unshift(cursor)
    cursor = cursor.parentNodeId ? byId.get(cursor.parentNodeId) : undefined
    if (cursor && chain.includes(cursor)) {
      throw Object.assign(new Error('存档节点父子关系成环'), { code: 'reference' })
    }
  }
  return chain
}

function cloneSnapshot(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    protagonist: { ...snapshot.protagonist, abilities: { ...snapshot.protagonist.abilities } },
    npcs: snapshot.npcs.map((npc) => ({ ...npc })),
    relationships: snapshot.relationships.map((relationship) => ({ ...relationship })),
    history: snapshot.history.map((entry) => ({ ...entry })),
    declarations: snapshot.declarations.map((declaration) => ({ ...declaration })),
    pendingEffects: [...snapshot.pendingEffects],
    candidateEventIds: [...snapshot.candidateEventIds],
    reachableWorldVersionIds: [...snapshot.reachableWorldVersionIds]
  }
}

export function copyLife(input: CopyLifeInput): SaveDocument {
  const source = validateSaveDocument(input.source, { allowCompat: true })
  const targetNodeId = input.nodeId ?? source.currentNodeId
  const chain = ancestryOf(source.nodes, targetNodeId)
  const now = input.now ?? new Date()
  const createdAt = now.toISOString()
  const nodeIdMap = new Map<string, string>()
  for (const node of chain) {
    nodeIdMap.set(node.nodeId, input.idGen())
  }
  const reachableWorldIds = new Set<string>()
  const reachableEventIds = new Set<string>()
  for (const node of chain) {
    reachableWorldIds.add(node.worldVersionId)
    for (const worldVersionId of node.snapshot.reachableWorldVersionIds) {
      reachableWorldIds.add(worldVersionId)
    }
    for (const eventId of node.snapshot.candidateEventIds) {
      reachableEventIds.add(eventId)
    }
  }
  const nodes: CompletedNode[] = chain.map((node) => ({
    nodeId: nodeIdMap.get(node.nodeId)!,
    parentNodeId: node.parentNodeId ? nodeIdMap.get(node.parentNodeId)! : null,
    gameTimeYears: node.gameTimeYears,
    worldVersionId: node.worldVersionId,
    snapshot: cloneSnapshot(node.snapshot),
    record: { ...node.record }
  }))
  const saveId = input.idGen()
  return {
    formatVersion: 1,
    saveId,
    branchId: saveId,
    title: `${source.title}（新分支）`,
    derivedFrom: { sourceSaveId: source.saveId, sourceNodeId: targetNodeId },
    createdAt,
    updatedAt: createdAt,
    currentNodeId: nodeIdMap.get(targetNodeId)!,
    worldVersions: source.worldVersions
      .filter((world) => reachableWorldIds.has(world.worldVersionId))
      .map((world) => ({ ...world })),
    nodes,
    eventCatalog: source.eventCatalog
      .filter((event) => reachableEventIds.has(event.eventId))
      .map((event) => ({ ...event })),
    eventLabels: source.eventLabels.map((label) => ({ ...label })),
    pendingRound: null
  }
}
