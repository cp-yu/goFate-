// 可重放的随机数：同一局种子、年龄和用途得到同一串随机数。
import { createHash } from 'node:crypto'

export type Rng = () => number

export function rngFor(seed: string, age: number, purpose: string): Rng {
  let a = createHash('sha256').update(`${seed}|${age}|${purpose}`).digest().readUInt32LE(0)
  // mulberry32
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** [min, max] 内的随机整数。 */
export function int(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1))
}

export function pick<T>(rng: Rng, items: readonly T[]): T | undefined {
  return items.length === 0 ? undefined : items[int(rng, 0, items.length - 1)]
}

export function pickWeighted<T>(rng: Rng, items: readonly (readonly [T, number])[]): T | undefined {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0)
  if (items.length === 0) return undefined
  let mark = rng() * total
  for (const [item, weight] of items) {
    if (mark < weight) return item
    mark -= weight
  }
  return items[items.length - 1]?.[0]
}
