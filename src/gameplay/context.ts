// 把一局人生整理成交给 Jev / LLM 的描述：人物、性格（附含义）、天赋、进行中的目标和全部经历。
import { ATTRS, ATTR_LABEL, TRAITS, TRAIT_INFO, TRAIT_MAX, TRAIT_MIN, type Entry } from '../shared/types.ts'
import type { Catalog } from './catalog.ts'
import type { LifeRecord, LifeState } from './model.ts'

export function entryLine(entry: Entry): string {
  const base = `${entry.age}岁：${entry.lines.join(' ')}`
  const push = entry.push
  if (!push) return base
  if (push.kind === 'now') return `${base}（玩家推了一把「${push.text}」，${push.success ? '成功' : '失败'}）`
  if (push.status === 'ongoing') return `${base}（玩家推了一把「${push.text}」，开始为这个长期目标努力）`
  if (push.status === 'done') return `${base}（长期目标「${push.text}」见分晓，${push.success ? '成功' : '失败'}）`
  return `${base}（长期目标「${push.text}」被放下了）`
}

export function talentNames(catalog: Catalog, ids: number[]): string[] {
  return ids.map((id) => catalog.talents.get(id)?.name ?? String(id))
}

/** state 取当前轮的状态（年龄已推进），history 来自已提交的经历。 */
export function characterState(catalog: Catalog, life: LifeRecord, state: LifeState) {
  const { current } = state.props
  return {
    人物: {
      年龄: current.age,
      属性: Object.fromEntries(ATTRS.map((key) => [ATTR_LABEL[key], current[key]])),
      性格: TRAITS.map((key) => ({
        名称: TRAIT_INFO[key].label,
        值: life.start.traits[key],
        范围: `${TRAIT_MIN}～${TRAIT_MAX}`,
        值越高: TRAIT_INFO[key].positive,
        值越低: TRAIT_INFO[key].negative
      })),
      天赋: state.talents.map((id) => {
        const talent = catalog.talents.get(id)
        return talent ? `${talent.name}：${talent.description}` : String(id)
      })
    },
    ...(life.goal ? { 进行中的长期目标: `${life.goal.text}（${life.goal.age}岁起）` } : {}),
    全部经历: life.history.map(entryLine)
  }
}
