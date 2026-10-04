import { ValidationError, validateLabelLibrary, validateLeafLabels, validateStaticData } from '../shared/schema.ts'
import type { DerivedEventDraft, EventDescriptor, EventLabel, LlmEffect, NewNpcInput, RoundInput, Snapshot } from '../shared/types.ts'
import { LlmError } from './ports.ts'
import type { JudgmentResult } from './questions.ts'

export interface GenerationDraft {
  currentEvent: { text: string; conflictKeys: string[] } | null
  effects: LlmEffect[]
  derivedEvents: DerivedEventDraft[]
  /** 衍生事件确需的新标签：只追加且须指定持久父位置 */
  newLabels: EventLabel[]
  newNpcs: NewNpcInput[]
}

const GENERATION_SYSTEM = [
  '你是人生模拟游戏的结构化内容生成器。',
  '由判断模型（Jev）决定是否需要你生成内容；你只完成被要求的生成任务，不自行扩大范围。',
  '本轮的实际年龄、时间范围、主角状态、人物关系、当前世界、已选事件与已经确定的检定结果都是不可改写的事实：不得改写已发生经历，不得把失败改成原目标成功，不得把未来可能性写成已发生事实。',
  'generateCurrentEvent 为真时必须给出承接被采用侧的新事件 currentEvent（completionSide 标明是成功侧还是失败侧；贴合原始意图与当前条件，不扩展或替换成功判据）；为假时 currentEvent 输出 null。',
  'generateDerivedEvents 为真时给出未来才可能发生的衍生事件候选；为假时 derivedEvents 输出空数组。',
  '不输出轮次叙事：结果叙事由游戏程序按固定句式与事件原文拼接。',
  'effects 的数值类别只允许 resource / relationship / fact；即时事件不改变能力数值。',
  '每个衍生事件必须给出完整静态数据：contextProfile（适用处境）与 outcomeProfile（行动与结果）各含六轴 stage/capability/resources/relations/pressure/change，每轴为 0–10 的整数闭区间 [min,max] 或 null（不限）；labels 为 eventLabels 中最具体的标签 id（不同时列出祖先）；effects 必须以 effectsTemplate 为模板逐一给出全部能力 id 的最终整数增减，没有变化的维度写 0，不得省略任何维度。',
  '优先复用 eventLabels；只有既有标签确实无法表达衍生事件语义时，才在 newLabels 中新增标签，并以 parentId 指定其在既有层级中的父标签（或 null 作为新根）。不得给 usedLabelIds 中已被事件使用的叶子新增子标签，不得修改已有标签或已有事件。',
  'relationship 的 target 必须是本轮实际登场、已建档或由 newNpcs 新建的人物姓名；未登场对象一律用 fact。',
  'conflictKeys 必须从提供的受控词表中选择（可为空数组），不得造新词。',
  '只输出 JSON：{"currentEvent": {"text": string, "conflictKeys": string[]} | null, "effects": [{"category": "resource"|"relationship"|"fact", "target"?: string, "description": string}], "derivedEvents": [{"text": string, "conflictKeys": string[], "relatedCharacters": string[], "cause": string, "conditions": string[], "contextProfile": {六轴}, "outcomeProfile": {六轴}, "labels": string[], "effects": {"<维度id>": integer}}], "newLabels": [{"id": string, "name": string, "parentId": string | null}], "newNpcs": [{"name": string, "gender": string, "age": number, "personality": string, "abilities": {"<维度id>": number}, "assets": string[]}]}。'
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
  /** 全部已保存历史与历次玩家输入：不按最近条数截断 */
  history: Snapshot['history']
  declarations: { text: string; madeAtGameTimeYears: number }[]
  world: string
  knownConflictKeys: { key: string; meaning: string }[]
  eventLabels: EventLabel[]
  dimensions: { id: string; name: string }[]
  judgment: JudgmentResult
  selectedEvents: EventDescriptor[]
  usedLabelIds: string[]
}

export function generationPrompt(context: GenerationPromptContext): { system: string; user: unknown } {
  return {
    system: GENERATION_SYSTEM,
    user: {
      generateCurrentEvent: context.generateCurrentEvent,
      generateDerivedEvents: context.generateDerivedEvents,
      completionSide: context.completionSide,
      intent: context.input?.text ?? null,
      determinedOutcome: context.success,
      fixedCheck: context.p === null ? null : { p: context.p, r: context.r },
      judgment: context.judgment,
      selectedEvents: context.selectedEvents,
      usedLabelIds: context.usedLabelIds,
      gameTimeYears: context.gameTimeYears,
      granularityYears: context.granularityYears,
      protagonist: context.protagonist,
      npcs: context.npcs,
      relationships: context.relationships,
      history: context.history,
      declarations: context.declarations,
      world: context.world,
      knownConflictKeys: context.knownConflictKeys,
      eventLabels: context.eventLabels,
      dimensions: context.dimensions,
      effectsTemplate: Object.fromEntries(context.dimensions.map((dimension) => [dimension.id, 0]))
    }
  }
}

export interface GenerationKnowledge {
  conflictKeys: string[]
  labels: EventLabel[]
  dimensionIds: string[]
  usedLabelIds: string[]
}

export interface GenerationScope {
  generateCurrentEvent: boolean
  generateDerivedEvents: boolean
  requireCurrentEvent: boolean
}

export function parseGenerationResult(
  raw: unknown,
  known: GenerationKnowledge,
  scope: GenerationScope
): GenerationDraft {
  const knownKeys = known.conflictKeys
  if (!raw || typeof raw !== 'object') throw new LlmError('生成结果不是对象')
  const value = raw as Record<string, unknown>
  let currentEvent: { text: string; conflictKeys: string[] } | null = null
  if (value.currentEvent !== null && value.currentEvent !== undefined) {
    if (!scope.generateCurrentEvent) throw new LlmError('未要求生成当前事件，响应不得包含当前事件')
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
  if (scope.requireCurrentEvent && currentEvent === null) {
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
  const newLabels = value.newLabels === undefined ? [] : value.newLabels
  if (!Array.isArray(newLabels)) throw new LlmError('生成的新标签必须是数组')
  if (!scope.generateDerivedEvents && (value.derivedEvents.length > 0 || newLabels.length > 0)) {
    throw new LlmError('未要求衍生生成，响应不得包含衍生事件或新标签')
  }
  let staticContext: Parameters<typeof validateStaticData>[1]
  try {
    const library = validateLabelLibrary([...known.labels, ...newLabels])
    validateLeafLabels(known.usedLabelIds, library, '既有事件叶子标签')
    staticContext = { labels: library, dimensionIds: known.dimensionIds }
  } catch (error) {
    throw new LlmError(`生成的新标签不合法：${error instanceof Error ? error.message : String(error)}`)
  }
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
    let staticData: ReturnType<typeof validateStaticData>
    try {
      staticData = validateStaticData(derived, staticContext, `衍生事件「${derived.text}」`)
    } catch (error) {
      throw new LlmError(error instanceof ValidationError ? error.message : String(error))
    }
    return {
      text: derived.text,
      conflictKeys: derived.conflictKeys as string[],
      relatedCharacters: derived.relatedCharacters as string[],
      cause: derived.cause,
      conditions: derived.conditions as string[],
      ...staticData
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
  return { currentEvent, effects, derivedEvents, newLabels: newLabels as EventLabel[], newNpcs }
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


export function worldGenerationPrompt(context: {
  previousWorld: string
  sourceSummary: string
}): { system: string; user: unknown } {
  return {
    system: [
      '你是人生模拟游戏的世界生成器。',
      '基于已提交的人生结果，生成一个完整的新世界文本版本：社会、地区、组织与环境的整体描述。',
      '世界文本只是准备内容，不直接改变主角的资产、关系或经历。',
      '同时给出供判断模型比较与画像使用的简短摘要 summary，概括社会环境与主要变化，不替代完整文本。',
      '只输出 JSON：{"text": string, "summary": string}。'
    ].join('\n'),
    user: { worldGeneration: true, previousWorld: context.previousWorld, sourceSummary: context.sourceSummary }
  }
}
