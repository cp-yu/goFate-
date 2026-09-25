import { retryRound, startRound, type RoundEnvironment } from './round.ts'

export interface AutomationDeps {
  read: (branchId: string) => Promise<SaveDocumentLike>
  environment: (branchId: string) => RoundEnvironment
  onCommit?: (branchId: string, result: SaveDocumentLike, ownerSession: string) => void
  onError?: (branchId: string, error: Error) => void
}

export interface SaveDocumentLike {
  pendingRound: unknown
  branchId: string
}

export class AutomationController {
  private readonly enabled = new Set<string>()
  private readonly idle = new Map<string, (() => void)[]>()
  private readonly running = new Set<string>()
  private readonly timespans = new Map<string, string>()
  private readonly read: (branchId: string) => Promise<SaveDocumentLike>
  private readonly environment: (branchId: string) => RoundEnvironment
  private readonly onCommit?: (branchId: string, result: SaveDocumentLike, ownerSession: string) => void
  private readonly onError?: (branchId: string, error: Error) => void
  private readonly owners = new Map<string, string>()

  constructor(deps: AutomationDeps) {
    this.read = deps.read
    this.environment = deps.environment
    this.onCommit = deps.onCommit
    this.onError = deps.onError
  }

  isEnabled(branchId: string): boolean {
    return this.enabled.has(branchId)
  }

  bindBranch(branchId: string, defaultTimespanId: string): void {
    this.timespans.set(branchId, defaultTimespanId)
  }

  start(branchId: string, ownerSession: string): void {
    this.owners.set(branchId, ownerSession)
    if (this.running.has(branchId)) {
      this.enabled.add(branchId)
      return
    }
    this.enabled.add(branchId)
    this.running.add(branchId)
    void this.loop(branchId).finally(() => {
      this.running.delete(branchId)
      this.resolveIdle(branchId)
    })
  }

  stop(branchId: string): void {
    this.enabled.delete(branchId)
  }

  async notifyReconnect(branchId: string): Promise<void> {
    // 重连不恢复已停止的自动模式；仅保持现状。
    void branchId
  }

  async waitIdle(branchId: string, timeoutMs = 30_000): Promise<void> {
    if (!this.running.has(branchId)) return
    await new Promise<void>((resolve) => {
      const waiters = this.idle.get(branchId) ?? []
      waiters.push(resolve)
      this.idle.set(branchId, waiters)
      setTimeout(resolve, timeoutMs)
    })
  }

  private resolveIdle(branchId: string): void {
    const waiters = this.idle.get(branchId) ?? []
    this.idle.delete(branchId)
    for (const resolve of waiters) resolve()
  }

  private async loop(branchId: string): Promise<void> {
    while (this.enabled.has(branchId)) {
      const document = await this.read(branchId)
      const env = this.environment(branchId)
      try {
        const timespanId = this.timespans.get(branchId)
        if (!timespanId) throw new Error('自动推进未绑定时间颗粒度')
        const ownerSession = this.owners.get(branchId) ?? 'automation'
        const result =
          document.pendingRound
            ? await retryRound(document as never, env)
            : await startRound(document as never, { timespanId }, env)
        if ((result as { pendingRound: unknown }).pendingRound === null) {
          this.onCommit?.(branchId, result, ownerSession)
        }
      } catch (cause) {
        this.enabled.delete(branchId)
        this.onError?.(branchId, cause instanceof Error ? cause : new Error(String(cause)))
        return
      }
    }
  }
}
