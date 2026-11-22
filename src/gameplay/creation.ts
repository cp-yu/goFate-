// 角色开局：本局种子决定天赋与性格上限 X；玩家选天赋、分配属性与性格后创建人生。
import { randomBytes } from 'node:crypto'
import {
  ALLOCATED_ATTRS, BASE_POINTS, INITIAL_SPIRIT, MAX_PER_ATTR, TALENT_OFFERS, TALENT_PICKS, TRAITS, TRAIT_CAP_MAX, TRAIT_CAP_MIN, TRAIT_INFO, TRAIT_MAX, TRAIT_MIN,
  type CreateInput, type Offer, type Resolved, type TalentView
} from '../shared/types.ts'
import { conflictOf, extraPoints, newState, pullTalents, replaceTalents, type Catalog } from './catalog.ts'
import { RejectError } from './errors.ts'
import { LIFE_VERSION, type LifeRecord } from './model.ts'
import { int, rngFor } from './rng.ts'

export function newSeed(): string {
  return randomBytes(8).toString('hex')
}

export function newLifeId(): string {
  return randomBytes(12).toString('hex')
}

function talentView(catalog: Catalog, id: number): TalentView {
  const talent = catalog.talents.get(id)
  if (!talent) throw new Error(`事件库中没有天赋 ${id}`)
  return { id, name: talent.name, description: talent.description, grade: talent.grade, points: talent.points ?? 0 }
}

function offeredTalents(catalog: Catalog, seed: string): number[] {
  return pullTalents(catalog, rngFor(seed, -1, 'talents'), TALENT_OFFERS)
}

export function traitCapOf(seed: string): number {
  return int(rngFor(seed, -1, 'trait-cap'), TRAIT_CAP_MIN, TRAIT_CAP_MAX)
}

export function offerFor(catalog: Catalog, seed: string): Offer {
  return { seed, traitCap: traitCapOf(seed), talents: offeredTalents(catalog, seed).map((id) => talentView(catalog, id)) }
}

function validatePicks(catalog: Catalog, seed: string, picked: number[]): void {
  if (typeof seed !== 'string' || !/^[a-f0-9]{16}$/.test(seed)) throw new RejectError('开局种子无效，请重新开局')
  if (!Array.isArray(picked) || picked.length !== TALENT_PICKS || new Set(picked).size !== TALENT_PICKS) throw new RejectError(`需要从 ${TALENT_OFFERS} 个天赋中选择 ${TALENT_PICKS} 个`)
  const offered = offeredTalents(catalog, seed)
  if (picked.some((id) => !offered.includes(id))) throw new RejectError('选择了不在这 10 个之内的天赋')
  for (const id of picked) {
    const clash = conflictOf(catalog, id, picked.filter((other) => other !== id))
    if (clash !== null) throw new RejectError(`天赋【${talentView(catalog, id).name}】与【${talentView(catalog, clash).name}】互斥`)
  }
}

/** 选定天赋后的最终天赋（天赋盲盒替换后）和可分配的属性点。 */
export function resolveTalents(catalog: Catalog, seed: string, picked: number[]): Resolved {
  validatePicks(catalog, seed, picked)
  const final = replaceTalents(catalog, picked, rngFor(seed, -1, 'replacement'))
  const extra = extraPoints(catalog, final)
  return { talents: final.map((id) => talentView(catalog, id)), extraPoints: extra, totalPoints: BASE_POINTS + extra }
}

function onlyKeys<K extends string>(source: Record<K, number>, keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, source[key]])) as Record<K, number>
}

export function createLife(catalog: Catalog, input: CreateInput, now: Date = new Date()): LifeRecord {
  const { seed, talents: picked, allocation, traits } = input
  const resolved = resolveTalents(catalog, seed, picked)

  let spent = 0
  for (const key of ALLOCATED_ATTRS) {
    const value = allocation?.[key]
    if (!Number.isInteger(value) || value < 0 || value > MAX_PER_ATTR) throw new RejectError(`属性点必须是 0～${MAX_PER_ATTR} 的整数`)
    spent += value
  }
  if (spent > resolved.totalPoints) throw new RejectError(`属性点分配超出：可用 ${resolved.totalPoints} 点，已分配 ${spent} 点`)
  if (spent < resolved.totalPoints) throw new RejectError(`还有 ${resolved.totalPoints - spent} 点属性点未分配`)

  const cap = traitCapOf(seed)
  let sum = 0
  for (const key of TRAITS) {
    const value = traits?.[key]
    if (!Number.isInteger(value) || value < TRAIT_MIN || value > TRAIT_MAX) throw new RejectError(`性格【${TRAIT_INFO[key].label}】必须是 ${TRAIT_MIN}～${TRAIT_MAX} 的整数`)
    sum += value
  }
  if (sum > cap) throw new RejectError(`性格总和 ${sum} 超过上限 ${cap}`)

  const finalIds = resolved.talents.map((talent) => talent.id)
  return {
    version: LIFE_VERSION,
    id: newLifeId(),
    seed,
    createdAt: now.toISOString(),
    start: { picked, talents: finalIds, allocation: onlyKeys(allocation, ALLOCATED_ATTRS), traits: onlyKeys(traits, TRAITS), traitCap: cap },
    state: newState({ ...onlyKeys(allocation, ALLOCATED_ATTRS), spirit: INITIAL_SPIRIT }, finalIds),
    history: [],
    pushes: [],
    goal: null,
    pool: [],
    ended: false
  }
}
