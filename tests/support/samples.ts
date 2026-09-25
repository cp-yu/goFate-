import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BirthConfig, EventDescriptor, RuleConfig } from '../../src/shared/types.ts'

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
