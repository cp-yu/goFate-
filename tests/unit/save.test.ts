import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CorruptError, NotFoundError, createLifeStore, type Stored } from '../../src/foundation/save.ts'

interface Doc extends Stored {
  note: string
}

const doc = (note: string, id = 'a'.repeat(24)): Doc => ({ version: 1, id, note })
const fresh = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gofate-save-'))
  return { dir, store: createLifeStore<Doc>(dir, 1) }
}

describe('人生存档', () => {
  it('重新读取得到与写入一致的记录；同一 ID 不能重复创建', async () => {
    const { store } = await fresh()
    await store.create(doc('第一版'))
    await store.put(doc('第二版'))
    expect(await store.get('a'.repeat(24))).toEqual(doc('第二版'))
    await expect(store.create(doc('覆盖'))).rejects.toThrow()
    expect(await store.get('a'.repeat(24))).toEqual(doc('第二版'))
  })

  it('写入失败时不报告成功，旧的完整记录仍可读取', async () => {
    if (process.getuid?.() === 0) return
    const { dir, store } = await fresh()
    await store.create(doc('旧'))
    await chmod(dir, 0o555)
    try {
      await expect(store.put(doc('新'))).rejects.toThrow()
    } finally {
      await chmod(dir, 0o755)
    }
    expect(await store.get('a'.repeat(24))).toEqual(doc('旧'))
  })

  it('不存在的 ID 报未找到；损坏或格式版本未知的文件明确报错且不被改写', async () => {
    const { dir, store } = await fresh()
    await expect(store.get('b'.repeat(24))).rejects.toBeInstanceOf(NotFoundError)
    await expect(store.get('../etc/passwd')).rejects.toBeInstanceOf(NotFoundError)
    await writeFile(join(dir, `${'c'.repeat(24)}.json`), '{坏掉了')
    await expect(store.get('c'.repeat(24))).rejects.toBeInstanceOf(CorruptError)
    await writeFile(join(dir, `${'d'.repeat(24)}.json`), JSON.stringify({ version: 99, id: 'd'.repeat(24) }))
    await expect(store.get('d'.repeat(24))).rejects.toBeInstanceOf(CorruptError)
    expect(await readFile(join(dir, `${'c'.repeat(24)}.json`), 'utf8')).toBe('{坏掉了')
  })
})
