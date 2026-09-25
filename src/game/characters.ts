import type { NewNpcInput, Npc, Relationship, Snapshot } from '../shared/types.ts'

export class CastError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CastError'
  }
}

export function ageAllCast(snapshot: Snapshot, years: number): void {
  snapshot.protagonist.age += years
  for (const npc of snapshot.npcs) {
    npc.age += years
  }
}

export function integrateNewNpcs(
  snapshot: Snapshot,
  newNpcs: NewNpcInput[],
  gameTimeYears: number
): { npcs: Npc[]; relationships: Relationship[] } {
  const npcs = snapshot.npcs.map((npc) => ({ ...npc }))
  const relationships = snapshot.relationships.map((relationship) => ({ ...relationship }))
  const knownNames = new Set<string>([snapshot.protagonist.name, ...npcs.map((npc) => npc.name)])
  for (const input of newNpcs) {
    const name = input.name.trim()
    if (name === '') throw new CastError('人物姓名不能为空')
    if (name === snapshot.protagonist.name) {
      throw new CastError(`人物不能与主角重名：${name}`)
    }
    if (knownNames.has(name)) {
      // 同姓名是引用不是另建一人；已认识的人物不重复建立条目。
      if (!relationships.some((relationship) => relationship.npcName === name)) {
        relationships.push({ npcName: name, description: '再次出现', sinceGameTimeYears: gameTimeYears })
      }
      continue
    }
    knownNames.add(name)
    npcs.push({ name, gender: input.gender, age: input.age, personality: input.personality, abilities: { ...input.abilities }, assets: [...input.assets] })
    relationships.push({ npcName: name, description: '初识', sinceGameTimeYears: gameTimeYears })
  }
  return { npcs, relationships }
}
