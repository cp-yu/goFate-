import { describe, expect, it } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import { SaveRepository, ArchiveError } from '../src/storage/saves.ts'
import { copyLife } from '../src/game/branches.ts'
import { validateSaveDocument } from '../src/shared/schema.ts'
import type { CompletedNode, SaveDocument, Snapshot } from '../src/shared/types.ts'
import { deterministicIdGen, withTempDir } from './support/fixtures.ts'

function snapshotOf(overrides: Partial<Snapshot>): Snapshot {
  return {
    protagonist: {
      name: '小满',
      age: 0,
      personality: '好奇',
      buffs: [],
      desire: 30,
      abilities: { intellect: 5 }
    },
    npcs: [],
    relationships: [],
    history: [],
    declarations: [],
    pendingEffects: [],
    candidateEventIds: [],
    reachableWorldVersionIds: [],
    ...overrides
  }
}

interface MultiNodeFixture {
  document: SaveDocument
  nodeIds: [string, string, string]
  worldIds: [string, string, string]
  eventIds: [string, string, string]
}

function makeMultiNodeDocument(idGen: () => string): MultiNodeFixture {
  const saveId = idGen()
  const branchId = idGen()
  const [w1, w2, w3] = [idGen(), idGen(), idGen()]
  const [e1, e2, e3] = [idGen(), idGen(), idGen()]
  const [n1, n2, n3] = [idGen(), idGen(), idGen()]
  const createdAt = '2030-01-01T00:00:00.000Z'
  const worldVersion = (worldVersionId: string) => ({
    worldVersionId,
    text: `世界 ${worldVersionId}`,
    sourceBranchId: branchId,
    sourceNodeId: n1,
    createdAt,
    status: 'ready' as const
  })
  const node = (
    nodeId: string,
    parentNodeId: string | null,
    gameTimeYears: number,
    worldVersionId: string,
    snapshot: Snapshot
  ): CompletedNode => ({
    nodeId,
    parentNodeId,
    gameTimeYears,
    worldVersionId,
    snapshot,
    record: { kind: 'creation', origin: 'birth', createdAt, summary: `节点 ${gameTimeYears}` }
  })
  const document: SaveDocument = {
    formatVersion: 1,
    saveId,
    branchId,
    title: '源存档',
    derivedFrom: null,
    createdAt,
    updatedAt: createdAt,
    currentNodeId: n3,
    worldVersions: [worldVersion(w1), worldVersion(w2), worldVersion(w3)],
    nodes: [
      node(n1, null, 0, w1, snapshotOf({ reachableWorldVersionIds: [w1], candidateEventIds: [e1] })),
      node(n2, n1, 3, w2, snapshotOf({ reachableWorldVersionIds: [w1, w2], candidateEventIds: [e1, e2] })),
      node(n3, n2, 6, w3, snapshotOf({ reachableWorldVersionIds: [w1, w2, w3], candidateEventIds: [e1, e2, e3] }))
    ],
    eventCatalog: [e1, e2, e3].map((eventId) => ({
      eventId,
      text: `事件 ${eventId}`,
      conflictKeys: [],
      source: 'sample' as const
    })),
    pendingRound: { roundId: 'round-1', startNodeId: n3, phase: '选择', updatedAt: createdAt }
  }
  return { document, nodeIds: [n1, n2, n3], worldIds: [w1, w2, w3], eventIds: [e1, e2, e3] }
}

describe('载入副本只复制恢复点可达内容', () => {
  it('最新点复制全部历史并记录来源', () => {
    const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
    const source = validateSaveDocument(fixture.document)
    const copy = validateSaveDocument(
      copyLife({ source, idGen: deterministicIdGen('c'), now: new Date('2031-01-01T00:00:00.000Z') })
    )
    expect(copy.saveId).not.toBe(source.saveId)
    expect(copy.branchId).not.toBe(source.branchId)
    expect(copy.derivedFrom).toEqual({ sourceSaveId: source.saveId, sourceNodeId: source.currentNodeId })
    expect(copy.nodes).toHaveLength(3)
    expect(copy.nodes[0]!.parentNodeId).toBeNull()
    expect(copy.nodes[1]!.parentNodeId).toBe(copy.nodes[0]!.nodeId)
    expect(copy.nodes[2]!.parentNodeId).toBe(copy.nodes[1]!.nodeId)
    expect(copy.currentNodeId).toBe(copy.nodes[2]!.nodeId)
    expect(copy.nodes[2]!.gameTimeYears).toBe(6)
    expect(copy.pendingRound).toBeNull()
    expect(source).toEqual(validateSaveDocument(fixture.document))
  })

  it('历史点不带走之后的世界、候选与待提交数据', () => {
    const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
    const source = validateSaveDocument(fixture.document)
    const copy = validateSaveDocument(
      copyLife({ source, nodeId: fixture.nodeIds[1], idGen: deterministicIdGen('c') })
    )
    expect(copy.nodes).toHaveLength(2)
    expect(copy.currentNodeId).toBe(copy.nodes[1]!.nodeId)
    expect(copy.worldVersions.map((world) => world.worldVersionId)).toEqual([fixture.worldIds[0], fixture.worldIds[1]])
    expect(copy.eventCatalog.map((event) => event.eventId)).toEqual([fixture.eventIds[0], fixture.eventIds[1]])
    expect(copy.nodes[1]!.snapshot.reachableWorldVersionIds).toEqual([fixture.worldIds[0], fixture.worldIds[1]])
    expect(copy.pendingRound).toBeNull()
  })

  it('后来 ready 的世界不出现在更早恢复点的副本中', () => {
    const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
    const source = validateSaveDocument(fixture.document)
    source.worldVersions.push({
      worldVersionId: 'w-late',
      text: '后来的世界',
      sourceBranchId: source.branchId,
      sourceNodeId: fixture.nodeIds[2],
      createdAt: '2030-06-01T00:00:00.000Z',
      status: 'ready'
    })
    const copy = validateSaveDocument(
      copyLife({ source, nodeId: fixture.nodeIds[0], idGen: deterministicIdGen('c') })
    )
    expect(copy.worldVersions.map((world) => world.worldVersionId)).toEqual([fixture.worldIds[0]])
    expect(source.nodes[0]!.snapshot.reachableWorldVersionIds).toEqual([fixture.worldIds[0]])
  })

  it('未知恢复点明确报错', () => {
    const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
    expect(() => copyLife({ source: fixture.document, nodeId: 'missing', idGen: deterministicIdGen('c') })).toThrow(
      /恢复点/
    )
  })
})

describe('副本与源存档相互独立', () => {
  it('修改副本不影响其他副本与源文件', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
      await repository.create(fixture.document)
      const latest = await repository.read(fixture.document.saveId)
      const historical = await repository.read(fixture.document.saveId)
      const copyA = copyLife({ source: latest, idGen: deterministicIdGen('a') })
      const copyB = copyLife({ source: historical, nodeId: fixture.nodeIds[1], idGen: deterministicIdGen('b') })
      await repository.create(copyA)
      await repository.create(copyB)
      await repository.update(copyA.saveId, (document) => ({ ...document, title: '改过的副本' }))
      const rereadB = await repository.read(copyB.saveId)
      expect(rereadB.title).toBe('源存档（新分支）')
      const rereadSource = await repository.read(fixture.document.saveId)
      expect(rereadSource.title).toBe('源存档')
      expect(rereadSource.nodes).toHaveLength(3)
    })
  })

  it('文件替换失败时保留先前完整存档', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
      await repository.create(fixture.document)
      const before = await readFile(`${dir}/${fixture.document.saveId}.json`, 'utf8')
      const failingRename = new SaveRepository(dir, {
        writeFile,
        rename: async () => {
          throw Object.assign(new Error('模拟底层替换失败'), { code: 'EACCES' })
        }
      })
      await expect(
        failingRename.update(fixture.document.saveId, (document) => ({
          ...document,
          title: '不应写入成功'
        }))
      ).rejects.toMatchObject({ code: 'persist_failed' })
      const after = await readFile(`${dir}/${fixture.document.saveId}.json`, 'utf8')
      expect(after).toBe(before)
      const restored = await repository.read(fixture.document.saveId)
      expect(restored.title).toBe('源存档')
    })
  })
})

describe('无法解释的存档被明确拒绝', () => {
  it('损坏 JSON、未知格式版本与失效引用都报错且源文件不变', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      await writeFile(`${dir}/corrupt.json`, '{not-json', 'utf8')
      await writeFile(`${dir}/format99.json`, JSON.stringify({ formatVersion: 99 }), 'utf8')
      const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
      const broken = { ...fixture.document, currentNodeId: 'missing-node' }
      await writeFile(`${dir}/badref.json`, JSON.stringify(broken), 'utf8')
      await expect(repository.read('corrupt')).rejects.toMatchObject({ code: 'corrupt' })
      await expect(repository.read('format99')).rejects.toMatchObject({ code: 'unsupported_format' })
      await expect(repository.read('badref')).rejects.toMatchObject({ code: 'reference' })
      await expect(repository.list()).rejects.toBeInstanceOf(ArchiveError)
      const bytes = await readFile(`${dir}/badref.json`, 'utf8')
      expect(bytes).toBe(JSON.stringify(broken))
      await expect(repository.read('../escape')).rejects.toMatchObject({ code: 'invalid_id' })
    })
  })
})
