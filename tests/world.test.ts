import { describe, expect, it } from 'vitest'
import { WorldTaskManager, previousWorldText } from '../src/game/world.ts'
import { startRound } from '../src/game/round.ts'
import { sequenceRandom } from '../src/game/random.ts'
import { FakeJev, FakeLlm, choiceAnswer, noulAnswer, scoreAnswer, generationResult } from './support/ai.ts'
import { makeRoundEnvironment, roundDocument } from './support/round-fixtures.ts'
import { sampleRules } from './support/samples.ts'
import { deterministicIdGen, withTempDir } from './support/fixtures.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import type { RoundEnvironment } from '../src/game/round.ts'
import type { JevQuestion } from '../src/ai/ports.ts'
import type { SaveDocument, WorldVersion } from '../src/shared/types.ts'

function jevWithWorld(worldChoice: string, needsCurrent = false) {
  return (_state: unknown, questions: JevQuestion[]) => {
    const result: Record<string, unknown> = {}
    for (const question of questions) {
      if (question.id === 'match.success' || question.id === 'match.failure') result[question.id] = choiceAnswer('no_match', { no_match: 1 })
      else if (question.id === 'success') result.success = noulAnswer(0.8)
      else if (question.id === 'weights') result.weights = choiceAnswer('', { 'evt-bazaar': 1 })
      else if (question.id === 'world') {
        const criteria = (question.criteria ?? {}) as Record<string, unknown>
        const probabilities: Record<string, number> = { [worldChoice]: 1 }
        for (const key of Object.keys(criteria)) if (key !== worldChoice) probabilities[key] = 0
        result.world = choiceAnswer(worldChoice, probabilities)
      } else if (question.id.startsWith('contrib.')) result[question.id] = scoreAnswer(2, sampleRules.contributionDeltas.length)
      else if (question.id.startsWith('elig.')) result[question.id] = noulAnswer(0.9)
      else if (question.id === 'needsCurrentEventGeneration') result[question.id] = noulAnswer(needsCurrent ? 1 : 0)
      else if (question.id.startsWith('needs')) result[question.id] = noulAnswer(0)
    }
    return result
  }
}

function narrationLlm() {
  return new FakeLlm(() => {
    return generationResult({ currentEvent: { text: '即兴', conflictKeys: [] }, narrative: '按你的想法展开' })
  })
}

function makeEnv(document: SaveDocument, worldChoice = 'stay', needsCurrent = false) {
  return makeRoundEnvironment(document, {
    jev: new FakeJev(jevWithWorld(worldChoice, needsCurrent)),
    llm: narrationLlm(),
    random: sequenceRandom([0.1, 0.5, 0.2, 0.3, 0.5, 0.2])
  })
}

function readyVersion(id: string, text: string, document: SaveDocument): WorldVersion {
  return {
    worldVersionId: id,
    text,
    sourceBranchId: document.branchId,
    sourceNodeId: document.currentNodeId,
    createdAt: new Date().toISOString(),
    status: 'ready' as const
  }
}

describe('世界 ready 与采用分离', () => {
  it('生成完成只变 ready，不改年龄、历史或既有节点', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const manager = new WorldTaskManager(repository)
      const generation = manager.trigger('branch-x', {
        branchId: document.branchId,
        sourceNodeId: document.currentNodeId,
        ownerSession: 's1',
        generate: async () => ({
          text: '洪水改变了下游的贸易路线，城市迎来新的移民潮。'
        })
      })
      await generation
      const saved = await repository.read(document.branchId)
      expect(saved.worldVersions).toHaveLength(2)
      expect(saved.worldVersions[1]).toMatchObject({ status: 'ready' })
      expect(saved.nodes).toHaveLength(1)
      expect(saved.nodes[0]!.gameTimeYears).toBe(24)
      expect(saved.currentNodeId).toBe(document.currentNodeId)
      const snapshot = saved.nodes[0]!.snapshot
      expect(snapshot.reachableWorldVersionIds).toHaveLength(1)
    })
  })

  it('多个版本择一且保留其余，未采用内容不丢失', async () => {
    const document = roundDocument([])
    document.worldVersions.push(readyVersion('w-b', '世界 B', document))
    document.worldVersions.push(readyVersion('w-c', '世界 C', document))
    const env = makeEnv(document, 'w-b')
    const committed = await startRound(document, { text: '出发旅行', constraints: [], timespanId: 'y1' }, env.env)
    const node = committed.nodes.at(-1)!
    expect(node.worldVersionId).toBe('w-b')
    expect(committed.worldVersions.map((world) => world.worldVersionId).sort()).toEqual(['w-b', 'w-c'].concat(document.worldVersions[0]!.worldVersionId).sort())
    expect(node.snapshot.reachableWorldVersionIds).toContain('w-b')
  })

  it('本轮期间新 ready 的版本留给后续轮，不改变已固定 P', async () => {
    const document = roundDocument([])
    const env = makeEnv(document, 'stay')
    let releaseGeneration: (() => void) | null = null
    const generationGate = new Promise<void>((resolve) => {
      releaseGeneration = resolve
    })
    const repository = {
      update: async (saveId: string, mutator: (doc: SaveDocument) => SaveDocument) => {
        const next = mutator(env.current())
        env.setCurrent(next)
        return next
      },
      read: async () => env.current()
    }
    const manager = new WorldTaskManager(repository)
    const task = manager.trigger('branch-x', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 's1',
      generate: async () => {
        await generationGate
        return { text: '迟到的新世界' }
      }
    })
    const committed = await startRound(document, { timespanId: 'y1' }, env.env)
    releaseGeneration!()
    await task
    const node = committed.nodes.at(-1)!
    expect(node.worldVersionId).toBe(document.worldVersions[0]!.worldVersionId)
    // 迟到的 ready 版本被持久化，但只留给后续轮：本轮决策与可达集不变
    expect(env.current().worldVersions.some((world) => world.text === '迟到的新世界')).toBe(true)
    expect(node.snapshot.reachableWorldVersionIds).not.toContain(
      env.current().worldVersions.find((world) => world.text === '迟到的新世界')!.worldVersionId
    )
    void repository
  })

  it('采用世界后的当轮生成使用新世界文本', async () => {
    const document = roundDocument([
      { eventId: 'evt-bazaar', text: '商栈集市开市', conflictKeys: [], source: 'sample' }
    ])
    document.worldVersions.push(readyVersion('w-b', '边境荒漠中的商栈', document))
    const env = makeEnv(document, 'w-b', true)
    const llm = narrationLlm()
    const env2: RoundEnvironment = { ...env.env, llm }
    await startRound(document, { timespanId: 'y1' }, env2)
    expect(llm.requests.length).toBeGreaterThan(0)
    const generationUser = llm.requests[0]!.user as Record<string, unknown>
    expect(JSON.stringify(generationUser)).toContain('边境荒漠中的商栈')
    expect(generationUser.worldVersionUsed === undefined).toBe(true)
  })

  it('主动等待不消耗游戏时间也不跳过判断', async () => {
    const document = roundDocument([])
    const manager = new WorldTaskManager({
      update: async (saveId: string, mutator: (doc: SaveDocument) => SaveDocument) => mutator(document)
    } as never)
    const ageBefore = document.nodes[0]!.snapshot.protagonist.age
    const task = manager.trigger('wait-task', {
      branchId: document.branchId,
      sourceNodeId: document.currentNodeId,
      ownerSession: 's1',
      generate: async () => ({ text: '等待期间完成的世界' })
    })
    const ready = await manager.waitReady(document.branchId, 1000)
    await task
    expect(ready).toBe(true)
    expect(document.nodes[0]!.snapshot.protagonist.age).toBe(ageBefore)
    expect(document.nodes).toHaveLength(1)
  })
})

describe('世界生成底稿', () => {
  it('底稿取当前提交节点的世界文本，而非起始节点', () => {
    const document = roundDocument([])
    const firstWorldText = document.worldVersions.find((world) => world.worldVersionId === document.nodes[0]!.worldVersionId)!.text
    document.worldVersions.push(readyVersion('w-b', '边境荒漠中的商栈', document))
    document.nodes.push({ ...document.nodes[0]!, nodeId: 'node-2', parentNodeId: document.nodes[0]!.nodeId, worldVersionId: 'w-b' })
    document.currentNodeId = 'node-2'
    expect(previousWorldText(document, document.currentNodeId)).toBe('边境荒漠中的商栈')
    expect(previousWorldText(document, document.currentNodeId)).not.toBe(firstWorldText)
    expect(previousWorldText(document, undefined)).toBe('')
  })

  it('节点缺失世界版本时底稿为空串', () => {
    const document = roundDocument([])
    document.nodes[0]!.worldVersionId = 'w-missing'
    expect(previousWorldText(document, document.currentNodeId)).toBe('')
  })
})

describe('停止推进时世界任务', () => {
  it('停止自动推进时进行中的世界任务仍能完成 ready', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const document = roundDocument([])
      await repository.create(document)
      const manager = new WorldTaskManager(repository)
      const generation = manager.trigger('branch-x', {
        branchId: document.branchId,
        sourceNodeId: document.currentNodeId,
        ownerSession: 's1',
        generate: async () => ({ text: '停止推进后依然完成的世界' })
      })
      await generation
      const saved = await repository.read(document.branchId)
      expect(saved.worldVersions.at(-1)).toMatchObject({ text: '停止推进后依然完成的世界', status: 'ready' })
    })
  })
})
