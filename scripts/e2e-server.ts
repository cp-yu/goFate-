import { rm, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { loadConfig } from '../src/server/config.ts'
import { createApp } from '../src/server/app.ts'
import { SessionStore } from '../src/server/session.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import { validateEventDescriptor, validateRuleConfig, validateSeedConfig } from '../src/shared/schema.ts'
import type { SaveDocument } from '../src/shared/types.ts'

const port = 4173

async function main(): Promise<void> {
  const e2eRoot = join(process.cwd(), '.tmp', 'e2e')
  await rm(e2eRoot, { recursive: true, force: true })
  const saveDir = join(e2eRoot, 'saves')
  await mkdir(saveDir, { recursive: true })

  process.env.SAVE_DIR = saveDir
  const config = loadConfig({ ...process.env, PORT: String(port), HOST: '127.0.0.1' })
  const rules = validateRuleConfig(JSON.parse(await readFile(join(config.dataDir, 'sample-rules.json'), 'utf8')))
  const rawSeed = JSON.parse(await readFile(join(config.dataDir, 'sample-seed.json'), 'utf8'))
  const seed = validateSeedConfig(rawSeed, rules)
  const events = (
    JSON.parse(await readFile(join(config.dataDir, 'sample-events.json'), 'utf8')) as unknown[]
  ).map((event) => validateEventDescriptor(event))

  const repository = new SaveRepository(saveDir)
  await repository.init()
  const source = createLifeDocument({ config: seed, rules, events, idGen: () => randomUUID() })
  // 为载入入口提供第二个恢复点：以同一份快照推进两年的演示历史。
  const current = source.nodes[0]!
  const nextSnapshot = JSON.parse(JSON.stringify(current.snapshot)) as typeof current.snapshot
  nextSnapshot.history.push({ gameTimeYears: 2, text: '编辑的第一本书出版了' })
  nextSnapshot.protagonist = { ...nextSnapshot.protagonist, age: current.snapshot.protagonist.age + 2 }
  source.nodes.push({
    nodeId: randomUUID(),
    parentNodeId: current.nodeId,
    gameTimeYears: current.gameTimeYears + 2,
    worldVersionId: current.worldVersionId,
    snapshot: nextSnapshot,
    record: {
      kind: 'creation',
      origin: 'seed',
      createdAt: new Date().toISOString(),
      summary: '第一本书出版，工作上了正轨'
    }
  })
  source.currentNodeId = source.nodes[1]!.nodeId
  await repository.create(source as SaveDocument)

  const server = createApp({
    config,
    repository,
    sessions: new SessionStore(),
    rules,
    seeds: [{ seedId: 'sample-seed', seed }],
    events
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`e2e 服务已启动：http://127.0.0.1:${port}`)
  })
}

main().catch((error: unknown) => {
  console.error('e2e 服务启动失败：', error)
  process.exit(1)
})
