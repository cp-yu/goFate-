// 浏览器与服务端共用的常量与视图类型（不含任何服务端密钥或内部随机数据）。

export const ATTRS = ['charm', 'intelligence', 'strength', 'money', 'spirit'] as const
export type Attr = (typeof ATTRS)[number]
export const ATTR_LABEL: Record<Attr, string> = { charm: '颜值', intelligence: '智力', strength: '体质', money: '家境', spirit: '快乐' }
/** 开局可分配的属性（快乐固定从 5 开始，不参与分配）。 */
export const ALLOCATED_ATTRS = ['charm', 'intelligence', 'strength', 'money'] as const

export const TRAITS = ['ambition', 'adventure', 'loyalty', 'discipline', 'rebellion'] as const
export type Trait = (typeof TRAITS)[number]
export const TRAIT_INFO: Record<Trait, { label: string; positive: string; negative: string }> = {
  ambition: { label: '野心', positive: '追求成功和地位', negative: '颓废、安于现状' },
  adventure: { label: '冒险', positive: '敢冒风险、爱尝鲜', negative: '胆小怕事' },
  loyalty: { label: '情义', positive: '重感情', negative: '冷漠自私' },
  discipline: { label: '自律', positive: '能坚持、有计划', negative: '放纵' },
  rebellion: { label: '叛逆', positive: '挑战规则', negative: '顺从、随大流' }
}
export type Traits = Record<Trait, number>

export const BASE_POINTS = 20
export const MAX_PER_ATTR = 10
export const INITIAL_SPIRIT = 5
export const TALENT_PICKS = 3
export const TALENT_OFFERS = 10
export const TRAIT_MIN = -5
export const TRAIT_MAX = 5
export const TRAIT_CAP_MIN = -3
export const TRAIT_CAP_MAX = 8
export const PUSH_MIN_AGE = 9
export const AGE_CAP = 100

export const DIFFICULTIES = ['impossible', 'hard', 'even', 'easy', 'sure'] as const
export type Difficulty = (typeof DIFFICULTIES)[number]
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { impossible: '几乎不可能', hard: '很难', even: '一半一半', easy: '较易', sure: '几乎必成' }

export type Allocation = Record<(typeof ALLOCATED_ATTRS)[number], number>

export interface TalentView {
  id: number
  name: string
  description: string
  grade: number
  points: number
}

export interface Offer {
  seed: string
  traitCap: number
  talents: TalentView[]
}

export interface Resolved {
  talents: TalentView[]
  extraPoints: number
  totalPoints: number
}

export interface CreateInput {
  seed: string
  talents: number[]
  allocation: Allocation
  traits: Traits
}

export interface PushRecord {
  age: number
  text: string
  difficulty: Difficulty
  base: number
  attr: { key: Attr | null; value: number; delta: number }
  trait: { key: Trait; value: number; direction: 1 | -1; delta: number }
  p: number
  roll: number
  success: boolean
  source: 'catalog' | 'llm'
  eventId?: number
}

export interface Entry {
  age: number
  lines: string[]
  source: 'catalog' | 'llm' | 'plain' | 'ending'
  talents: string[]
  push?: PushRecord
}

export interface SummaryView {
  score: number
  grade: number
  title?: string
  text?: string
}

export type Props = Record<Attr, number>

export interface LifeView {
  id: string
  /** 下一轮要过的年龄 */
  nextAge: number
  props: Props
  traits: Traits
  talents: string[]
  history: Entry[]
  pushes: PushRecord[]
  fate: { text: string; age: number } | null
  ended: boolean
  endReason?: 'death' | 'cap'
  summary?: SummaryView
}

export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'reset' }
  | { type: 'done'; life: LifeView; entry?: Entry }
  | { type: 'error'; message: string }
