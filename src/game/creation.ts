import { deriveSummary, validateBirthConfig, validateEventDescriptor, validateLabelLibrary, validateRuleConfig } from '../shared/schema.ts'
import type { CreationConfig, EventDescriptor, EventLabel, RuleConfig, SaveDocument } from '../shared/types.ts'
import { buildInitialSnapshot } from './state.ts'

export interface CreateLifeInput {
  config: CreationConfig
  rules: RuleConfig
  events: EventDescriptor[]
  /** 事件标签层级：随本局持久化，事件标签必须引用其中条目 */
  labels: EventLabel[]
  idGen: () => string
  now?: () => Date
  /** 创建时导入的世界文本：成为本局第一个生效版本；缺省使用默认世界 */
  worldText?: string
}

function originOf(config: CreationConfig): 'birth' {
  return config.kind
}

function titleOf(config: CreationConfig): string {
  return `${config.name} 的人生`
}

export function createLifeDocument(input: CreateLifeInput): SaveDocument {
  const rules = validateRuleConfig(input.rules)
  const config = validateBirthConfig(input.config, rules)
  if (rules.dimensions.length === 0) {
    throw Object.assign(new Error('规则配置必须声明至少一个能力维度'), { code: 'invalid_config' })
  }
  const labels = validateLabelLibrary(input.labels)
  const dimensionIds = rules.dimensions.map((dimension) => dimension.id)
  const events = input.events.map((event) => validateEventDescriptor(event, { labels, dimensionIds }))
  const now = (input.now ?? (() => new Date()))()
  const createdAt = now.toISOString()
  const nodeId = input.idGen()
  const worldVersionId = input.idGen()
  const snapshot = buildInitialSnapshot({
    config,
    rules,
    startWorldVersionId: worldVersionId,
    candidateEventIds: events.map((event) => event.eventId)
  })
  const saveId = input.idGen()
  const document: SaveDocument = {
    formatVersion: 1,
    saveId,
    branchId: saveId,
    title: titleOf(config),
    derivedFrom: null,
    createdAt,
    updatedAt: createdAt,
    currentNodeId: nodeId,
    worldVersions: [
      {
        worldVersionId,
        ...(input.worldText?.trim()
          ? { text: input.worldText, summary: deriveSummary(input.worldText) }
          : { text: rules.startWorld.text, summary: rules.startWorld.summary }),
        sourceBranchId: saveId,
        sourceNodeId: nodeId,
        createdAt,
        status: 'ready'
      }
    ],
    nodes: [
      {
        nodeId,
        parentNodeId: null,
        gameTimeYears: snapshot.protagonist.age,
        worldVersionId,
        snapshot,
        record: {
          kind: 'creation',
          origin: originOf(config),
          createdAt,
          summary: `${config.name} 出生了，人生从观察期开始`
        }
      }
    ],
    eventCatalog: events,
    eventLabels: input.labels.map((label) => ({ ...label })),
    pendingRound: null
  }
  return document
}
