import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { SaveRepository } from '../storage/saves.ts'
import { validateBuffDefinition, validateEventDescriptor, validateRuleConfig, validateSeedConfig } from '../shared/schema.ts'
import type { EventDescriptor, RuleConfig, SeedConfig } from '../shared/types.ts'
import { loadConfig, readDotEnv } from './config.ts'
import { createApp } from './app.ts'
import { SessionStore } from './session.ts'

async function loadSeedOptions(dataDir: string): Promise<{ seedId: string; seed: SeedConfig }[]> {
  const entries = await readdir(dataDir).catch(() => [] as string[])
  const options: { seedId: string; seed: SeedConfig }[] = []
  const rules: RuleConfig = validateRuleConfig(JSON.parse(await readFile(join(dataDir, 'sample-rules.json'), 'utf8')))
  for (const entry of entries) {
    if (!entry.startsWith('sample-seed') || !entry.endsWith('.json')) continue
    const raw = JSON.parse(await readFile(join(dataDir, entry), 'utf8'))
    options.push({ seedId: entry.replace(/\.json$/, ''), seed: validateSeedConfig(raw, rules) })
  }
  return options
}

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
  const seeds = await loadSeedOptions(config.dataDir)
  const repository = new SaveRepository(config.saveDir)
  await repository.init()

  const server = createApp({ config, repository, sessions: new SessionStore(), rules: mergedRules, seeds, events })
  server.listen(config.port, config.host, () => {
    console.log(`goFate! 服务已启动：http://${config.host}:${config.port}`)
  })
}

main().catch((error: unknown) => {
  console.error('服务启动失败：', error)
  process.exit(1)
})
