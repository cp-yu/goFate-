// 一局人生的记录与状态。
import type { Stored } from '../foundation/save.ts'
import type { Allocation, Entry, Props, PushRecord, Traits } from '../shared/types.ts'

export type AgeProps = Props & { age: number }

export interface LifeState {
  props: { current: AgeProps; highest: AgeProps; lowest: AgeProps }
  /** 生命值，小于 1 即死亡 */
  life: number
  talents: number[]
  /** 已发生的事件（含分支事件） */
  events: number[]
  talentTriggers: Record<string, number>
}

/** 剧情池里的一个待发生事件：适用年龄 from～to。 */
export interface PoolEvent {
  text: string
  positive: boolean
  from: number
  to: number
}

export interface LifeRecord extends Stored {
  version: 2
  id: string
  seed: string
  createdAt: string
  start: { picked: number[]; talents: number[]; allocation: Allocation; traits: Traits; traitCap: number }
  state: LifeState
  history: Entry[]
  pushes: PushRecord[]
  /** 进行中的多年目标：原文与开始年龄 */
  goal: { text: string; age: number } | null
  /** 剧情池：第一次推一把之后才有；抽中的移出，过期的作废 */
  pool: PoolEvent[]
  ended: boolean
  endReason?: 'death' | 'cap'
  summary?: { title: string; text: string }
}

export const LIFE_VERSION = 2
