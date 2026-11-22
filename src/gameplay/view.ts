// 把存档记录整理成浏览器看到的视图：不含种子，天赋显示名称。
import type { LifeView } from '../shared/types.ts'
import type { Catalog } from './catalog.ts'
import { talentNames } from './context.ts'
import type { LifeRecord } from './model.ts'
import { summaryOf } from './summary.ts'

export function lifeView(catalog: Catalog, life: LifeRecord): LifeView {
  const { current } = life.state.props
  const { age: _age, ...props } = current
  return {
    id: life.id,
    nextAge: current.age + 1,
    props,
    traits: life.start.traits,
    talents: talentNames(catalog, life.state.talents),
    history: life.history,
    pushes: life.pushes,
    goal: life.goal,
    pronoun: life.history[0]?.lines.some((line) => line.includes('女孩')) ? '她' : '他',
    ended: life.ended,
    endReason: life.endReason,
    summary: life.ended ? summaryOf(life) : undefined
  }
}
