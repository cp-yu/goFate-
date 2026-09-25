import { validateBirthConfig, validateEventDescriptor, validateRuleConfig } from '../shared/schema.ts'
import type { CreationConfig, EventDescriptor, RuleConfig, SaveDocument } from '../shared/types.ts'
import { buildInitialSnapshot } from './state.ts'

export interface CreateLifeInput {
  config: CreationConfig
  rules: RuleConfig
  events: EventDescriptor[]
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
  const events = input.events.map((event) => validateEventDescriptor(event))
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
        text: input.worldText?.trim() ? input.worldText : rules.startWorld.text,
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
    pendingRound: null
  }
  return document
}
