import type {
  BirthConfig,
  CompletedNode,
  EventPools,
  EventDescriptor,
  EventLabel,
  EventStaticData,
  PendingRound,
  ProfileAxis,
  RangeProfile,
  RuleConfig,
  SaveDocument,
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
  const buffs = value.buffs
  if (!Array.isArray(buffs)) throw new ValidationError('invalid_field', 'Buff 列表必须是数组')
  if (buffs.length !== 10) {
    throw new ValidationError('invalid_field', `开局 Buff 候选必须恰好 10 个，当前 ${buffs.length} 个`)
  }
  for (const buff of buffs) {
    if (!isRecord(buff)) throw new ValidationError('invalid_field', 'Buff 必须是对象')
    assertSafeId(buff.id, 'Buff id')
    requireString(buff.name, 'Buff 名称')
    requireString(buff.description, 'Buff 描述')
  }
  requireInt(value.desireMax, '心想事成度上限', 1, 100)
  if (!Array.isArray(value.timespans)) throw new ValidationError('invalid_field', '时间跨度必须是数组')
  for (const timespan of value.timespans) {
    if (!isRecord(timespan)) throw new ValidationError('invalid_field', '时间跨度必须是对象')
    assertSafeId(timespan.id, '时间跨度 id')
    requireString(timespan.name, '时间跨度名称')
    requireInt(timespan.years, '时间跨度年数', 1, 100)
  }
  if (!isRecord(value.startWorld)) throw new ValidationError('invalid_field', '起始世界必须是对象')
  assertSafeId(value.startWorld.id, '起始世界 id')
  requireString(value.startWorld.text, '起始世界描述')
  requireString(value.startWorld.summary, '起始世界摘要')
  return value as unknown as RuleConfig
}

function validateCreationCommon(value: Record<string, unknown>, rules: RuleConfig): void {
  requireString(value.name, '角色姓名')
  requireString(value.gender, '性别')
  requireString(value.personality, '性格')
  const buffs = requireStringArray(value.buffs, 'Buff')
  if (buffs.length > 3) {
    throw new ValidationError('invalid_field', '开局 Buff 至多选择 3 个')
  }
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
    requireString(record.narrative, '轮次叙事', true)
  }
  const node = value as unknown as CompletedNode
  seen.set(nodeId, node)
  return node
}

export function validateSaveDocument(value: unknown, options: { allowCompat?: boolean } = {}): SaveDocument {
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
    requireString(world.summary, `世界 ${worldVersionId} 摘要`)
    assertSafeId(world.sourceBranchId, '世界来源分支')
    assertSafeId(world.sourceNodeId, '世界来源节点')
    requireString(world.createdAt, '世界创建时间')
    if (world.status !== 'ready') throw new ValidationError('invalid_field', '世界版本状态必须是 ready')
    worldIds.add(worldVersionId)
  }
  const catalog = value.eventCatalog
  if (!Array.isArray(catalog)) throw new ValidationError('invalid_field', '事件目录必须是数组')
  const labels = validateLabelLibrary(value.eventLabels)
  const staticContext: StaticContext = {
    labels,
    dimensionIds: Array.isArray(value.nodes) ? saveDimensionIds(value as unknown as SaveDocument) : [],
    allowCompat: options.allowCompat === true
  }
  const catalogIds = new Set<string>()
  for (const event of catalog) {
    const descriptor = validateEventDescriptor(event, staticContext)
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

export function validateEventDescriptor(value: unknown, context?: StaticContext): EventDescriptor {
  if (!isRecord(value)) throw new ValidationError('invalid_field', '事件描述必须是对象')
  const eventId = assertSafeId(value.eventId, '事件 id')
  requireString(value.text, '事件文本')
  requireStringArray(value.conflictKeys, '事件冲突标记')
  if (value.source !== 'sample' && value.source !== 'derived' && value.source !== 'imported' && value.source !== 'remake') {
    throw new ValidationError('invalid_field', `事件 ${eventId} 来源不合法`)
  }
  if (context) validateStaticData(value, context, `事件 ${eventId} `)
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


export const PROFILE_AXES: readonly ProfileAxis[] = ['stage', 'capability', 'resources', 'relations', 'pressure', 'change']
export const AXIS_MAX = 10

/** 校验标签库：id 唯一、父引用存在且无环；返回按 id 索引的标签 */
export function validateLabelLibrary(value: unknown): Map<string, EventLabel> {
  if (!Array.isArray(value)) throw new ValidationError('invalid_field', '标签层级必须是数组')
  const labels = new Map<string, EventLabel>()
  for (const item of value) {
    if (!isRecord(item)) throw new ValidationError('invalid_field', '标签必须是对象')
    const id = assertSafeId(item.id, '标签 id')
    if (labels.has(id)) throw new ValidationError('reference', `标签 ${id} 重复`)
    requireString(item.name, `标签 ${id} 名称`)
    if (item.parentId !== null) assertSafeId(item.parentId, `标签 ${id} 父标签`)
    labels.set(id, item as unknown as EventLabel)
  }
  for (const label of labels.values()) {
    const seen = new Set<string>([label.id])
    let parentId = label.parentId
    while (parentId !== null) {
      const parent = labels.get(parentId)
      if (!parent) throw new ValidationError('reference', `标签 ${label.id} 的父标签 ${parentId} 不存在`)
      if (seen.has(parentId)) throw new ValidationError('reference', `标签 ${label.id} 的父链成环`)
      seen.add(parentId)
      parentId = parent.parentId
    }
  }
  return labels
}

/** 标签及其全部祖先（由持久化父引用推导） */
export function labelLineage(labels: ReadonlyMap<string, EventLabel>, id: string): string[] {
  const lineage: string[] = []
  for (let cursor: string | null = id; cursor !== null; cursor = labels.get(cursor)?.parentId ?? null) {
    lineage.push(cursor)
  }
  return lineage
}

export interface StaticContext {
  labels: ReadonlyMap<string, EventLabel>
  dimensionIds: readonly string[]
  allowCompat?: boolean
}

export function validateRangeProfile(value: unknown, label: string): RangeProfile {
  if (!isRecord(value)) throw new ValidationError('invalid_field', `${label}缺失`)
  for (const axis of PROFILE_AXES) {
    const range = value[axis]
    if (range === null) continue
    if (
      !Array.isArray(range) ||
      range.length !== 2 ||
      range.some((bound) => typeof bound !== 'number' || !Number.isInteger(bound) || bound < 0 || bound > AXIS_MAX) ||
      range[0] > range[1]
    ) {
      throw new ValidationError('invalid_field', `${label}的 ${axis} 必须是不限或 0–${AXIS_MAX} 内的有效整数区间`)
    }
  }
  return value as unknown as RangeProfile
}

/** leafOnly：新写入事件须引用当前叶子；已持久化目录在标签库生长后只校验引用与最具体集合 */
export function validateLeafLabels(value: unknown, labels: ReadonlyMap<string, EventLabel>, label: string, leafOnly = true): string[] {
  const ids = requireStringArray(value, label)
  const parents = new Set([...labels.values()].map((item) => item.parentId))
  for (const id of ids) {
    if (!labels.has(id)) throw new ValidationError('reference', `${label}引用了不存在的标签 ${id}`)
    if (leafOnly && parents.has(id)) throw new ValidationError('invalid_field', `${label}须引用叶子标签：${id} 仍有子标签`)
  }
  if (new Set(ids).size !== ids.length) throw new ValidationError('invalid_field', `${label}包含重复标签`)
  for (const id of ids) {
    const ancestors = labelLineage(labels, id).slice(1)
    const redundant = ids.find((other) => ancestors.includes(other))
    if (redundant) {
      throw new ValidationError('invalid_field', `${label}须只保存最具体标签：${redundant} 是 ${id} 的祖先`)
    }
  }
  return ids
}

/** 校验可复用事件的静态数据；兼容事件仅在 allowCompat 时接受且必须是明确默认值 */
export function validateStaticData(value: Record<string, unknown>, context: StaticContext, label: string): EventStaticData {
  const contextProfile = validateRangeProfile(value.contextProfile, `${label}处境画像`)
  const outcomeProfile = validateRangeProfile(value.outcomeProfile, `${label}结果画像`)
  const labels = validateLeafLabels(value.labels, context.labels, `${label}标签`, true)
  if (!isRecord(value.effects)) throw new ValidationError('invalid_field', `${label}能力效果缺失`)
  const effects = value.effects
  const keys = Object.keys(effects)
  if (keys.length !== context.dimensionIds.length || context.dimensionIds.some((id) => !keys.includes(id))) {
    throw new ValidationError('invalid_field', `${label}能力效果必须恰好覆盖全部能力维度`)
  }
  for (const [id, amount] of Object.entries(effects)) {
    if (typeof amount !== 'number' || !Number.isInteger(amount)) {
      throw new ValidationError('invalid_field', `${label}能力效果 ${id} 必须是整数`)
    }
  }
  if (value.compat !== undefined) {
    const isDefault =
      value.compat === true &&
      labels.length === 0 &&
      PROFILE_AXES.every((axis) => contextProfile[axis] === null && outcomeProfile[axis] === null) &&
      Object.values(effects).every((amount) => amount === 0)
    if (!context.allowCompat || !isDefault) {
      throw new ValidationError('invalid_field', `${label}不是可写入的兼容事件`)
    }
  } else if (labels.length === 0) {
    throw new ValidationError('invalid_field', `${label}至少需要一个标签`)
  }
  return { contextProfile, outcomeProfile, labels, effects: effects as Record<string, number> }
}

export function deriveSummary(text: string): string {
  const trimmed = text.trim()
  return trimmed.length > 120 ? `${trimmed.slice(0, 120)}…` : trimmed
}

function openProfile(): RangeProfile {
  return Object.fromEntries(PROFILE_AXES.map((axis) => [axis, null])) as RangeProfile
}

/** 读取旧存档：仅为整体缺失的新增字段填入明确兼容默认值；部分缺失留给严格校验拒绝 */
export function normalizeLegacySave(value: unknown): unknown {
  if (!isRecord(value)) return value
  const document: Record<string, unknown> = { ...value }
  if (document.eventLabels === undefined) document.eventLabels = []
  if (Array.isArray(document.worldVersions)) {
    document.worldVersions = document.worldVersions.map((world) =>
      isRecord(world) && world.summary === undefined && typeof world.text === 'string'
        ? { ...world, summary: deriveSummary(world.text) }
        : world
    )
  }
  const firstNode = Array.isArray(document.nodes) ? document.nodes[0] : undefined
  const abilities = isRecord(firstNode) && isRecord(firstNode.snapshot) && isRecord(firstNode.snapshot.protagonist)
    ? firstNode.snapshot.protagonist.abilities
    : undefined
  const dimensionIds = isRecord(abilities) ? Object.keys(abilities) : []
  if (Array.isArray(document.eventCatalog)) {
    document.eventCatalog = document.eventCatalog.map((event) =>
      isRecord(event) && ['contextProfile', 'outcomeProfile', 'labels', 'effects'].every((key) => event[key] === undefined)
        ? {
            ...event,
            contextProfile: openProfile(),
            outcomeProfile: openProfile(),
            labels: [],
            effects: Object.fromEntries(dimensionIds.map((id) => [id, 0])),
            compat: true
          }
        : event
    )
  }
  return document
}

/** 存档能力维度集合：取出生节点主角能力键 */
export function saveDimensionIds(document: Pick<SaveDocument, 'nodes'>): string[] {
  return Object.keys(document.nodes[0]?.snapshot.protagonist.abilities ?? {})
}
