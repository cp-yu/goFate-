// 事件库：remake 的事件、天赋与按年龄的事件池，以及按条件形成候选集、结算事件影响。
import { readFileSync } from 'node:fs'
import { ATTRS, type Attr } from '../shared/types.ts'
import { check, type Flat } from './condition.ts'
import type { AgeProps, LifeState } from './model.ts'
import { pick, pickWeighted, rngFor, type Rng } from './rng.ts'

type EffectKey = 'CHR' | 'INT' | 'STR' | 'MNY' | 'SPR' | 'LIF' | 'AGE'

export interface RemakeEvent {
  text: string
  grade: number
  post?: string
  format?: boolean
  effect?: Partial<Record<EffectKey, number>>
  noRandom?: boolean
  include?: string
  exclude?: string
  branch?: [string, number][]
}

export interface RemakeTalent {
  name: string
  description: string
  condition?: string
  max: number
  grade: number
  exclusive?: boolean
  points?: number
  effect?: Partial<Record<'CHR' | 'INT' | 'STR' | 'MNY' | 'SPR' | 'RND', number>>
  exclude?: number[]
  replacement?: { grade?: number; talent?: [number, number][] }
}

export interface Catalog {
  events: Map<number, RemakeEvent>
  talents: Map<number, RemakeTalent>
  /** 每个年龄的事件池，已按优先级分层（先抽靠前的层） */
  ages: Map<number, [number, number][][]>
}

export interface Candidate {
  id: number
  weight: number
}

export const CANDIDATE_CAP = 50

export function parseCatalog(data: { events: Record<string, RemakeEvent>; talents: Record<string, RemakeTalent>; ages: Record<string, [number, number][][]> }): Catalog {
  const entries = <T>(record: Record<string, T>) => Object.entries(record).map(([id, value]) => [Number(id), value] as const)
  return { events: new Map(entries(data.events)), talents: new Map(entries(data.talents)), ages: new Map(entries(data.ages)) }
}

export function loadCatalog(path = 'data/remake.json'): Catalog {
  return parseCatalog(JSON.parse(readFileSync(path, 'utf8')))
}

const EFFECT_ATTR: Record<'CHR' | 'INT' | 'STR' | 'MNY' | 'SPR', Attr> = { CHR: 'charm', INT: 'intelligence', STR: 'strength', MNY: 'money', SPR: 'spirit' }

function eventOf(catalog: Catalog, id: number): RemakeEvent {
  const event = catalog.events.get(id)
  if (!event) throw new Error(`事件库中没有事件 ${id}`)
  return event
}

// ---------- 状态 ----------

export function newState(allocation: Record<Attr, number>, talents: number[]): LifeState {
  const props: AgeProps = { ...allocation, age: -1 }
  return { props: { current: { ...props }, highest: { ...props }, lowest: { ...props } }, life: 1, talents: [...talents], events: [], talentTriggers: {} }
}

export function cloneState(state: LifeState): LifeState {
  return structuredClone(state)
}

/** 属性（含年龄）变化，同时维护一生中的最高、最低值。 */
export function changeProps(state: LifeState, change: Partial<AgeProps>): void {
  for (const key of [...ATTRS, 'age'] as const) {
    const delta = change[key]
    if (!delta) continue
    const props = state.props
    props.current[key] += delta
    props.highest[key] = Math.max(props.highest[key], props.current[key])
    props.lowest[key] = Math.min(props.lowest[key], props.current[key])
  }
}

export function flatOf(state: LifeState): Flat {
  const { current, highest, lowest } = state.props
  const sum = ATTRS.reduce((total, key) => total + highest[key], 0)
  return {
    AGE: current.age, CHR: current.charm, INT: current.intelligence, STR: current.strength, MNY: current.money, SPR: current.spirit,
    HAGE: highest.age, HCHR: highest.charm, HINT: highest.intelligence, HSTR: highest.strength, HMNY: highest.money, HSPR: highest.spirit,
    LAGE: lowest.age, LCHR: lowest.charm, LINT: lowest.intelligence, LSTR: lowest.strength, LMNY: lowest.money, LSPR: lowest.spirit,
    LIF: state.life, TLT: new Set(state.talents), EVT: new Set(state.events),
    // 跨局的统计（游玩次数、曾经拥有的天赋/事件/成就）在 goFate! 中不存在
    TMS: 0, AEVT: new Set(), ATLT: new Set(), AACH: new Set(),
    SUM: Math.floor(sum * 2 + highest.age / 2)
  }
}

// ---------- 天赋 ----------

export function triggerTalents(catalog: Catalog, state: LifeState, rng: Rng): { state: LifeState; triggered: number[] } {
  const flat = flatOf(state)
  const triggered = state.talents.filter((id) => {
    const talent = catalog.talents.get(id)
    if (!talent) return false
    if ((state.talentTriggers[id] ?? 0) >= talent.max) return false
    return !talent.condition || check(flat, talent.condition)
  })
  if (triggered.length === 0) return { state, triggered }
  const next = cloneState(state)
  for (const id of triggered) {
    next.talentTriggers[id] = (next.talentTriggers[id] ?? 0) + 1
    const effect = catalog.talents.get(id)?.effect
    if (!effect) continue
    const change: Partial<AgeProps> = {}
    for (const [key, attr] of Object.entries(EFFECT_ATTR) as [keyof typeof EFFECT_ATTR, Attr][]) if (effect[key]) change[attr] = effect[key]
    if (effect.RND) {
      const attr = pick(rng, ATTRS)
      if (attr) change[attr] = (change[attr] ?? 0) || effect.RND
    }
    changeProps(next, change)
  }
  return { state: next, triggered }
}

const GRADE_RATE: [number, number][] = [[0, 889], [1, 100], [2, 10], [3, 1]]

/** 随机给出不重复的天赋，按稀有度加权，不含专属天赋。 */
export function pullTalents(catalog: Catalog, rng: Rng, count: number): number[] {
  const pools = new Map<number, number[]>()
  for (const [id, talent] of catalog.talents) if (!talent.exclusive) (pools.get(talent.grade) ?? pools.set(talent.grade, []).get(talent.grade)!).push(id)
  const result: number[] = []
  while (result.length < count) {
    const open = GRADE_RATE.filter(([grade]) => (pools.get(grade)?.length ?? 0) > 0)
    const grade = pickWeighted(rng, open)
    if (grade === undefined) break
    const pool = pools.get(grade) as number[]
    const id = pick(rng, pool) as number
    pool.splice(pool.indexOf(id), 1)
    result.push(id)
  }
  return result
}

/** 与 list 中某个天赋互斥时返回那个天赋。 */
export function conflictOf(catalog: Catalog, id: number, list: Iterable<number>): number | null {
  const mine = catalog.talents.get(id)?.exclude
  for (const other of list) {
    if (mine?.includes(other)) return other
    if (catalog.talents.get(other)?.exclude?.includes(id)) return other
  }
  return null
}

function chainReplace(catalog: Catalog, id: number, owned: Set<number>, rng: Rng): number[] | null {
  const replacement = catalog.talents.get(id)?.replacement
  if (!replacement) return null
  const free = (candidate: number) => !owned.has(candidate) && conflictOf(catalog, candidate, owned) === null
  let picked: number | undefined
  if (replacement.talent) picked = pickWeighted(rng, replacement.talent.filter(([candidate]) => free(candidate)))
  else if (replacement.grade) picked = pick(rng, [...catalog.talents].filter(([candidate, talent]) => talent.grade === replacement.grade && !talent.exclusive && free(candidate)).map(([candidate]) => candidate))
  if (picked === undefined) return null
  return [picked, ...(chainReplace(catalog, picked, new Set(owned).add(picked), rng) ?? [])]
}

/** 天赋盲盒：带“替换”的天赋会变成另一个（可连锁）。返回最终拥有的全部天赋。 */
export function replaceTalents(catalog: Catalog, picked: number[], rng: Rng): number[] {
  const owned = new Set(picked)
  for (const id of picked) for (const added of chainReplace(catalog, id, owned, rng) ?? []) owned.add(added)
  return [...owned]
}

export function extraPoints(catalog: Catalog, talents: Iterable<number>): number {
  let total = 0
  for (const id of talents) total += catalog.talents.get(id)?.points ?? 0
  return total
}

// ---------- 事件 ----------

function available(catalog: Catalog, id: number, flat: Flat): boolean {
  const event = eventOf(catalog, id)
  if (event.noRandom) return false
  if (event.exclude && check(flat, event.exclude)) return false
  return event.include ? check(flat, event.include) : true
}

/** 取“有符合条件事件”的最高优先级层；该层超过 CANDIDATE_CAP 条时用种子等概率抽取。 */
export function candidatesFor(catalog: Catalog, state: LifeState, seed: string): Candidate[] {
  const age = state.props.current.age
  const flat = flatOf(state)
  for (const level of catalog.ages.get(age) ?? []) {
    const qualified = level.filter(([id]) => available(catalog, id, flat))
    if (qualified.length === 0) continue
    let chosen = qualified
    if (qualified.length > CANDIDATE_CAP) {
      const rng = rngFor(seed, age, 'candidates')
      const indexes = qualified.map((_, index) => index)
      for (let i = 0; i < CANDIDATE_CAP; i += 1) {
        const j = i + Math.floor(rng() * (indexes.length - i))
        ;[indexes[i], indexes[j]] = [indexes[j] as number, indexes[i] as number]
      }
      chosen = indexes.slice(0, CANDIDATE_CAP).sort((a, b) => a - b).map((index) => qualified[index] as [number, number])
    }
    return chosen.map(([id, weight]) => ({ id, weight }))
  }
  return []
}

/** 结算事件及其分支链，返回新状态和依次发生的事件 ID。 */
export function applyEvent(catalog: Catalog, state: LifeState, id: number): { state: LifeState; ids: number[] } {
  const next = cloneState(state)
  const ids: number[] = []
  let current: number | undefined = id
  while (current !== undefined && ids.length < 20) {
    const event: RemakeEvent = eventOf(catalog, current)
    ids.push(current)
    next.events.push(current)
    const effect = event.effect
    if (effect) {
      if (effect.LIF) next.life += effect.LIF
      const change: Partial<AgeProps> = {}
      if (effect.AGE) change.age = effect.AGE
      for (const [key, attr] of Object.entries(EFFECT_ATTR) as [keyof typeof EFFECT_ATTR, Attr][]) if (effect[key]) change[attr] = effect[key]
      changeProps(next, change)
    }
    const flat = flatOf(next)
    current = event.branch?.find(([condition]) => check(flat, condition))?.[1]
  }
  return { state: next, ids }
}

export function eventText(catalog: Catalog, id: number): string {
  const event = eventOf(catalog, id)
  const text = event.post ? `${event.text}\n${event.post}` : event.text
  return event.format ? text.replace(/\{CurrentYear\}/g, String(new Date().getFullYear())) : text
}
