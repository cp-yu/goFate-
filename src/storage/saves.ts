import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { validateSaveDocument } from '../shared/schema.ts'
import type { SaveDocument, SaveSummary } from '../shared/types.ts'

export class ArchiveError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
    this.name = 'ArchiveError'
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotFoundError'
  }
}

export interface AtomicWriteDeps {
  writeFile: typeof writeFile
  rename: typeof rename
}

function randomSuffix(): string {
  return randomBytes(8).toString('hex')
}

export class SaveRepository {
  private readonly saveDir: string
  private readonly deps: AtomicWriteDeps
  private readonly locks = new Map<string, Promise<unknown>>()

  constructor(saveDir: string, deps: AtomicWriteDeps = { writeFile, rename }) {
    this.saveDir = saveDir
    this.deps = deps
  }

  private filePath(saveId: unknown): string {
    if (typeof saveId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(saveId)) {
      throw new ArchiveError('invalid_id', `存档标识不合法：${String(saveId)}`)
    }
    const base = resolve(this.saveDir)
    const target = resolve(base, `${saveId}.json`)
    if (!target.startsWith(base + '/')) {
      throw new ArchiveError('invalid_id', '存档路径越出存档目录')
    }
    return target
  }

  async init(): Promise<void> {
    await mkdir(this.saveDir, { recursive: true })
  }

  async list(): Promise<SaveSummary[]> {
    const entries = await readdir(this.saveDir)
    const saveIds = entries.filter((entry) => entry.endsWith('.json')).map((entry) => entry.slice(0, -'.json'.length))
    // 并发读取全部存档并逐个完整校验；失败时按目录顺序抛出首个错误
    const settled = await Promise.allSettled(saveIds.map((saveId) => this.read(saveId)))
    const documents = settled.map((result, index) => {
      if (result.status === 'rejected') throw result.reason
      return [saveIds[index]!, result.value] as const
    })
    const summaries = documents.map(([saveId, document]) => {
      const currentNode = document.nodes.find((node) => node.nodeId === document.currentNodeId)
      return {
        saveId: document.saveId,
        title: document.title,
        updatedAt: document.updatedAt,
        currentNodeId: document.currentNodeId,
        nodeCount: document.nodes.length,
        startNodeId: document.nodes[0]?.nodeId ?? '',
        currentAge: currentNode?.snapshot.protagonist.age ?? 0,
        derivedFrom: document.derivedFrom
      }
    })
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return summaries
  }

  async read(saveId: string): Promise<SaveDocument> {
    const path = this.filePath(saveId)
    let raw: string
    try {
      raw = await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundError(`存档 ${saveId} 不存在`)
      }
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new ArchiveError('corrupt', `存档 ${saveId} 不是完整 JSON`)
    }
    try {
      return validateSaveDocument(parsed)
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        throw new ArchiveError((error as { code: string }).code, `存档 ${saveId} 无法解释：${error.message}`)
      }
      throw error
    }
  }

  async create(document: SaveDocument): Promise<void> {
    const path = this.filePath(document.saveId)
    let existing: string | null = null
    try {
      existing = await readFile(path, 'utf8')
    } catch {
      existing = null
    }
    if (existing !== null) {
      throw new ArchiveError('conflict', `存档 ${document.saveId} 已存在`)
    }
    await this.writeAtomic(path, document)
  }

  async update(saveId: string, updater: (document: SaveDocument) => SaveDocument): Promise<SaveDocument> {
    const previous = this.locks.get(saveId) ?? Promise.resolve()
    const run = previous.catch(() => undefined).then(() => this.updateNow(saveId, updater))
    this.locks.set(
      saveId,
      run.catch(() => undefined)
    )
    return run
  }

  private async updateNow(saveId: string, updater: (document: SaveDocument) => SaveDocument): Promise<SaveDocument> {
    const document = await this.read(saveId)
    const updated = updater(document)
    if (updated.saveId !== saveId) {
      throw new ArchiveError('invalid_id', '更新不能改变存档标识')
    }
    const path = this.filePath(saveId)
    await this.writeAtomic(path, updated)
    return updated
  }

  private async writeAtomic(path: string, document: SaveDocument): Promise<void> {
    try {
      validateSaveDocument(document)
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? (error as { code: string }).code : 'invalid_field'
      throw new ArchiveError(code, `存档内容未通过校验，原存档未变更：${String(error instanceof Error ? error.message : error)}`)
    }
    const tmpPath = `${path}.${randomSuffix()}.tmp`
    const payload = JSON.stringify(document, null, 2)
    try {
      await this.deps.writeFile(tmpPath, payload, 'utf8')
      await this.deps.rename(tmpPath, path)
    } catch (error) {
      throw new ArchiveError('persist_failed', `存档写入失败，原存档未变更：${String(error)}`)
    } finally {
      await rm(tmpPath, { force: true })
    }
  }
}

