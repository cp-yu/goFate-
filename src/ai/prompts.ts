import type { DerivedEventDraft, EventDescriptor, LlmEffect, NewNpcInput, RoundInput, Snapshot } from '../shared/types.ts'
import { LlmError } from './ports.ts'

export interface GenerationDraft {
  currentEvent: { text: string; conflictKeys: string[] } | null
  effects: LlmEffect[]
  derivedEvents: DerivedEventDraft[]
  newNpcs: NewNpcInput[]
}

const GENERATION_SYSTEM = [
  '你是人生模拟游戏的结构化内容生成器。',
  '由判断模型（Jev）决定是否需要你生成内容；你只完成被要求的生成任务，不自行扩大范围。',
  '本轮的实际年龄、时间范围、主角状态、人物关系、当前世界、已选事件与已经确定的检定结果都是不可改写的事实：不得改写已发生经历，不得把失败改成原目标成功，不得把未来可能性写成已发生事实。',
  'generateCurrentEvent 为真时必须给出承接被采用侧的新事件 currentEvent（completionSide 标明是成功侧还是失败侧；贴合原始意图与当前条件，不扩展或替换成功判据）；为假时 currentEvent 输出 null。',
  'generateDerivedEvents 为真时给出未来才可能发生的衍生事件候选；为假时 derivedEvents 输出空数组。',
  '不输出轮次叙事：结果叙事由游戏程序按固定句式与事件原文拼接。',
  'effects 的数值类别只允许 resource / relationship / fact，能力数值由系统按贡献判断计算。',
  'relationship 的 target 必须是本轮实际登场、已建档或由 newNpcs 新建的人物姓名；未登场对象一律用 fact。',
  'conflictKeys 必须从提供的受控词表中选择（可为空数组），不得造新词。',
  '只输出 JSON：{"currentEvent": {"text": string, "conflictKeys": string[]} | null, "effects": [{"category": "resource"|"relationship"|"fact", "target"?: string, "description": string}], "derivedEvents": [{"text": string, "conflictKeys": string[], "relatedCharacters": string[], "cause": string, "conditions": string[]}], "newNpcs": [{"name": string, "gender": string, "age": number, "personality": string, "abilities": {"<维度id>": number}, "assets": string[]}]}。'
].join('\n')

export interface GenerationPromptContext {
  input: RoundInput | null
  success: boolean | null
  p: number | null
  r: number | null
  generateCurrentEvent: boolean
  generateDerivedEvents: boolean
  completionSide: 'success' | 'failure' | null
  gameTimeYears: number
  granularityYears: number
  protagonist: Snapshot['protagonist']
  npcs: Snapshot['npcs']
  relationships: Snapshot['relationships']
  recentHistory: string[]
  world: string
  knownConflictKeys: { key: string; meaning: string }[]
  dimensions: { id: string; name: string }[]
}

export function generationPrompt(context: GenerationPromptContext): { system: string; user: unknown } {
  return {
    system: GENERATION_SYSTEM,
    user: {
      generateCurrentEvent: context.generateCurrentEvent,
      generateDerivedEvents: context.generateDerivedEvents,
      completionSide: context.completionSide,
      intent: context.input?.text ?? null,
      constraints: context.input?.constraints ?? [],
      determinedOutcome: context.success,
      fixedCheck: context.p === null ? null : { p: context.p, r: context.r },
      gameTimeYears: context.gameTimeYears,
      granularityYears: context.granularityYears,
      protagonist: context.protagonist,
      npcs: context.npcs,
      relationships: context.relationships,
      recentHistory: context.recentHistory,
      world: context.world,
      knownConflictKeys: context.knownConflictKeys,
      dimensions: context.dimensions
    }
  }
}

export function parseGenerationResult(
  raw: unknown,
  knownKeys: string[],
  requireCurrentEvent: boolean
): GenerationDraft {
  if (!raw || typeof raw !== 'object') throw new LlmError('生成结果不是对象')
  const value = raw as Record<string, unknown>
  let currentEvent: { text: string; conflictKeys: string[] } | null = null
  if (value.currentEvent !== null && value.currentEvent !== undefined) {
    if (typeof value.currentEvent !== 'object') throw new LlmError('生成的新事件不是对象')
    const event = value.currentEvent as Record<string, unknown>
    if (typeof event.text !== 'string' || event.text.trim() === '') {
      throw new LlmError('生成的新事件缺少文本')
    }
    if (!Array.isArray(event.conflictKeys) || event.conflictKeys.some((key) => typeof key !== 'string')) {
      throw new LlmError('生成的新事件冲突标记不合法')
    }
    for (const key of event.conflictKeys as string[]) {
      if (key !== '' && !knownKeys.includes(key)) {
        throw new LlmError(`生成的新事件使用了未知冲突标记：${key}`)
      }
    }
    currentEvent = { text: event.text, conflictKeys: event.conflictKeys as string[] }
  }
  if (requireCurrentEvent && currentEvent === null) {
    throw new LlmError('要求生成当前事件时缺少新事件')
  }
  // LLM 残留的 narrative 等未知字段容忍并忽略：叙事由程序拼接，不消费生成侧文本
  if (!Array.isArray(value.effects)) throw new LlmError('生成结果缺少效果数组')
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
  if (!Array.isArray(value.derivedEvents)) throw new LlmError('生成结果缺少衍生事件数组')
  const derivedEvents = value.derivedEvents.map((item) => {
    if (!item || typeof item !== 'object') throw new LlmError('衍生事件不是对象')
    const derived = item as Record<string, unknown>
    if (typeof derived.text !== 'string' || derived.text.trim() === '') {
      throw new LlmError('衍生事件缺少文本')
    }
    if (!Array.isArray(derived.conflictKeys) || derived.conflictKeys.some((key) => typeof key !== 'string')) {
      throw new LlmError('衍生事件冲突标记不合法')
    }
    if (!Array.isArray(derived.relatedCharacters) || derived.relatedCharacters.some((key) => typeof key !== 'string')) {
      throw new LlmError(`衍生事件「${derived.text}」缺少相关人物`)
    }
    if (typeof derived.cause !== 'string') {
      throw new LlmError(`衍生事件「${derived.text}」缺少产生原因`)
    }
    if (!Array.isArray(derived.conditions) || derived.conditions.some((key) => typeof key !== 'string')) {
      throw new LlmError(`衍生事件「${derived.text}」缺少适用条件`)
    }
    return {
      text: derived.text,
      conflictKeys: derived.conflictKeys as string[],
      relatedCharacters: derived.relatedCharacters as string[],
      cause: derived.cause,
      conditions: derived.conditions as string[]
    }
  })
  if (!Array.isArray(value.newNpcs)) throw new LlmError('生成结果缺少新人物数组')
  const newNpcs = value.newNpcs.map((item) => {
    if (!item || typeof item !== 'object') throw new LlmError('新人物不是对象')
    const npc = item as Record<string, unknown>
    if (typeof npc.name !== 'string' || npc.name.trim() === '') throw new LlmError('新人物缺少姓名')
    if (typeof npc.age !== 'number' || !Number.isInteger(npc.age) || npc.age < 0 || npc.age > 500) {
      throw new LlmError(`新人物 ${String(npc.name)} 的年龄不合法`)
    }
    if (typeof npc.gender !== 'string' || npc.gender.trim() === '') throw new LlmError(`新人物 ${String(npc.name)} 缺少性别`)
    if (typeof npc.personality !== 'string' || npc.personality.trim() === '') throw new LlmError(`新人物 ${String(npc.name)} 缺少性格`)
    if (typeof npc.abilities !== 'object' || npc.abilities === null || Array.isArray(npc.abilities)) {
      throw new LlmError(`新人物 ${String(npc.name)} 缺少能力资料`)
    }
    if (!Array.isArray(npc.assets)) throw new LlmError(`新人物 ${String(npc.name)} 缺少资产资料`)
    return {
      name: npc.name,
      gender: npc.gender,
      age: npc.age,
      personality: npc.personality,
      abilities: npc.abilities as Record<string, number>,
      assets: npc.assets as string[]
    }
  })
  return { currentEvent, effects, derivedEvents, newNpcs }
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
