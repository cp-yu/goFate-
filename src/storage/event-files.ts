import { ValidationError } from '../shared/schema.ts'
import type { EventDescriptor, SaveDocument } from '../shared/types.ts'

export interface ExportedEvent {
  text: string
  conflictKeys: string[]
  conditions?: string
}

export interface EventFile {
  formatVersion: 1
  exportedAt: string
  events: ExportedEvent[]
}

export function serializeEventFile(document: SaveDocument): EventFile {
  return {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    events: document.eventCatalog.map((event) => ({
      text: event.text,
      conflictKeys: [...event.conflictKeys],
      ...(event.conditions ? { conditions: event.conditions } : {})
    }))
  }
}

export function parseEventFile(value: unknown): ExportedEvent[] {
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
      ...(typeof event.conditions === 'string' ? { conditions: event.conditions } : {})
    }
  })
  return events
}

export function importEvents(
  document: SaveDocument,
  events: ExportedEvent[],
  idGen: () => string
): { document: SaveDocument; assigned: EventDescriptor[] } {
  const assigned: EventDescriptor[] = events.map((event) => ({
    eventId: idGen(),
    text: event.text,
    conflictKeys: [...event.conflictKeys],
    source: 'imported' as const,
    ...(event.conditions ? { conditions: event.conditions } : {})
  }))
  const currentId = document.currentNodeId
  return {
    document: {
      ...document,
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
