import type { EventDescriptor, LlmEffect, NewNpcInput, RoundInput, Snapshot } from '../shared/types.ts'
import { LlmError } from './ports.ts'

export interface ImmediateEventDraft {
  text: string
  conflictKeys: string[]
}

export interface NarrationDraft {
  narrative: string
  effects: LlmEffect[]
  derivedEvents: { text: string; conflictKeys: string[] }[]
  newNpcs: NewNpcInput[]
}

export interface RoundNarrationContext {
  input: RoundInput | null
  success: boolean | null
  events: { eventId: string; text: string }[]
  world: string
  recentHistory: string[]
  knownConflictKeys: { key: string; meaning: string }[]
  dimensions: { id: string; name: string }[]
}

const IMMEDIATE_SYSTEM = [
  '你是人生模拟游戏的即时事件补全器。',
  '根据玩家的原始意图、限制与已经确定的结果，补全一个当下发生的事件情境。',
  '硬性规则：不能把失败改写成原目标成功，不能扩展或替换原始目标，只能描述意图落地时的具体情境。',
  '只输出 JSON：{"text": string, "conflictKeys": string[]}。',
  'conflictKeys 必须从提供的受控词表中选择（可为空数组），不得造新词。'
].join('\n')

const NARRATION_SYSTEM = [
  '你是人生模拟游戏的叙事演绎器。',
  '根据本轮已确定的事件、结果与限制，写出连贯的叙事，并提供结构化的状态效果候选。',
  '硬性规则：叙事不得改变已经确定的检定结果；失败意图仍可带来新的人物、事实或后续可能。',
  '数值变化只允许使用类别 resource / relationship / fact；能力数值由系统按贡献判断计算，你不得输出能力数值变化。',
  'relationship 的 target 必须是本轮实际登场、已建档或由 newNpcs 新建的人物姓名；事件场景中的动物、地点或未登场对象一律改用 fact 类别。',
  'derivedEvents 是未来可能发生的事件候选（不是本轮已发生的事实），必须带 conflictKeys（可从受控词表选，也可新建，但含义要清楚）。',
  '只输出 JSON：{"narrative": string, "effects": [{"category": "resource"|"relationship"|"fact", "target"?: string, "description": string}], "derivedEvents": [{"text": string, "conflictKeys": string[]}], "newNpcs": [{"name": string, "age": number}]}。'
].join('\n')

export function immediateEventPrompt(context: RoundNarrationContext): { system: string; user: unknown } {
  return {
    system: IMMEDIATE_SYSTEM,
    user: {
      intent: context.input?.text ?? null,
      constraints: context.input?.constraints ?? [],
      determinedOutcome: context.success,
      world: context.world,
      knownConflictKeys: context.knownConflictKeys
    }
  }
}

export function narrationPrompt(context: RoundNarrationContext): { system: string; user: unknown } {
  return {
    system: NARRATION_SYSTEM,
    user: {
      intent: context.input?.text ?? null,
      constraints: context.input?.constraints ?? [],
      determinedOutcome: context.success,
      events: context.events,
      world: context.world,
      recentHistory: context.recentHistory,
      dimensions: context.dimensions
    }
  }
}

export function parseImmediateEvent(raw: unknown, knownKeys: string[]): ImmediateEventDraft {
  if (!raw || typeof raw !== 'object') throw new LlmError('即时补全结果不是对象')
  const value = raw as Record<string, unknown>
  if (typeof value.text !== 'string' || value.text.trim() === '') {
    throw new LlmError('即时补全缺少事件文本')
  }
  if (!Array.isArray(value.conflictKeys) || value.conflictKeys.some((key) => typeof key !== 'string')) {
    throw new LlmError('即时补全的冲突标记不合法')
  }
  for (const key of value.conflictKeys as string[]) {
    if (key !== '' && !knownKeys.includes(key)) {
      throw new LlmError(`即时补全使用了未知冲突标记：${key}`)
    }
  }
  return { text: value.text, conflictKeys: value.conflictKeys as string[] }
}

export function parseNarration(raw: unknown): NarrationDraft {
  if (!raw || typeof raw !== 'object') throw new LlmError('演绎结果不是对象')
  const value = raw as Record<string, unknown>
  if (typeof value.narrative !== 'string') {
    throw new LlmError('演绎缺少叙事文本')
  }
  if (!Array.isArray(value.effects)) throw new LlmError('演绎缺少效果数组')
  const effects: LlmEffect[] = value.effects.map((item) => {
    if (!item || typeof item !== 'object') throw new LlmError('效果条目不是对象')
    const effect = item as Record<string, unknown>
    if (effect.category !== 'resource' && effect.category !== 'relationship' && effect.category !== 'fact') {
      throw new LlmError(`效果类别不合法：${String(effect.category)}（能力数值不由生成提供）`)
    }
    if (typeof effect.description !== 'string') throw new LlmError('效果缺少描述')
    return {
      category: effect.category,
      target: typeof effect.target === 'string' ? effect.target : undefined,
      description: effect.description
    }
  })
  if (!Array.isArray(value.derivedEvents)) throw new LlmError('演绎缺少衍生事件数组')
  const derivedEvents = value.derivedEvents.map((item) => {
    if (!item || typeof item !== 'object') throw new LlmError('衍生事件不是对象')
    const derived = item as Record<string, unknown>
    if (typeof derived.text !== 'string' || derived.text.trim() === '') {
      throw new LlmError('衍生事件缺少文本')
    }
    if (!Array.isArray(derived.conflictKeys) || derived.conflictKeys.some((key) => typeof key !== 'string')) {
      throw new LlmError('衍生事件冲突标记不合法')
    }
    return { text: derived.text, conflictKeys: derived.conflictKeys as string[] }
  })
  if (!Array.isArray(value.newNpcs)) throw new LlmError('演绎缺少新人物数组')
  const newNpcs = value.newNpcs.map((item) => {
    if (!item || typeof item !== 'object') throw new LlmError('新人物不是对象')
    const npc = item as Record<string, unknown>
    if (typeof npc.name !== 'string' || npc.name.trim() === '') throw new LlmError('新人物缺少姓名')
    if (typeof npc.age !== 'number' || !Number.isInteger(npc.age) || npc.age < 0 || npc.age > 500) {
      throw new LlmError(`新人物 ${String(npc.name)} 的年龄不合法`)
    }
    return { name: npc.name, age: npc.age }
  })
  return { narrative: value.narrative, effects, derivedEvents, newNpcs }
}

export function knownConflictKeys(catalog: EventDescriptor[]): { key: string; meaning: string }[] {
  const keys = new Map<string, string>()
  for (const event of catalog) {
    for (const key of event.conflictKeys) {
      if (key !== '' && !keys.has(key)) keys.set(key, event.text)
    }
  }
  return [...keys.entries()].map(([key, meaning]) => ({ key, meaning }))
}

export function historyTexts(snapshot: Snapshot, count: number): string[] {
  return snapshot.history.slice(-count).map((entry) => entry.text)
}

export function worldGenerationPrompt(context: {
  previousWorld: string
  sourceSummary: string
}): { system: string; user: unknown } {
  return {
    system: [
      '你是人生模拟游戏的世界生成器。',
      '基于已提交的人生结果，生成一个完整的新世界文本版本：社会、地区、组织与环境的整体描述。',
      '世界文本只是准备内容，不直接改变主角的资产、关系或经历。',
      '只输出 JSON：{"text": string}。'
    ].join('\n'),
    user: { worldGeneration: true, previousWorld: context.previousWorld, sourceSummary: context.sourceSummary }
  }
}
