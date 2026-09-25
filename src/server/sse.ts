export interface SseEvent {
  type: 'world-generating' | 'world-ready' | 'world-entered' | 'round-committed' | 'round-progress' | 'auto-state' | 'round-error'
  branchId: string
  data?: Record<string, unknown>
}

export class SseHub {
  private readonly subscribers = new Map<string, Set<(event: SseEvent) => void>>()

  subscribe(branchId: string, send: (event: SseEvent) => void): () => void {
    const set = this.subscribers.get(branchId) ?? new Set()
    set.add(send)
    this.subscribers.set(branchId, set)
    return () => {
      set.delete(send)
      if (set.size === 0) this.subscribers.delete(branchId)
    }
  }

  emit(branchId: string, type: SseEvent['type'], data: Record<string, unknown> = {}): void {
    const event: SseEvent = { type, branchId, data }
    for (const send of this.subscribers.get(branchId) ?? []) {
      try {
        send(event)
      } catch {
        // 单个订阅者断开不影响其他订阅者。
      }
    }
  }
}
