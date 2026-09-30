import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { SaveRepository } from '../storage/saves.ts'
import { validateEventDescriptor, validateEventPools, validateRuleConfig } from '../shared/schema.ts'
import { loadStaticCatalog } from '../storage/event-files.ts'
import { loadConfig, readDotEnv } from './config.ts'
import { createApp } from './app.ts'
import { SessionStore } from './session.ts'

async function main(): Promise<void> {
  const config = loadConfig({ ...readDotEnv(), ...process.env })
  const rules = validateRuleConfig(JSON.parse(await readFile(join(config.dataDir, 'sample-rules.json'), 'utf8')))
  const { labels, sampleEvents: events, remakeEvents } = await loadStaticCatalog(
    config.dataDir,
    rules.dimensions.map((dimension) => dimension.id)
  )
  for (const event of [...events, ...remakeEvents]) validateEventDescriptor(event)
  const catalog = [...events, ...remakeEvents]
  const catalogIds = new Set(catalog.map((event) => event.eventId))
  const eventPools = validateEventPools(
    JSON.parse(await readFile(join(config.dataDir, 'remake-event-pools.json'), 'utf8')),
    catalogIds
  )
  // 样例事件不属于 remake 年龄池：并入两个池以保持可召回，最终由画像召回与第二轮 Jev 裁决
  for (const event of events) {
    eventPools['child-observation'].push(event.eventId)
    eventPools.intervention.push(event.eventId)
  }
  const repository = new SaveRepository(config.saveDir)
  await repository.init()

  const server = createApp({
    config,
    repository,
    sessions: new SessionStore(),
    rules,
    events: catalog,
    labels,
    eventPools
  })
  server.listen(config.port, config.host, () => {
    console.log(`goFate! 服务已启动：http://${config.host}:${config.port}`)
  })
}

main().catch((error: unknown) => {
  console.error('服务启动失败：', error)
  process.exit(1)
})
