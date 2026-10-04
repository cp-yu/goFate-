import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ValidationError, saveDimensionIds, validateLabelLibrary, validateStaticData } from '../shared/schema.ts'
import type { EventDescriptor, EventLabel, EventStaticData, SaveDocument } from '../shared/types.ts'

export interface ExportedEvent extends EventStaticData {
  text: string
  conflictKeys: string[]
  conditions?: string
}

export interface EventFile {
  formatVersion: 1
  exportedAt: string
  labels: EventLabel[]
  events: ExportedEvent[]
}

export interface ParsedEventFile {
  labels: EventLabel[]
  events: ExportedEvent[]
}

export function serializeEventFile(document: SaveDocument): EventFile {
  return {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    labels: document.eventLabels.map((label) => ({ ...label })),
    events: document.eventCatalog.map((event) => ({
      text: event.text,
      conflictKeys: [...event.conflictKeys],
      ...(event.conditions ? { conditions: event.conditions } : {}),
      contextProfile: event.contextProfile,
      outcomeProfile: event.outcomeProfile,
      labels: [...event.labels],
      effects: { ...event.effects }
    }))
  }
}

export function parseEventFile(value: unknown): ParsedEventFile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('invalid_format', '事件文件必须是 JSON 对象')
  }
  const file = value as Record<string, unknown>
  if (file.formatVersion !== 1) {
    throw new ValidationError('unsupported_format', `不支持的事件文件格式版本 ${String(file.formatVersion)}`)
  }
  if (!Array.isArray(file.events)) {
    throw new ValidationError('invalid_field', '事件文件缺少事件数组')
  }
  const labels = [...validateLabelLibrary(file.labels).values()]
  const events: ExportedEvent[] = file.events.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new ValidationError('invalid_field', '事件条目必须是对象')
    }
    const event = item as Record<string, unknown>
    if (typeof event.text !== 'string' || event.text.trim() === '') {
      throw new ValidationError('invalid_field', '事件条目缺少文本')
    }
    if (!Array.isArray(event.conflictKeys) || event.conflictKeys.some((key) => typeof key !== 'string')) {
      throw new ValidationError('invalid_field', `事件「${String(event.text)}」的冲突标记不合法`)
    }
    return {
      text: event.text,
      conflictKeys: event.conflictKeys as string[],
      ...(typeof event.conditions === 'string' ? { conditions: event.conditions } : {}),
      contextProfile: event.contextProfile as ExportedEvent['contextProfile'],
      outcomeProfile: event.outcomeProfile as ExportedEvent['outcomeProfile'],
      labels: event.labels as string[],
      effects: event.effects as Record<string, number>
    }
  })
  return { labels, events }
}

/** 合并标签层级：同 id 须父引用一致，新标签追加 */
function mergeLabels(existing: EventLabel[], incoming: EventLabel[]): EventLabel[] {
  const merged = existing.map((label) => ({ ...label }))
  const byId = new Map(merged.map((label) => [label.id, label]))
  for (const label of incoming) {
    const known = byId.get(label.id)
    if (known && known.parentId !== label.parentId) {
      throw new ValidationError('reference', `标签 ${label.id} 的父标签与本局层级不一致`)
    }
    if (!known) {
      merged.push({ ...label })
      byId.set(label.id, label)
    }
  }
  return merged
}

export function importEvents(
  document: SaveDocument,
  file: ParsedEventFile,
  idGen: () => string
): { document: SaveDocument; assigned: EventDescriptor[] } {
  const eventLabels = mergeLabels(document.eventLabels, file.labels)
  const context = { labels: validateLabelLibrary(eventLabels), dimensionIds: saveDimensionIds(document) }
  for (const event of document.eventCatalog) {
    validateStaticData(event as unknown as Record<string, unknown>, context, `既有事件「${event.text}」`)
  }
  const assigned: EventDescriptor[] = file.events.map((event) => ({
    eventId: idGen(),
    text: event.text,
    conflictKeys: [...event.conflictKeys],
    source: 'imported' as const,
    ...(event.conditions ? { conditions: event.conditions } : {}),
    ...validateStaticData(event as unknown as Record<string, unknown>, context, `导入事件「${event.text}」`)
  }))
  const currentId = document.currentNodeId
  return {
    document: {
      ...document,
      eventLabels,
      eventCatalog: [...document.eventCatalog, ...assigned],
      nodes: document.nodes.map((node) =>
        node.nodeId === currentId
          ? {
              ...node,
              snapshot: {
                ...node.snapshot,
                candidateEventIds: [...node.snapshot.candidateEventIds, ...assigned.map((event) => event.eventId)]
              }
            }
          : node
      )
    },
    assigned
  }
}

/** 离线准备产物：标签层级与按事件 id 索引的静态数据 */
export interface EventProfileFile {
  formatVersion: 1
  labels: EventLabel[]
  events: Record<string, EventStaticData>
}

/** 把离线静态数据并入事件目录并严格校验；缺失或无效即拒绝，不静默作为候选 */
export function applyEventProfiles(
  events: Record<string, unknown>[],
  file: EventProfileFile,
  dimensionIds: readonly string[]
): { labels: EventLabel[]; events: EventDescriptor[] } {
  if (file.formatVersion !== 1) {
    throw new ValidationError('unsupported_format', `不支持的事件画像文件版本 ${String(file.formatVersion)}`)
  }
  const labels = validateLabelLibrary(file.labels)
  const missing: string[] = []
  const merged = events.map((event) => {
    const profile = file.events[String(event.eventId)]
    const candidate = event.labels === undefined && profile ? { ...event, ...profile } : event
    if (candidate.labels === undefined) missing.push(String(event.eventId))
    return candidate
  })
  if (missing.length > 0) {
    throw new ValidationError('invalid_field', `${missing.length} 个事件缺少静态画像：${missing.slice(0, 5).join('、')}…`)
  }
  return {
    labels: [...labels.values()],
    events: merged.map((event) => {
      validateStaticData(event, { labels, dimensionIds }, `事件 ${String(event.eventId)} `)
      return event as unknown as EventDescriptor
    })
  }
}

/** 读取随版本交付的事件目录：样例事件内嵌静态数据，remake 事件由离线画像文件补齐 */
export async function loadStaticCatalog(
  dataDir: string,
  dimensionIds: readonly string[]
): Promise<{ labels: EventLabel[]; sampleEvents: EventDescriptor[]; remakeEvents: EventDescriptor[] }> {
  const read = async (name: string) => JSON.parse(await readFile(join(dataDir, name), 'utf8')) as unknown
  const profiles = (await read('event-profiles.json')) as EventProfileFile
  const samples = applyEventProfiles((await read('sample-events.json')) as Record<string, unknown>[], profiles, dimensionIds)
  const remakes = applyEventProfiles((await read('remake-events.json')) as Record<string, unknown>[], profiles, dimensionIds)
  return { labels: samples.labels, sampleEvents: samples.events, remakeEvents: remakes.events }
}
