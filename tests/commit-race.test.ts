import { describe, expect, it } from 'vitest'
import { SaveRepository } from '../src/storage/saves.ts'
import { startRound } from '../src/game/round.ts'
import { WorldTaskManager } from '../src/game/world.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import { withTempDir } from './support/fixtures.ts'
import { validateSaveDocument } from '../src/shared/schema.ts'
import type { CompletedNode, SaveDocument } from '../src/shared/types.ts'

function appendWorldMutator(text: string) {
  return (document: SaveDocument): SaveDocument => ({
    ...document,
    worldVersions: [
      ...document.worldVersions,
      {
        worldVersionId: `w-race-${text === '交错世界' ? 1 : 2}`,
        text,
        sourceBranchId: document.branchId,
        sourceNodeId: document.currentNodeId,
        createdAt: new Date().toISOString(),
        status: 'ready' as const
      }
    ],
    updatedAt: new Date().toISOString()
  })
}

function commitMutator(summary: string) {
  return (document: SaveDocument): SaveDocument => ({
    ...document,
    nodes: ([
      ...document.nodes,
      {
        nodeId: summary === '交错轮次' ? 'node-race-a' : 'node-race-b',
        parentNodeId: document.currentNodeId,
        gameTimeYears: document.nodes[0]!.gameTimeYears + 1,
        worldVersionId: document.worldVersions[0]!.worldVersionId,
        snapshot: document.nodes[0]!.snapshot,
        record: {
          kind: 'round',
          roundId: summary === '交错轮次' ? 'round-race-a' : 'round-race-b',
          createdAt: new Date().toISOString(),
          input: null,
          timespanYears: 1,
          worldVersionId: document.worldVersions[0]!.worldVersionId,
          requestedEventCount: 1,
          actualEventCount: 1,
          playerEvent: null,
          autonomousEventIds: [],
          contributions: [],
          narrative: summary,
          derivedEventRefs: []
        }
      }
    ] as CompletedNode[]),
    currentNodeId: summary === '交错轮次' ? 'node-race-a' : 'node-race-b',
    updatedAt: new Date().toISOString()
  })
}

describe('同分支写入竞争', () => {
  it('后台 ready 与轮次提交交错保存互不丢失', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const barrier = new Promise<void>((resolve) => setTimeout(resolve, 5))
      const [worldResult, commitResult] = await Promise.all([
        (async () => {
          await barrier
          return repository.update(document.branchId, appendWorldMutator('交错世界'))
        })(),
        (async () => {
          return repository.update(document.branchId, commitMutator('交错轮次'))
        })()
      ])
      expect(worldResult).toBeTruthy()
      expect(commitResult).toBeTruthy()
      const final = validateSaveDocument(await repository.read(document.branchId))
      expect(final.worldVersions.some((world) => world.text === '交错世界')).toBe(true)
      expect(final.nodes.some((node) => node.record.kind === 'round' && node.record.narrative === '交错轮次')).toBe(true)
      expect(final.nodes.filter((node) => node.record.kind === 'round')).toHaveLength(1)
    })
  })

  it('并发推进同一分支只完成一轮，另一分支独立推进', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const documentA = roundDocument([])
      const documentB = roundDocument([])
      await repository.create(documentA)
      await repository.create(documentB)

      const envA = makeRoundEnvironment(documentA, {
        jev: new FakeJev((_state, questions) => {
          const result: Record<string, unknown> = {}
          for (const question of questions) {
            if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
            else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
            else if (question.id === 'weights') result.weights = choiceAnswer('', {})
            else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
            else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
            else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
          }
          return result as never
        }),
        llm: new FakeLlm(() => ({ narrative: 'A 轮', effects: [], derivedEvents: [], newNpcs: [] })),
        random: sequenceRandom([0.1, 0.5, 0.2])
      })
      const persistA = envA.env.persist
      envA.env.persist = (mutator) => repository.update(documentA.branchId, mutator)
      void persistA

      const envB = makeRoundEnvironment(documentB, {
        jev: new FakeJev((_state, questions) => {
          const result: Record<string, unknown> = {}
          for (const question of questions) {
            if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
            else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
            else if (question.id === 'weights') result.weights = choiceAnswer('', {})
            else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
            else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
            else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
          }
          return result as never
        }),
        llm: new FakeLlm(() => ({ narrative: 'B 轮', effects: [], derivedEvents: [], newNpcs: [] })),
        random: sequenceRandom([0.1, 0.5, 0.2])
      })
      envB.env.persist = (mutator) => repository.update(documentB.branchId, mutator)

      const settled = await Promise.allSettled([
        startRound(documentA, { timespanId: 'y1' }, envA.env),
        startRound(documentA, { timespanId: 'y1' }, envA.env),
        startRound(documentB, { timespanId: 'y1' }, envB.env)
      ])
      expect(settled[0]!.status).toBe('fulfilled')
      expect(settled[1]!.status).toBe('rejected')
      expect(settled[2]!.status).toBe('fulfilled')

      const finalA = await repository.read(documentA.branchId)
      expect(finalA.nodes.filter((node) => node.record.kind === 'round')).toHaveLength(1)
      const finalB = await repository.read(documentB.branchId)
      expect(finalB.nodes.filter((node) => node.record.kind === 'round')).toHaveLength(1)
    })
  })

  it('世界任务与轮次提交使用同一队列不互相覆盖', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const manager = new WorldTaskManager(repository as never)
      const env = makeRoundEnvironment(document, {
        jev: new FakeJev((_state, questions) => {
          const result: Record<string, unknown> = {}
          for (const question of questions) {
            if (question.id === 'count') result.count = choiceAnswer('few', { few: 1, busy: 0 })
            else if (question.id === 'world') result.world = choiceAnswer('stay', { stay: 1 })
            else if (question.id === 'weights') result.weights = choiceAnswer('', {})
            else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
            else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
            else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
          }
          return result as never
        }),
        llm: new FakeLlm(() => ({ narrative: '并发轮', effects: [], derivedEvents: [], newNpcs: [] })),
        random: sequenceRandom([0.1, 0.5, 0.2])
      })
      const roundEnv = { ...env.env, persist: (mutator: (doc: SaveDocument) => SaveDocument) => repository.update(document.branchId, mutator) }
      const generation = manager.trigger('race-world', {
        branchId: document.branchId,
        sourceNodeId: document.currentNodeId,
        ownerSession: 's1',
        generate: async () => ({ text: '并发世界' })
      })
      await Promise.all([generation, startRound(document, { timespanId: 'y1' }, roundEnv)])
      const final = validateSaveDocument(await repository.read(document.branchId))
      expect(final.worldVersions.some((world) => world.text === '并发世界')).toBe(true)
      expect(final.nodes.filter((node) => node.record.kind === 'round')).toHaveLength(1)
      expect(final.pendingRound).toBeNull()
    })
  })
})
