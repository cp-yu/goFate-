import type { RuleConfig } from '../shared/types.ts'

export function resolveTimespanYears(rules: RuleConfig, timespanId: string): number {
  const option = rules.timespans.find((item) => item.id === timespanId)
  if (!option) {
    throw Object.assign(new Error(`未知时间跨度：${timespanId}`), { code: 'invalid_field' })
  }
  return option.years
}

export function observationOver(age: number): boolean {
  return age >= 9
}
