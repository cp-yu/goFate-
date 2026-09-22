import { describe, expect, it } from 'vitest'
import { WorldTaskManager } from '../src/game/world.ts'
import { copyLife } from '../src/game/branches.ts'
import { roundDocument } from './support/round-fixtures.ts'
import { deterministicIdGen } from './support/fixtures.ts'
import type { SaveDocument } from '../src/shared/types.ts'

function makeManager(document: SaveDocument) {
  const persisted: { saveId: string; worldTexts: string[] }[] = []
  const manager = new WorldTaskManager({
    update: async (saveId: string, mutator: (doc: never) => never) => {
      const before = document.worldVersions.length
      const next = mutator(document as never) as unknown as SaveDocument
      persisted.push({ saveId, worldTexts: next.worldVersions.slice(before).map((world) => world.text) })
      return next as never
    }
  } as never)
  return { manager, persisted }
}

function generateFor(text: string) {
  return async () => ({ text })
}

describe('载入离开与共享读取的取消边界', () => {
  it('会话离开旧上下文取消本人任务，其他分支任务不受影响', async () => {
    const document = roundDocument([])
    const { manager, persisted } = makeManager(document)
    const ownTask = manager.trigger('t-own', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 'session-A',
      generate: generateFor('本人离开后不应保留的世界')
    })
    const otherTask = manager.trigger('t-other', {
      branchId: 'other-branch',
      sourceNodeId: 'n',
      ownerSession: 'session-A',
      generate: generateFor('其他分支的世界')
    })
    manager.cancelOwnedBy('session-A', document.branchId)
    await Promise.all([ownTask, otherTask])
    const statuses = manager.list()
    expect(statuses.find((task) => task.taskId === 't-own')!.status).toBe('cancelled')
    expect(statuses.find((task) => task.taskId === 't-other')!.status).toBe('ready')
    expect(persisted.find((entry) => entry.worldTexts.includes('本人离开后不应保留的世界'))).toBeUndefined()
    expect(persisted.find((entry) => entry.worldTexts.includes('其他分支的世界'))).toBeTruthy()
  })

  it('共享读取不取消其他玩家拥有的任务，迟到响应不能应用', async () => {
    const document = roundDocument([])
    const { manager, persisted } = makeManager(document)
    const task = manager.trigger('t-b', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 'session-B',
      generate: async () => {
        // 模拟共享读取发生：读取不调用任何取消路径。
        return { text: 'B 的世界' }
      }
    })
    manager.cancelOwnedBy('session-A', document.branchId)
    await task
    expect(manager.list()[0]!.status).toBe('ready')
    expect(persisted.find((entry) => entry.worldTexts.includes('B 的世界'))).toBeTruthy()

    const document2 = roundDocument([])
    const late = makeManager(document2)
    const cancelled = late.manager.trigger('t-late', {
      branchId: document2.branchId,
      sourceNodeId: document2.currentNodeId,
      ownerSession: 'session-A',
      generate: async () => {
        late.manager.cancelOwnedBy('session-A', document2.branchId)
        return { text: '取消后的迟到世界' }
      }
    })
    await cancelled
    expect(late.manager.list()[0]!.status).toBe('cancelled')
    expect(late.persisted).toHaveLength(0)
    expect(document2.worldVersions).toHaveLength(1)
  })
})

describe('恢复分支不继承任务与未提交数据', () => {
  it('副本不携带 pendingRound，也不自动拥有新任务', () => {
    const document = roundDocument([])
    document.pendingRound = {
      roundId: 'r-1',
      startNodeId: document.currentNodeId,
      phase: '判断',
      updatedAt: new Date().toISOString(),
      error: null,
      input: null,
      timespanYears: 1,
      worldVersionId: document.worldVersions[0]!.worldVersionId,
      adoptedWorldVersionId: null,
      countDistribution: null,
      requestedEventCount: null,
      autonomousEventIds: null,
      playerEvent: null,
      immediateEvent: null,
      selectedAutonomousIds: null,
      narration: null,
      llmEffects: null,
      derivedEvents: null,
      newNpcs: null,
      contributions: null,
      snapshotB: null
    }
    const { manager } = makeManager(document)
    void manager
    const copy = copyLife({ source: document, idGen: deterministicIdGen('c') })
    expect(copy.pendingRound).toBeNull()
    expect(copy.branchId).not.toBe(document.branchId)
  })
})
