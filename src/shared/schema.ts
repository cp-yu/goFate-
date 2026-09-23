import type {
  BirthConfig,
  BuffDefinition,
  CompletedNode,
  EventPools,
  EventDescriptor,
  PendingRound,
  RuleConfig,
  SaveDocument,
  SeedConfig,
  Snapshot
} from './types.ts'

export class ValidationError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'ValidationError'
  }
}

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

export function assertSafeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID.test(value)) {
    throw new ValidationError('invalid_id', `${label} 包含不被接受的字符`)
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireString(value: unknown, label: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
    throw new ValidationError('invalid_field', `${label} 缺失或为空`)
  }
  return value
}

function requireInt(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError('invalid_field', `${label} 必须是 ${min} 到 ${max} 之间的整数`)
  }
  return value
}

export function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new ValidationError('invalid_field', `${label} 必须是字符串数组`)
  }
  return value as string[]
}

export function validateRuleConfig(value: unknown): RuleConfig {
  if (!isRecord(value)) throw new ValidationError('invalid_config', '规则配置必须是对象')
  if (value.formatVersion !== 1) {
    throw new ValidationError('unsupported_format', `不支持的规则配置版本 ${String(value.formatVersion)}`)
  }
  const dimensions = value.dimensions
  if (!Array.isArray(dimensions) || dimensions.length === 0) {
    throw new ValidationError('invalid_field', '规则配置必须声明至少一个能力维度')
  }
  for (const dimension of dimensions) {
    if (!isRecord(dimension)) throw new ValidationError('invalid_field', '能力维度必须是对象')
    assertSafeId(dimension.id, '能力维度 id')
    requireString(dimension.name, '能力维度名称')
    requireInt(dimension.min, '维度下限', 0, 1_000_000)
    requireInt(dimension.max, '维度上限', 0, 1_000_000)
    requireInt(dimension.start, '维度初始值', dimension.min as number, dimension.max as number)
  }
  const personalities = requireStringArray(value.personalities, '性格列表')
  if (personalities.length === 0) throw new ValidationError('invalid_field', '性格列表不能为空')
  const buffs = value.buffs
  if (!Array.isArray(buffs)) throw new ValidationError('invalid_field', 'Buff 列表必须是数组')
  for (const buff of buffs) {
    if (!isRecord(buff)) throw new ValidationError('invalid_field', 'Buff 必须是对象')
    assertSafeId(buff.id, 'Buff id')
    requireString(buff.name, 'Buff 名称')
    requireString(buff.description, 'Buff 描述')
  }
  requireInt(value.desireMax, '心想事成度上限', 1, 1_000_000)
  const deltas = value.contributionDeltas
  if (!Array.isArray(deltas) || deltas.length < 2 || deltas.length > 10 || deltas.some((item) => typeof item !== 'number' || !Number.isInteger(item))) {
    throw new ValidationError('invalid_field', '贡献等级映射必须是有序整数数组（2–10 项）')
  }
  if (!Array.isArray(value.timespans)) throw new ValidationError('invalid_field', '时间跨度必须是数组')
  for (const timespan of value.timespans) {
    if (!isRecord(timespan)) throw new ValidationError('invalid_field', '时间跨度必须是对象')
    assertSafeId(timespan.id, '时间跨度 id')
    requireString(timespan.name, '时间跨度名称')
    requireInt(timespan.years, '时间跨度年数', 1, 100)
  }
  if (!Array.isArray(value.eventCountOptions)) {
    throw new ValidationError('invalid_field', '事件数量选项必须是数组')
  }
  for (const option of value.eventCountOptions) {
    if (!isRecord(option)) throw new ValidationError('invalid_field', '事件数量选项必须是对象')
    assertSafeId(option.id, '事件数量选项 id')
    requireString(option.name, '事件数量选项名称')
    requireInt(option.min, '事件数量下限', 0, 255)
    requireInt(option.max, '事件数量上限', 0, 255)
  }
  if (typeof value.eventEligibilityThreshold !== 'number' || !Number.isFinite(value.eventEligibilityThreshold) || value.eventEligibilityThreshold < 0 || value.eventEligibilityThreshold > 1) {
    throw new ValidationError('invalid_field', '事件发生前提阈值必须是 0 到 1 之间的数值')
  }
  if (!isRecord(value.startWorld)) throw new ValidationError('invalid_field', '起始世界必须是对象')
  assertSafeId(value.startWorld.id, '起始世界 id')
  requireString(value.startWorld.text, '起始世界描述')
  return value as unknown as RuleConfig
}

function validateCreationCommon(value: Record<string, unknown>, rules: RuleConfig): void {
  requireString(value.name, '角色姓名')
  const personality = requireString(value.personality, '性格')
  if (!rules.personalities.includes(personality)) {
    throw new ValidationError('invalid_field', `未知性格：${personality}`)
  }
  const buffs = requireStringArray(value.buffs, 'Buff')
  const knownBuffIds = new Set(rules.buffs.map((buff) => buff.id))
  for (const buff of buffs) {
    if (!knownBuffIds.has(buff)) {
      throw new ValidationError('invalid_field', `未知 Buff：${buff}`)
    }
  }
  requireInt(value.desire, '心想事成度', 0, rules.desireMax)
}

export function validateBirthConfig(value: unknown, rules: RuleConfig): BirthConfig {
  if (!isRecord(value) || value.kind !== 'birth') {
    throw new ValidationError('invalid_field', '出生配置缺少 kind: birth')
  }
  validateCreationCommon(value, rules)
  return value as unknown as BirthConfig
}

export function validateSeedConfig(value: unknown, rules: RuleConfig): SeedConfig {
  if (!isRecord(value) || value.kind !== 'seed') {
    throw new ValidationError('invalid_field', 'Seed 配置缺少 kind: seed')
  }
  validateCreationCommon(value, rules)
  requireInt(value.age, 'Seed 年龄', 18, 120)
  requireString(value.background, 'Seed 背景')
  const history = value.history
  if (!Array.isArray(history)) throw new ValidationError('invalid_field', 'Seed 履历必须是数组')
  for (const entry of history) {
    if (!isRecord(entry)) throw new ValidationError('invalid_field', '履历条目必须是对象')
    requireInt(entry.gameTimeYears, '履历时间', 0, 500)
    requireString(entry.text, '履历内容')
  }
  if (value.abilities !== undefined) {
    if (!isRecord(value.abilities)) throw new ValidationError('invalid_field', 'Seed 能力必须是对象')
    const dimensionIds = new Set(rules.dimensions.map((dimension) => dimension.id))
    for (const [id, level] of Object.entries(value.abilities)) {
      if (!dimensionIds.has(id)) {
        throw new ValidationError('invalid_field', `未知能力维度：${id}`)
      }
      const dimension = rules.dimensions.find((item) => item.id === id)!
      requireInt(level, `能力 ${id}`, dimension.min, dimension.max)
    }
  }
  if (value.npcs !== undefined) {
    if (!Array.isArray(value.npcs)) throw new ValidationError('invalid_field', 'Seed 人物必须是数组')
    for (const npc of value.npcs) {
      if (!isRecord(npc)) throw new ValidationError('invalid_field', 'Seed 人物必须是对象')
      requireString(npc.name, 'Seed 人物姓名')
      requireInt(npc.age, 'Seed 人物年龄', 0, 500)
      requireString(npc.relationship, 'Seed 人物关系')
    }
  }
  return value as unknown as SeedConfig
}

function validateSnapshot(value: unknown, document: SaveDocumentShape): Snapshot {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '快照必须是对象')
  const protagonist = value.protagonist
  if (!isRecord(protagonist)) throw new ValidationError('invalid_field', '主角资料缺失')
  requireString(protagonist.name, '主角姓名')
  requireInt(protagonist.age, '主角年龄', 0, 500)
  requireString(protagonist.personality, '主角性格')
  requireStringArray(protagonist.buffs, '主角 Buff')
  requireInt(protagonist.desire, '主角心想事成度', 0, 1_000_000)
  if (!isRecord(protagonist.abilities)) throw new ValidationError('invalid_field', '主角能力必须是对象')
  const candidateEventIds = requireStringArray(value.candidateEventIds, '候选事件')
  for (const eventId of candidateEventIds) {
    if (!document.eventCatalog.has(eventId)) {
      throw new ValidationError('reference', `候选事件 ${eventId} 不在事件目录中`)
    }
  }
  const reachable = requireStringArray(value.reachableWorldVersionIds, '可达世界版本')
  for (const worldVersionId of reachable) {
    if (!document.worldVersions.has(worldVersionId)) {
      throw new ValidationError('reference', `快照引用的世界版本 ${worldVersionId} 不存在`)
    }
  }
  return value as unknown as Snapshot
}

interface SaveDocumentShape {
  eventCatalog: Set<string>
  worldVersions: Set<string>
}

function validateNode(value: unknown, document: SaveDocumentShape, seen: Map<string, CompletedNode>): CompletedNode {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '完成节点必须是对象')
  const nodeId = assertSafeId(value.nodeId, '节点 id')
  if (seen.has(nodeId)) throw new ValidationError('reference', `节点 ${nodeId} 重复`)
  if (value.parentNodeId !== null) {
    const parentNodeId = assertSafeId(value.parentNodeId, '父节点 id')
    if (!seen.has(parentNodeId)) {
      throw new ValidationError('reference', `节点 ${nodeId} 的父节点 ${parentNodeId} 不存在或不在其之前`)
    }
  }
  requireInt(value.gameTimeYears, '节点游戏时间', 0, 100_000)
  const worldVersionId = assertSafeId(value.worldVersionId, '节点世界版本')
  if (!document.worldVersions.has(worldVersionId)) {
    throw new ValidationError('reference', `节点 ${nodeId} 引用的世界版本不存在`)
  }
  validateSnapshot(value.snapshot, document)
  const record = value.record
  if (!isRecord(record) || (record.kind !== 'creation' && record.kind !== 'round')) {
    throw new ValidationError('invalid_field', '节点记录缺少合法记录')
  }
  requireString(record.createdAt, '记录时间', true)
  if (record.kind === 'creation') {
    requireString(record.summary, '记录摘要', true)
  } else {
    assertSafeId(record.roundId, '轮次 id')
    requireInt(record.timespanYears, '轮次时间跨度', 1, 100)
    assertSafeId(record.worldVersionId, '轮次世界版本')
    requireInt(record.requestedEventCount, '请求事件数量', 0, 255)
    requireInt(record.actualEventCount, '实际事件数量', 0, 255)
    requireString(record.narrative, '轮次叙事', true)
  }
  const node = value as unknown as CompletedNode
  seen.set(nodeId, node)
  return node
}

export function validateSaveDocument(value: unknown): SaveDocument {
  if (!isRecord(value)) throw new ValidationError('invalid_format', '存档必须是 JSON 对象')
  if (value.formatVersion !== 1) {
    throw new ValidationError('unsupported_format', `不支持的存档格式版本 ${String(value.formatVersion)}`)
  }
  assertSafeId(value.saveId, '存档 id')
  assertSafeId(value.branchId, '分支 id')
  requireString(value.title, '存档标题')
  requireString(value.createdAt, '创建时间')
  requireString(value.updatedAt, '更新时间')
  if (value.derivedFrom !== null && value.derivedFrom !== undefined) {
    if (!isRecord(value.derivedFrom)) throw new ValidationError('invalid_field', '分支来源必须是对象')
    assertSafeId(value.derivedFrom.sourceSaveId, '来源存档 id')
    assertSafeId(value.derivedFrom.sourceNodeId, '来源节点 id')
  }
  const worldVersions = value.worldVersions
  if (!Array.isArray(worldVersions)) throw new ValidationError('invalid_field', '世界版本必须是数组')
  const worldIds = new Set<string>()
  for (const world of worldVersions) {
    if (!isRecord(world)) throw new ValidationError('invalid_field', '世界版本必须是对象')
    const worldVersionId = assertSafeId(world.worldVersionId, '世界版本 id')
    if (worldIds.has(worldVersionId)) throw new ValidationError('reference', `世界版本 ${worldVersionId} 重复`)
    requireString(world.text, '世界文本')
    assertSafeId(world.sourceBranchId, '世界来源分支')
    assertSafeId(world.sourceNodeId, '世界来源节点')
    requireString(world.createdAt, '世界创建时间')
    if (world.status !== 'ready') throw new ValidationError('invalid_field', '世界版本状态必须是 ready')
    worldIds.add(worldVersionId)
  }
  const catalog = value.eventCatalog
  if (!Array.isArray(catalog)) throw new ValidationError('invalid_field', '事件目录必须是数组')
  const catalogIds = new Set<string>()
  for (const event of catalog) {
    const descriptor = validateEventDescriptor(event)
    if (catalogIds.has(descriptor.eventId)) {
      throw new ValidationError('reference', `事件 ${descriptor.eventId} 重复`)
    }
    catalogIds.add(descriptor.eventId)
  }
  const shape: SaveDocumentShape = { eventCatalog: catalogIds, worldVersions: worldIds }
  const nodesRaw = value.nodes
  if (!Array.isArray(nodesRaw) || nodesRaw.length === 0) {
    throw new ValidationError('invalid_field', '存档必须包含至少一个完成节点')
  }
  const seen = new Map<string, CompletedNode>()
  for (const node of nodesRaw) {
    validateNode(node, shape, seen)
  }
  const currentNodeId = assertSafeId(value.currentNodeId, '当前节点 id')
  if (!seen.has(currentNodeId)) {
    throw new ValidationError('reference', `当前节点 ${currentNodeId} 不存在`)
  }
  const pendingRound = value.pendingRound
  if (pendingRound !== null && pendingRound !== undefined) {
    if (!isRecord(pendingRound)) throw new ValidationError('invalid_field', '待提交轮次必须是对象')
    requireString(pendingRound.roundId, '待提交轮次 id')
    assertSafeId(pendingRound.startNodeId, '待提交轮次起始节点')
    requireString(pendingRound.phase, '待提交轮次阶段')
    requireString(pendingRound.updatedAt, '待提交轮次更新时间')
  }
  return value as unknown as SaveDocument
}

export function validateEventDescriptor(value: unknown): EventDescriptor {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '事件描述必须是对象')
  const eventId = assertSafeId(value.eventId, '事件 id')
  requireString(value.text, '事件文本')
  requireStringArray(value.conflictKeys, '事件冲突标记')
  if (value.source !== 'sample' && value.source !== 'derived' && value.source !== 'imported' && value.source !== 'remake') {
    throw new ValidationError('invalid_field', `事件 ${eventId} 来源不合法`)
  }
  return value as unknown as EventDescriptor
}

export function validateEventPools(value: unknown, catalogIds: ReadonlySet<string>): EventPools {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '事件年龄池必须是对象')
  const result: Partial<EventPools> = {}
  for (const poolId of ['child-observation', 'intervention'] as const) {
    const ids = value[poolId]
    if (!Array.isArray(ids)) throw new ValidationError('invalid_field', `年龄池 ${poolId} 必须是数组`)
    const unique = new Set<string>()
    for (const id of ids) {
      assertSafeId(id, `年龄池 ${poolId} 事件 id`)
      if (!catalogIds.has(id)) {
        throw new ValidationError('invalid_field', `年龄池 ${poolId} 引用了事件目录之外的 ${id}`)
      }
      unique.add(id)
    }
    result[poolId] = [...unique]
  }
  return result as EventPools
}

export function validateBuffDefinition(value: unknown, rules: RuleConfig): BuffDefinition {
  if (!isRecord(value)) throw new ValidationError('invalid_field', 'Buff 定义必须是对象')
  assertSafeId(value.id, 'Buff id')
  requireString(value.name, 'Buff 名称')
  requireString(value.description, 'Buff 描述')
  if (value.adjustments !== undefined) {
    if (!isRecord(value.adjustments)) throw new ValidationError('invalid_field', 'Buff 能力调整必须是对象')
    const dimensionIds = new Set(rules.dimensions.map((dimension) => dimension.id))
    for (const [dimensionId, amount] of Object.entries(value.adjustments)) {
      if (!dimensionIds.has(dimensionId)) {
        throw new ValidationError('invalid_field', `Buff 调整引用未知能力维度：${dimensionId}`)
      }
      if (typeof amount !== 'number' || !Number.isInteger(amount)) {
        throw new ValidationError('invalid_field', `Buff 调整 ${dimensionId} 必须是整数`)
      }
    }
  }
  if (value.sourceRef !== undefined) requireString(value.sourceRef, 'Buff 来源引用')
  return value as unknown as BuffDefinition
}

const PENDING_PHASES = ['判断', '补全', '选择', '演绎', '合成', '提交']

export function validatePendingRound(value: unknown): PendingRound {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '待提交轮次必须是对象')
  requireString(value.roundId, '待提交轮次 id')
  assertSafeId(value.startNodeId, '待提交轮次起始节点')
  if (typeof value.phase !== 'string' || !PENDING_PHASES.includes(value.phase)) {
    throw new ValidationError('invalid_field', `待提交轮次阶段不合法：${String(value.phase)}`)
  }
  requireString(value.updatedAt, '待提交轮次更新时间', true)
  return value as unknown as PendingRound
}
