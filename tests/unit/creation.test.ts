import { describe, expect, it } from 'vitest'
import { loadCatalog } from '../../src/server/catalog-file.ts'
import { createLife, offerFor, resolveTalents, traitCapOf } from '../../src/gameplay/creation.ts'
import { RejectError } from '../../src/gameplay/errors.ts'
import { ALLOCATED_ATTRS, type Allocation, type CreateInput, type Traits } from '../../src/shared/types.ts'

const catalog = loadCatalog('data/remake.json')
const seedOf = (n: number) => n.toString(16).padStart(16, '0')
const seedWhere = (accept: (seed: string) => boolean) => {
  for (let n = 1; n < 5000; n += 1) if (accept(seedOf(n))) return seedOf(n)
  throw new Error('找不到满足条件的种子')
}

/** 选出前 3 个天赋；返回种子、选择与可分配的总点数。 */
function setup(seed: string) {
  const picks = offerFor(catalog, seed).talents.slice(0, 3).map((t) => t.id)
  return { seed, picks, total: resolveTalents(catalog, seed, picks).totalPoints }
}
const split = (total: number): Allocation => {
  const result = { charm: 0, intelligence: 0, strength: 0, money: 0 }
  let left = total
  for (const key of ALLOCATED_ATTRS) {
    result[key] = Math.min(10, left)
    left -= result[key]
  }
  return result
}
const traits = (values: number[]): Traits => ({ ambition: values[0] ?? 0, adventure: values[1] ?? 0, loyalty: values[2] ?? 0, discipline: values[3] ?? 0, rebellion: values[4] ?? 0 })
const input = (s: ReturnType<typeof setup>, t: Traits, allocation = split(s.total)): CreateInput => ({ seed: s.seed, talents: s.picks, allocation, traits: t })

describe('角色开局', () => {
  it('种子决定 10 个不重复的天赋和 -3～8 的整数 X，同一种子重放不变', () => {
    const offer = offerFor(catalog, seedOf(7))
    expect(offer.talents).toHaveLength(10)
    expect(new Set(offer.talents.map((t) => t.id)).size).toBe(10)
    expect(offerFor(catalog, seedOf(7))).toEqual(offer)
    const caps = new Set(Array.from({ length: 3000 }, (_, i) => traitCapOf(seedOf(i + 1))))
    expect([...caps].sort((a, b) => a - b)).toEqual([-3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('X=2 时：3、2、-2、1、-2 合计 2，开局成功', () => {
    const s = setup(seedWhere((seed) => traitCapOf(seed) === 2))
    const life = createLife(catalog, input(s, traits([3, 2, -2, 1, -2])))
    expect(life.start.traits).toEqual(traits([3, 2, -2, 1, -2]))
    expect(life).toMatchObject({ version: 2, goal: null, pool: [] })
    expect('fate' in life).toBe(false)
    expect(life.state.props.current.spirit).toBe(5)
    expect(life.state.props.current.age).toBe(-1)
  })

  it('X=2 时：5、3、0、0、0 合计 8 大于 X，开局被拒绝', () => {
    const s = setup(seedWhere((seed) => traitCapOf(seed) === 2))
    expect(() => createLife(catalog, input(s, traits([5, 3, 0, 0, 0])))).toThrow(RejectError)
  })

  it('X=2 时：全部 -5 合计 -25 不超过 X，开局成功；单项超出 -5～5 被拒绝', () => {
    const s = setup(seedWhere((seed) => traitCapOf(seed) === 2))
    expect(createLife(catalog, input(s, traits([-5, -5, -5, -5, -5]))).start.traits.ambition).toBe(-5)
    expect(() => createLife(catalog, input(s, traits([6, -5, -5, -5, -5])))).toThrow(RejectError)
    expect(() => createLife(catalog, input(s, traits([1.5, 0, 0, 0, 0])))).toThrow(RejectError)
  })

  it('天赋必须恰好选 3 个且来自这 10 个', () => {
    const s = setup(seedOf(11))
    expect(() => createLife(catalog, { ...input(s, traits([0])), talents: s.picks.slice(0, 2) })).toThrow(/选择 3 个/)
    const outside = [...catalog.talents.keys()].find((id) => !offerFor(catalog, s.seed).talents.some((t) => t.id === id)) as number
    expect(() => createLife(catalog, { ...input(s, traits([0])), talents: [s.picks[0] as number, s.picks[1] as number, outside] })).toThrow(/不在这 10 个之内/)
  })

  it('属性点必须全部分完，也不能超出；单项不能超过 10', () => {
    const s = setup(seedWhere((seed) => {
      const t = setup(seed)
      return t.total === 20
    }))
    expect(() => createLife(catalog, input(s, traits([0]), { charm: 10, intelligence: 8, strength: 0, money: 0 }))).toThrow(/还有 2 点属性点未分配/)
    expect(() => createLife(catalog, input(s, traits([0]), { charm: 10, intelligence: 10, strength: 1, money: 0 }))).toThrow(/超出/)
    expect(() => createLife(catalog, input(s, traits([0]), { charm: 11, intelligence: 9, strength: 0, money: 0 }))).toThrow(/0～10/)
    expect(createLife(catalog, input(s, traits([0]), { charm: 10, intelligence: 10, strength: 0, money: 0 })).state.props.current.intelligence).toBe(10)
  })

  it('客户端多带的字段不会进入人生记录', () => {
    const s = setup(seedWhere((seed) => traitCapOf(seed) === 2))
    const extraTraits = { ...traits([0]), hacked: 99 } as Traits
    const extraAllocation = { ...split(s.total), hacked: 99 } as Allocation
    const life = createLife(catalog, input(s, extraTraits, extraAllocation))
    expect(JSON.stringify(life)).not.toContain('hacked')
  })
})
