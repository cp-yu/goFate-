import type { SaveDocument } from '../shared/types.ts'

export interface WorldTaskStatus {
  taskId: string
  branchId: string
  sourceNodeId: string
  ownerSession: string
  status: 'generating' | 'ready' | 'failed' | 'cancelled'
}

export interface WorldTriggerRequest {
  branchId: string
  sourceNodeId: string
  ownerSession: string
  generate: () => Promise<{ text: string }>
}

export interface WorldPersistence {
  update: (saveId: string, mutator: (document: never) => never) => Promise<never>
}

export class WorldTaskManager {
  private readonly tasks = new Map<string, WorldTaskStatus & { run: Promise<void> }>()
  private readonly repository: { update(saveId: string, mutator: (document: never) => never): Promise<never> }

  constructor(repository: { update(saveId: string, mutator: (document: never) => never): Promise<never> }) {
    this.repository = repository
  }

  trigger(taskId: string, request: WorldTriggerRequest): Promise<void> {
    const entry: WorldTaskStatus & { run: Promise<void> } = {
      taskId,
      branchId: request.branchId,
      sourceNodeId: request.sourceNodeId,
      ownerSession: request.ownerSession,
      status: 'generating',
      run: Promise.resolve()
    }
    this.tasks.set(taskId, entry)
    const run = (async () => {
      try {
        const result = await request.generate()
        if (entry.status === 'cancelled') return
        await this.repository.update(request.branchId, (document: never) => {
          if (entry.status === 'cancelled') {
            return document
          }
          const doc = document as unknown as {
            worldVersions: { worldVersionId: string; text: string; sourceBranchId: string; sourceNodeId: string; createdAt: string; status: string }[]
            updatedAt: string
            worldVersionSeq?: number
          }
          const worldVersionId = `w-${taskId}-${doc.worldVersions.length + 1}`
          doc.worldVersions = [
            ...doc.worldVersions,
            {
              worldVersionId,
              text: result.text,
              sourceBranchId: request.branchId,
              sourceNodeId: request.sourceNodeId,
              createdAt: new Date().toISOString(),
              status: 'ready'
            }
          ]
          doc.updatedAt = new Date().toISOString()
          return doc as never
        })
        const current = this.tasks.get(taskId)
        if (current && current.status !== 'cancelled') current.status = 'ready'
      } catch {
        const current = this.tasks.get(taskId)
        if (current && current.status !== 'cancelled') current.status = 'failed'
      }
    })()
    entry.run = run
    return run
  }

  list(branchId?: string): WorldTaskStatus[] {
    return [...this.tasks.values()]
      .filter((task) => (branchId ? task.branchId === branchId : true))
      .map(({ taskId, branchId, sourceNodeId, ownerSession, status }) => ({
        taskId,
        branchId,
        sourceNodeId,
        ownerSession,
        status
      }))
  }

  cancelOwnedBy(ownerSession: string, branchId: string): void {
    for (const task of this.tasks.values()) {
      if (task.ownerSession === ownerSession && task.branchId === branchId && task.status === 'generating') {
        task.status = 'cancelled'
      }
    }
  }

  lateArrivalsDiscarded(branchId: string): boolean {
    return this.list(branchId).every((task) => task.status !== 'generating')
  }

  generatingCount(branchId: string): number {
    return this.list(branchId).filter((task) => task.status === 'generating').length
  }

  waitReady(branchId: string, timeoutMs = 5000): Promise<boolean> {
    const started = Date.now()
    return new Promise((resolve) => {
      const check = () => {
        const tasks = this.list(branchId)
        if (tasks.some((task) => task.status === 'ready')) return resolve(true)
        if (Date.now() - started > timeoutMs) return resolve(false)
        setTimeout(check, 10)
      }
      check()
    })
  }
}

export function worldTextOf(document: SaveDocument, worldVersionId: string): string {
  return document.worldVersions.find((world) => world.worldVersionId === worldVersionId)?.text ?? ''
}

export function previousWorldText(document: SaveDocument, nodeId: string | null | undefined): string {
  const node = nodeId ? document.nodes.find((item) => item.nodeId === nodeId) : undefined
  if (!node) return ''
  return worldTextOf(document, node.worldVersionId)
}
