// 剧情池的生命周期规则：第一次推一把之后才有；每批 6 个覆盖接下来 3 年；抽中移出、过期作废；接下来 2 年的未用事件少于 2 个时续写。
import type { LifeRecord, PoolEvent } from './model.ts'

/** 下一轮开始前最多等待进行中的后台生成这么久。 */
export const POOL_WAIT_MS = 15_000
const REFILL_YEARS = 2
const REFILL_BELOW = 2

/** 适用年龄覆盖 age 的事件及其在剧情池里的序号。 */
export function applicable(pool: PoolEvent[], age: number): { event: PoolEvent; index: number }[] {
  return pool.flatMap((event, index) => (event.from <= age && age <= event.to ? [{ event, index }] : []))
}

/** 提交这一轮之后：这局推过一把，且适用于接下来 2 年的未用事件少于 2 个，就需要续写。 */
export function needsRefill(life: LifeRecord): boolean {
  if (life.ended || life.pushes.length === 0) return false
  const age = life.state.props.current.age
  return life.pool.filter((event) => event.from <= age + REFILL_YEARS && event.to >= age + 1).length < REFILL_BELOW
}

/** 把新生成的一批事件加入剧情池，并丢掉已经过期的。 */
export function withPool(life: LifeRecord, events: PoolEvent[]): LifeRecord {
  const age = life.state.props.current.age
  return { ...life, pool: [...life.pool.filter((event) => event.to > age), ...events] }
}
