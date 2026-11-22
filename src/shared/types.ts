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

/** 推一把成功把握的 7 个等级：label 与 phrase（{他} 换成“他”或“她”）用于界面显示，value 是该等级的成功率代表值（百分点）。 */
export const PUSH_LEVELS = [
  { label: '完全超出条件', phrase: '像{他}这样的人从来没有谁做到过', value: 1 },
  { label: '极难', phrase: '像{他}这样的人里万里挑一才有人做到', value: 5 },
  { label: '很难', phrase: '像{他}这样的人大多会失败，只有少数能做到', value: 20 },
  { label: '成败难料', phrase: '像{他}这样的人做这件事，成功和失败的都很常见', value: 50 },
  { label: '比较容易', phrase: '像{他}这样的人多数能做到', value: 80 },
  { label: '很容易', phrase: '像{他}这样的人几乎都能做到，只有意外才会失败', value: 95 },
  { label: '顺理成章', phrase: '没有失败的可能', value: 99 }
] as const
/** 多年目标最长持续的年数：开始后第 10 年仍未见分晓就强制见分晓。 */
export const GOAL_MAX_YEARS = 10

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

/** 一次推一把：当年见分晓（now）或持续多年的目标（goal）。目标进行中没有成功率，见分晓后补上。 */
export interface PushRecord {
  age: number
  text: string
  kind: 'now' | 'goal'
  status: 'done' | 'ongoing' | 'abandoned'
  /** 目标见分晓、过期或被新目标替换的年龄 */
  endAge?: number
  /** 成功率（0.02～0.98）、展示等级（PUSH_LEVELS 序号）、骰子与成败：done 时有 */
  p?: number
  level?: number
  roll?: number
  success?: boolean
}

export interface Entry {
  age: number
  lines: string[]
  /** catalog：事件库；pool：剧情池；llm：LLM 当场写；plain：平淡；ending：寿终正寝 */
  source: 'catalog' | 'pool' | 'llm' | 'plain' | 'ending'
  talents: string[]
  /** 这一年的事件是填充事件 */
  filler?: boolean
  /** 这一年发生的推一把（目标见分晓、过期那年是目标当时的状态） */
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
  /** 进行中的多年目标 */
  goal: { text: string; age: number } | null
  /** 展示成功率说明里的人称：“他”或“她” */
  pronoun: '他' | '她'
  ended: boolean
  endReason?: 'death' | 'cap'
  summary?: SummaryView
}

export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'reset' }
  | { type: 'done'; life: LifeView; entry?: Entry }
  | { type: 'error'; message: string }
