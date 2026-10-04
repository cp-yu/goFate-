import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { rm, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { loadConfig } from '../src/server/config.ts'
import { createApp } from '../src/server/app.ts'
import { SessionStore } from '../src/server/session.ts'
import { SaveRepository } from '../src/storage/saves.ts'
import { createLifeDocument } from '../src/game/creation.ts'
import { validateBirthConfig, validateEventDescriptor, validateRuleConfig } from '../src/shared/schema.ts'
import type { SaveDocument } from '../src/shared/types.ts'
import type { EventProfileFile } from '../src/storage/event-files.ts'

const port = 4173

interface FakeControl {
  noul: number
  failNextNarration: boolean
  adoptWorldNext: boolean
  delayWorldMs: number
  delayJevMs: number
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  })
}

function readBody(request: import('node:http').IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk as Buffer))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  })
}

async function startFakeAi(): Promise<{ control: FakeControl; typesafeUrl: string; llmUrl: string; close: () => Promise<void> }> {
  const control: FakeControl = { noul: 1, failNextNarration: false, adoptWorldNext: false, delayWorldMs: 0, delayJevMs: 0 }

  const typesafe: Server = createServer((request, response) => {
    void readBody(request).then((raw) => {
      const body = JSON.parse(raw || '{}')
      const answers: Record<string, unknown> = {}
      for (const [id, question] of Object.entries(body.questions as Record<string, { type: string; criteria?: unknown }>)) {
        if (id === 'success') {
          answers[id] = { type: 'noul', noul: control.noul }
          control.noul = 1
        } else if (id === 'needsDerivedEvents') {
          answers[id] = { type: 'noul', noul: 0 }
        } else if (id === 'needsWorldGeneration') {
          answers[id] = { type: 'noul', noul: 1 }
        } else if (question.type === 'noul') {
          answers[id] = { type: 'noul', noul: 1 }
        } else if (question.type === 'score') {
          const levels = Array.isArray(question.criteria) ? question.criteria.length : 2
          const probabilities: Record<string, number> = {}
          for (let index = 0; index < levels; index += 1) probabilities[String(index)] = index === levels - 3 ? 1 : 0
          answers[id] = {
            type: 'score',
            score: Math.max(0, levels - 3),
            legend: {},
            probabilities,
            confidence: 0.9
          }
        } else if (id === 'world') {
          const optionIds = Object.keys((question.criteria as Record<string, unknown>) ?? {})
          const choice = control.adoptWorldNext ? optionIds.find((key) => key !== 'stay') ?? 'stay' : 'stay'
          if (control.adoptWorldNext) control.adoptWorldNext = false
          const probabilities: Record<string, number> = { [choice]: 1 }
          for (const optionId of optionIds) if (optionId !== choice) probabilities[optionId] = 0
          answers[id] = { type: 'choice', choice, probabilities, confidence: 0.9 }
        } else if (question.type === 'choice') {
          const optionIds = Object.keys((question.criteria as Record<string, unknown>) ?? {})
          const probabilities: Record<string, number> = {}
          for (const optionId of optionIds) probabilities[optionId] = 1 / Math.max(1, optionIds.length)
          const choice = id === 'pick.autonomous' && optionIds.includes('no_event') ? 'no_event' : optionIds[0] ?? ''
          answers[id] = { type: 'choice', choice, probabilities, confidence: 0.8 }
        } else {
          answers[id] = { type: 'noul', noul: 1 }
        }
      }
      const respond = () => {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ model: 'jev-fake', answers, usage: { input_tokens: 1, output_tokens: 1 } }))
      }
      if (control.delayJevMs > 0) {
        const delay = control.delayJevMs
        control.delayJevMs = 0
        setTimeout(respond, delay)
      } else {
        respond()
      }
    })
  })

  const llm: Server = createServer((request, response) => {
    void readBody(request).then((raw) => {
      const body = JSON.parse(raw || '{}')
      const user = String(body.messages?.[1]?.content ?? '{}')
      if (user.includes('worldGeneration')) {
        const delay = control.delayWorldMs
        control.delayWorldMs = 0
        void (async () => {
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ text: '生成的全新世界：浮空群岛与商路', summary: '浮空群岛与商路' }) } }] }))
        })()
        return
      }
      if (control.failNextNarration) {
        control.failNextNarration = false
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'fake narration failure' } }))
        return
      }
      const open = { stage: null, capability: null, resources: null, relations: null, pressure: null, change: null }
      const derivedEvent = {
        text: '有人来打听你的计划',
        conflictKeys: ['social'],
        relatedCharacters: [],
        cause: '你的行动被旁人注意到',
        conditions: ['计划仍在进行'],
        contextProfile: { ...open, stage: [5, 8] },
        outcomeProfile: { ...open, relations: [4, 8] },
        labels: ['social-friends'],
        effects: { intellect: 0, physique: 0, wealth: 0, charm: 0, joy: 1 }
      }
      let content: string
      if (JSON.parse(user).generateCurrentEvent === true) {
        content = JSON.stringify({
          currentEvent: { text: '即兴情境：你把想法付诸行动。', conflictKeys: [] },
          narrative: '这段时间的生活按你的想法展开了。',
          effects: [{ category: 'fact', description: '有人注意到了你的行动' }],
          derivedEvents: JSON.parse(user).generateDerivedEvents === true ? [derivedEvent] : [],
          newNpcs: []
        })
      } else {
        content = JSON.stringify({
          currentEvent: null,
          narrative: '这段时间的生活按你的想法展开了。',
          effects: [{ category: 'fact', description: '有人注意到了你的行动' }],
          derivedEvents: JSON.parse(user).generateDerivedEvents === true ? [derivedEvent] : [],
          newNpcs: []
        })
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
  })

  const controlServer: Server = createServer((request, response) => {
    void readBody(request).then((raw) => {
      const body = JSON.parse(raw || '{}')
      if (typeof body.noul === 'number') control.noul = body.noul
      if (typeof body.failNextNarration === 'boolean') control.failNextNarration = body.failNextNarration
      if (typeof body.adoptWorldNext === 'boolean') control.adoptWorldNext = body.adoptWorldNext
      if (typeof body.delayWorldMs === 'number') control.delayWorldMs = body.delayWorldMs
      if (typeof body.delayJevMs === 'number') control.delayJevMs = body.delayJevMs
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(control))
    })
  })

  const [typesafePort, llmPort] = await Promise.all([listen(typesafe), listen(llm)])
  await new Promise<void>((resolve) => controlServer.listen(4174, '127.0.0.1', resolve))
  return {
    control,
    typesafeUrl: `http://127.0.0.1:${typesafePort}/v1/systemone`,
    llmUrl: `http://127.0.0.1:${llmPort}/chat/completions`,
    close: async () => {
      await Promise.all([
        new Promise<void>((resolve) => typesafe.close(() => resolve())),
        new Promise<void>((resolve) => llm.close(() => resolve())),
        new Promise<void>((resolve) => controlServer.close(() => resolve()))
      ])
    }
  }
}

async function main(): Promise<void> {
  const e2eRoot = join(process.cwd(), '.tmp', 'e2e')
  await rm(e2eRoot, { recursive: true, force: true })
  const saveDir = join(e2eRoot, 'saves')
  await mkdir(saveDir, { recursive: true })

  const fake = await startFakeAi()
  process.env.SAVE_DIR = saveDir
  process.env.TYPE_SAFE_API_URL = fake.typesafeUrl
  process.env.TYPE_SAFE_API_MODEL = 'jev-fake'
  process.env.TYPE_SAFE_API_KEY = 'e2e-fake-key'
  process.env.LLM_BASE_URL = fake.llmUrl
  process.env.LLM_MODEL = 'llm-fake'
  process.env.LLM_API_KEY = 'e2e-fake-key'
  const config = loadConfig({ ...process.env, PORT: String(port), HOST: '127.0.0.1' })
  const rules = validateRuleConfig(JSON.parse(await readFile(join(config.dataDir, 'sample-rules.json'), 'utf8')))
  const birth = validateBirthConfig(
    { kind: 'birth', name: '林晚', gender: '女', personality: '好奇', buffs: ['lucky'], desire: 40 },
    rules
  )
  const events = (
    JSON.parse(await readFile(join(config.dataDir, 'sample-events.json'), 'utf8')) as unknown[]
  ).map((event) => validateEventDescriptor(event))
  const labels = (JSON.parse(await readFile(join(config.dataDir, 'event-profiles.json'), 'utf8')) as EventProfileFile).labels

  const repository = new SaveRepository(saveDir)
  await repository.init()
  const source = createLifeDocument({ config: birth, rules, events, labels, idGen: () => randomUUID() })
  const current = source.nodes[0]!
  // e2e 需要 24 岁成年语境：直接把出生快照提升到介入期
  current.gameTimeYears = 24
  current.snapshot.protagonist.age = 24
  const nextSnapshot = JSON.parse(JSON.stringify(current.snapshot)) as typeof current.snapshot
  nextSnapshot.history.push({ gameTimeYears: 26, text: '编辑的第一本书出版了' })
  nextSnapshot.declarations.push({ text: '把第一本书写完，但不接商业稿', madeAtGameTimeYears: 24 })
  nextSnapshot.protagonist = { ...nextSnapshot.protagonist, age: 26 }
  source.nodes.push({
    nodeId: randomUUID(),
    parentNodeId: current.nodeId,
    gameTimeYears: 26,
    worldVersionId: current.worldVersionId,
    snapshot: nextSnapshot,
    record: {
      kind: 'creation',
      origin: 'birth',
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
    events,
    labels
  })
  server.listen(port, '127.0.0.1', () => {
    console.log(`e2e 服务已启动：http://127.0.0.1:${port}`)
  })
}

main().catch((error: unknown) => {
  console.error('e2e 服务启动失败：', error)
  process.exit(1)
})
