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

export interface LifeRecord extends Stored {
  version: 1
  id: string
  seed: string
  createdAt: string
  start: { picked: number[]; talents: number[]; allocation: Allocation; traits: Traits; traitCap: number }
  state: LifeState
  history: Entry[]
  pushes: PushRecord[]
  /** 命运方向：最近一次推一把的原文及其年龄，从下一年起 5 年内有效 */
  fate: { text: string; age: number } | null
  ended: boolean
  endReason?: 'death' | 'cap'
  summary?: { title: string; text: string }
}

export const LIFE_VERSION = 1
