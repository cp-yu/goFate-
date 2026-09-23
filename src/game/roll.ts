import type { RandomSource } from './random.ts'

export interface RollResult {
  p: number
  r: number
  success: boolean
}

export function rollCheck(p: number, random: RandomSource): RollResult {
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
    throw Object.assign(new Error(`非法成功概率：${String(p)}，不能作为骰子依据`), { code: 'invalid_p' })
  }
  const r = random.next()
  return { p, r, success: r <= p }
}
