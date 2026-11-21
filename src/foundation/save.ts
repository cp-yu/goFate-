// 人生存档：每局一个 JSON 文件，整轮原子写入。
import { link, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export class NotFoundError extends Error {
  constructor(id: string) {
    super(`没有找到这局人生：${id}`)
    this.name = 'NotFoundError'
  }
}

export class CorruptError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CorruptError'
  }
}

export interface Stored {
  version: number
  id: string
}

export interface LifeStore<T extends Stored> {
  /** 新建；同一 ID 已存在时报错，不覆盖。 */
  create(record: T): Promise<void>
  get(id: string): Promise<T>
  /** 整份记录原子替换：写入成功之前，旧的完整记录始终可读。 */
  put(record: T): Promise<void>
}

const ID_PATTERN = /^[a-f0-9]{16,64}$/

export function createLifeStore<T extends Stored>(dir: string, version: number): LifeStore<T> {
  const fileOf = (id: string) => {
    if (!ID_PATTERN.test(id)) throw new NotFoundError(id)
    return join(dir, `${id}.json`)
  }
  const write = async (record: T, exclusive: boolean) => {
    const file = fileOf(record.id)
    await mkdir(dir, { recursive: true })
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`
    await writeFile(temp, JSON.stringify(record))
    if (exclusive) {
      try {
        await link(temp, file)
      } finally {
        await unlink(temp)
      }
    } else {
      await rename(temp, file)
    }
  }
  return {
    create: (record) => write(record, true),
    put: (record) => write(record, false),
    async get(id) {
      const file = fileOf(id)
      let text: string
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundError(id)
        throw error
      }
      let record: T
      try {
        record = JSON.parse(text) as T
      } catch {
        throw new CorruptError(`存档文件已损坏：${id}`)
      }
      if (record.version !== version || record.id !== id) throw new CorruptError(`存档格式版本未知：${id}`)
      return record
    }
  }
}
