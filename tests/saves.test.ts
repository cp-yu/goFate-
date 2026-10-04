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

function open() {
  return { stage: null, capability: null, resources: null, relations: null, pressure: null, change: null }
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
    summary: `摘要 ${worldVersionId}`,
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
      source: 'sample' as const,
      contextProfile: open(),
      outcomeProfile: open(),
      labels: ['social'],
      effects: { intellect: 0 }
    })),
    eventLabels: [{ id: 'life', name: '生活', parentId: null }, { id: 'social', name: '社交', parentId: 'life' }],
    pendingRound: { roundId: 'round-1', startNodeId: n3, phase: '判断', updatedAt: createdAt } as never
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
    expect(copy.eventLabels).toEqual(source.eventLabels)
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
      summary: '后来的世界摘要',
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

  it('并发列出多个存档：有效文件完整返回并按更新时间排序，失败时报目录顺序首个错误', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const first = makeMultiNodeDocument(deterministicIdGen('a'))
      const second = makeMultiNodeDocument(deterministicIdGen('b'))
      second.document.updatedAt = '2031-01-01T00:00:00.000Z'
      await repository.create(first.document)
      await repository.create(second.document)
      const summaries = await repository.list()
      expect(summaries.map((item) => item.saveId)).toEqual([second.document.saveId, first.document.saveId])
      await writeFile(`${dir}/${first.document.saveId}.json`, '{broken', 'utf8')
      await expect(repository.list()).rejects.toMatchObject({ code: 'corrupt', message: expect.stringContaining(first.document.saveId) })
    })
  })
})

describe('无效标签引用不能入库', () => {
  it('越界轴、倒置区间、缺失标签、循环父链、不完整效果与非叶子标签都拒绝写入且文件不变', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const fixture = makeMultiNodeDocument(deterministicIdGen('src'))
      fixture.document.eventLabels.push({ id: 'work', name: '职业', parentId: 'life' })
      fixture.document.eventCatalog[0] = { ...fixture.document.eventCatalog[0]!, labels: ['work'] }
      await repository.create(fixture.document)
      const path = `${dir}/${fixture.document.saveId}.json`
      const before = await readFile(path, 'utf8')
      const mutations: ((document: SaveDocument) => SaveDocument)[] = [
        (d) => ({ ...d, eventCatalog: d.eventCatalog.map((e, i) => (i ? e : { ...e, contextProfile: { ...open(), stage: [0, 11] } })) }),
        (d) => ({ ...d, eventCatalog: d.eventCatalog.map((e, i) => (i ? e : { ...e, outcomeProfile: { ...open(), change: [8, 3] } })) }),
        (d) => ({ ...d, eventCatalog: d.eventCatalog.map((e, i) => (i ? e : { ...e, labels: ['ghost'] })) }),
        (d) => ({ ...d, eventCatalog: d.eventCatalog.map((e, i) => (i ? e : { ...e, labels: ['life'] })) }),
        (d) => ({ ...d, eventLabels: [{ id: 'life', name: '生活', parentId: 'loop' }, { id: 'loop', name: '环', parentId: 'life' }] }),
        (d) => ({ ...d, eventCatalog: d.eventCatalog.map((e, i) => (i ? e : { ...e, effects: {} })) }),
        (d) => ({ ...d, worldVersions: d.worldVersions.map((w, i) => (i ? w : { ...w, summary: '' })) })
      ]
      for (const mutate of mutations) {
        await expect(repository.update(fixture.document.saveId, mutate)).rejects.toBeInstanceOf(ArchiveError)
        expect(await readFile(path, 'utf8')).toBe(before)
      }
    })
  })
})

describe('存档必须满足当前格式', () => {
  it('缺少画像、标签层级与世界摘要的存档被拒绝且不改写文件', async () => {
    await withTempDir(async (dir) => {
      const repository = new SaveRepository(dir)
      const fixture = makeMultiNodeDocument(deterministicIdGen('old'))
      const legacy = JSON.parse(JSON.stringify(fixture.document)) as Record<string, unknown>
      delete legacy.eventLabels
      legacy.worldVersions = (legacy.worldVersions as Record<string, unknown>[]).map(({ summary: _s, ...world }) => world)
      legacy.eventCatalog = (legacy.eventCatalog as Record<string, unknown>[]).map(
        ({ contextProfile: _c, outcomeProfile: _o, labels: _l, effects: _e, ...event }) => event
      )
      const raw = JSON.stringify(legacy)
      await writeFile(`${dir}/${fixture.document.saveId}.json`, raw, 'utf8')
      await expect(repository.read(fixture.document.saveId)).rejects.toBeInstanceOf(ArchiveError)
      expect(await readFile(`${dir}/${fixture.document.saveId}.json`, 'utf8')).toBe(raw)
    })
  })
})

describe('静态工件跨重启保留', () => {
  it('已校验的衍生事件、新标签与世界版本写入后，新仓储实例完整恢复', async () => {
    await withTempDir(async (dir) => {
      const fixture = makeMultiNodeDocument(deterministicIdGen('restart'))
      await new SaveRepository(dir).create(fixture.document)
      const derived = {
        eventId: 'evt-derived',
        text: '老顾客邀请合作',
        conflictKeys: [],
        source: 'derived' as const,
        contextProfile: { ...open(), stage: [5, 7] as [number, number] },
        outcomeProfile: { ...open(), relations: [6, 9] as [number, number] },
        labels: ['market'],
        effects: { intellect: 1 }
      }
      const world = { ...fixture.document.worldVersions[0]!, worldVersionId: 'w-new', text: '新世界全文', summary: '新世界摘要' }
      await new SaveRepository(dir).update(fixture.document.saveId, (document) => ({
        ...document,
        eventLabels: [...document.eventLabels, { id: 'market', name: '集市', parentId: 'life' }],
        eventCatalog: [...document.eventCatalog, derived],
        worldVersions: [...document.worldVersions, world]
      }))
      const restored = await new SaveRepository(dir).read(fixture.document.saveId)
      expect(restored.eventCatalog.find((event) => event.eventId === 'evt-derived')).toEqual(derived)
      expect(restored.eventLabels).toContainEqual({ id: 'market', name: '集市', parentId: 'life' })
      expect(restored.worldVersions.find((item) => item.worldVersionId === 'w-new')).toMatchObject({ text: '新世界全文', summary: '新世界摘要' })
    })
  })
})
