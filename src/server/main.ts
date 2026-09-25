import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { SaveRepository } from '../storage/saves.ts'
import { validateBuffDefinition, validateEventDescriptor, validateEventPools, validateRuleConfig } from '../shared/schema.ts'
import type { EventDescriptor, RuleConfig } from '../shared/types.ts'
import { loadConfig, readDotEnv } from './config.ts'
import { createApp } from './app.ts'
import { SessionStore } from './session.ts'

async function main(): Promise<void> {
  const config = loadConfig({ ...readDotEnv(), ...process.env })
  const rules = validateRuleConfig(JSON.parse(await readFile(join(config.dataDir, 'sample-rules.json'), 'utf8')))
  const events: EventDescriptor[] = (
    JSON.parse(await readFile(join(config.dataDir, 'sample-events.json'), 'utf8')) as unknown[]
  ).map((event) => validateEventDescriptor(event))
  const remakeEvents: EventDescriptor[] = (
    JSON.parse(await readFile(join(config.dataDir, 'remake-events.json'), 'utf8')) as unknown[]
  ).map((event) => validateEventDescriptor(event))
  const remakeBuffs = (
    JSON.parse(await readFile(join(config.dataDir, 'remake-buffs.json'), 'utf8')) as unknown[]
  ).map((buff) => validateBuffDefinition(buff, rules))
  const mergedRules = { ...rules, buffs: [...rules.buffs, ...remakeBuffs] }
  const catalog = [...events, ...remakeEvents]
  const catalogIds = new Set(catalog.map((event) => event.eventId))
  const eventPools = validateEventPools(
    JSON.parse(await readFile(join(config.dataDir, 'remake-event-pools.json'), 'utf8')),
    catalogIds
  )
  // 样例事件不属于 remake 年龄池：并入两个池以保持可召回，最终由 Jev 前提判断筛选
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
    rules: mergedRules,
    events: catalog,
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
