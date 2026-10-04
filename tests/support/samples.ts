import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BirthConfig, EventDescriptor, EventLabel, EventStaticData, RangeProfile, RuleConfig } from '../../src/shared/types.ts'

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))

function parse<T>(...segments: string[]): T {
  return JSON.parse(readFileSync(join(projectRoot, ...segments), 'utf8')) as T
}

export function loadDataFile(name: string, dataDir = 'data'): unknown {
  return parse(dataDir, name)
}

export const sampleRules: RuleConfig = parse('data', 'sample-rules.json')
export const sampleBirth: BirthConfig = {
  kind: 'birth',
  name: '林晚',
  gender: '女',
  personality: '好奇',
  buffs: ['lucky'],
  desire: 40
}
export const sampleEvents: EventDescriptor[] = parse('data', 'sample-events.json')
export function sampleLabels(): EventLabel[] {
  return parse<{ labels: EventLabel[] }>('data', 'event-profiles.json').labels
}

/** 测试用小型标签层级：life → work → layoff；life → social */
export const testLabels: EventLabel[] = [
  { id: 'life', name: '生活', parentId: null },
  { id: 'work', name: '职业', parentId: 'life' },
  { id: 'layoff', name: '裁员', parentId: 'work' },
  { id: 'social', name: '社交', parentId: 'life' }
]

export function openProfile(): RangeProfile {
  return { stage: null, capability: null, resources: null, relations: null, pressure: null, change: null }
}

export function zeroEffects(): Record<string, number> {
  return Object.fromEntries(sampleRules.dimensions.map((dimension) => [dimension.id, 0]))
}

export function staticData(overrides: Partial<EventStaticData> = {}): EventStaticData {
  return { contextProfile: openProfile(), outcomeProfile: openProfile(), labels: ['social'], effects: zeroEffects(), ...overrides }
}
