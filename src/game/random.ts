export interface RandomSource {
  next(): number
}

export function sequenceRandom(values: number[]): RandomSource {
  let index = 0
  return {
    next(): number {
      if (index >= values.length) {
        throw new Error('随机序列已耗尽')
      }
      const value = values[index]!
      index += 1
      return value
    }
  }
}

export function cryptoRandomSource(): RandomSource {
  return {
    next: () => {
      const buffer = new Uint32Array(1)
      globalThis.crypto.getRandomValues(buffer)
      return buffer[0]! / 2 ** 32
    }
  }
}

export function randomInt(random: RandomSource, min: number, maxInclusive: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(maxInclusive) || maxInclusive < min) {
    throw new Error(`非法整数范围：${min}..${maxInclusive}`)
  }
  const span = maxInclusive - min + 1
  return min + Math.min(span - 1, Math.floor(random.next() * span))
}

export function sampleIndex(random: RandomSource, weights: number[]): number {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total <= 0) {
    if (weights.length === 0) {
      throw new Error('空候选集不能抽样')
    }
    return randomInt(random, 0, weights.length - 1)
  }
  const threshold = random.next() * total
  let cumulative = 0
  for (let index = 0; index < weights.length; index += 1) {
    cumulative += weights[index]!
    if (threshold < cumulative) {
      return index
    }
  }
  return weights.length - 1
}
