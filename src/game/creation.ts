import { validateBirthConfig, validateEventDescriptor, validateRuleConfig, validateSeedConfig } from '../shared/schema.ts'
import type { CreationConfig, EventDescriptor, RuleConfig, SaveDocument } from '../shared/types.ts'
import { buildInitialSnapshot } from './state.ts'

export interface CreateLifeInput {
  config: CreationConfig
  rules: RuleConfig
  events: EventDescriptor[]
  idGen: () => string
  now?: () => Date
}

function originOf(config: CreationConfig): 'birth' | 'seed' {
  return config.kind
}

function titleOf(config: CreationConfig): string {
  const suffix = config.kind === 'seed' ? `（${config.age} 岁开局）` : ''
  return `${config.name} 的人生${suffix}`
}

export function createLifeDocument(input: CreateLifeInput): SaveDocument {
  const rules = validateRuleConfig(input.rules)
  const config =
    input.config.kind === 'seed' ? validateSeedConfig(input.config, rules) : validateBirthConfig(input.config, rules)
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
        text: rules.startWorld.text,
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
          summary:
            config.kind === 'seed'
              ? `${config.name} 以 ${config.age} 岁的既有经历开始新的人生：${config.background}`
              : `${config.name} 出生了，人生从观察期开始`
        }
      }
    ],
    eventCatalog: events,
    pendingRound: null
  }
  return document
}
