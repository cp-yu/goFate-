import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { createLifeDocument } from '../game/creation.ts'
import { copyLife } from '../game/branches.ts'
import { getSnapshot, recordTitle } from '../game/state.ts'
import { runAdvanceRequest, retryRound, describePending, RoundError, type RoundEnvironment } from '../game/round.ts'
import { cryptoRandomSource } from '../game/random.ts'
import { TypeSafeJev } from '../ai/jev.ts'
import { ChatCompletionsLlm } from '../ai/llm.ts'
import { JevError, LlmError } from '../ai/ports.ts'
import type { JevPort, LlmPort } from '../ai/ports.ts'
import { assertSafeId, requireStringArray, validateBirthConfig } from '../shared/schema.ts'
import type { BranchState, EventDescriptor, EventPools, RestorePointInfo, RuleConfig, SaveDocument } from '../shared/types.ts'
import type { SaveRepository } from '../storage/saves.ts'
import { AuthError, parseCookies, SessionStore, SESSION_COOKIE, WRITE_COOKIE } from './session.ts'
import type { AppConfig } from './config.ts'
import { SseHub } from './sse.ts'
import { worldGenerationPrompt } from '../ai/prompts.ts'
import { previousWorldText } from '../game/world.ts'
import { importEvents, parseEventFile, serializeEventFile } from '../storage/event-files.ts'
import { WorldTaskManager } from '../game/world.ts'
import { AutomationController } from '../game/automation.ts'

export interface AppDeps {
  config: AppConfig
  repository: SaveRepository
  sessions: SessionStore
  rules: RuleConfig
  events: EventDescriptor[]
  eventPools?: EventPools
  idGen?: () => string
  now?: () => Date
  hub?: SseHub
  worldTasks?: WorldTaskManager
  automation?: AutomationController
}

class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function worldTextOf(document: SaveDocument, worldVersionId: string): string {
  return document.worldVersions.find((world) => world.worldVersionId === worldVersionId)?.text ?? ''
}

const unconfiguredJev: JevPort = {
  ask: () => Promise.reject(new JevError('TypeSafe 未配置：无法进行判断'))
}

const unconfiguredLlm: LlmPort = {
  completeJson: () => Promise.reject(new LlmError('LLM 未配置：无法进行内容生成'))
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    throw new HttpError(400, 'invalid_id', '路径包含非法编码')
  }
}

function sendJson(response: ServerResponse, status: number, body: unknown, cookies: string[] = []): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    ...(cookies.length > 0 ? { 'set-cookie': cookies } : {})
  })
  response.end(payload)
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(chunk as Buffer)
    if (chunks.reduce((total, item) => total + item.length, 0) > 1_000_000) {
      throw new HttpError(413, 'too_large', '请求体过大')
    }
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw === '') return {}
  try {
    return JSON.parse(raw)
  } catch {
    throw new HttpError(400, 'invalid_json', '请求体不是合法 JSON')
  }
}

export function createApp(deps: AppDeps): Server {
  const idGen = deps.idGen ?? (() => globalThis.crypto.randomUUID())
  const hub = deps.hub ?? new SseHub()
  const worldTasks = deps.worldTasks ?? new WorldTaskManager(deps.repository as never)
  const automation =
    deps.automation ??
    new AutomationController({
      read: (branchId) => deps.repository.read(branchId),
      environment: (branchId) => roundEnvironment(branchId),
      onCommit: (branchId, result, ownerSession) => afterCommit(branchId, result as SaveDocument, ownerSession),
      onError: (branchId, error) => {
        hub.emit(branchId, 'round-error', { message: error.message })
        hub.emit(branchId, 'auto-state', { enabled: false })
      }
    })

  function credentialsOf(request: IncomingMessage): { sessionId: string | undefined; token: string | undefined } {
    const cookies = parseCookies(request.headers.cookie)
    return { sessionId: cookies[SESSION_COOKIE], token: cookies[WRITE_COOKIE] }
  }

  function requireSession(request: IncomingMessage) {
    const { sessionId, token } = credentialsOf(request)
    return deps.sessions.authenticate(sessionId, token)
  }

  const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json'
}

async function sendStatic(webDist: string, pathname: string, response: ServerResponse): Promise<boolean> {
  const root = resolve(webDist)
  const relative = pathname.replace(/^\/+/, '')
  const candidates = [join(root, relative), join(root, 'index.html')]
  for (const candidate of candidates) {
    const target = resolve(candidate)
    if (!target.startsWith(root + sep)) continue
    try {
      const info = await stat(target)
      if (!info.isFile()) continue
      response.writeHead(200, {
        'content-type': STATIC_TYPES[target.slice(target.lastIndexOf('.'))] ?? 'application/octet-stream',
        'content-length': info.size,
        'cache-control': target.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600'
      })
      createReadStream(target).pipe(response)
      return true
    } catch {
      // 尝试下一个候选路径。
    }
  }
  return false
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const segments = url.pathname.split('/').filter(Boolean).map((segment) => decodeSegment(segment))
    const method = request.method ?? 'GET'

    if (segments[0] === 'api' && (segments[1] === 'saves' || segments[1] === 'branches') && segments.length >= 3) {
      assertSafeId(segments[2], '存档标识')
    }

    if (method === 'POST' && segments[0] === 'api' && segments.length === 2 && segments[1] === 'sessions') {
      const session = deps.sessions.create()
      sendJson(response, 200, { sessionId: session.sessionId }, deps.sessions.setCookies(session))
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'rules' && segments.length === 2) {
      sendJson(response, 200, deps.rules)
      return
    }


    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'saves' && segments.length === 2) {
      sendJson(response, 200, await deps.repository.list())
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'lives' && segments.length === 2) {
      const session = requireSession(request)
      const body = (await readBody(request)) as Record<string, unknown>
      let document: SaveDocument
      if (body.mode === 'seed') {
        throw new HttpError(400, 'invalid_field', '第一版仅支持出生开局，不再接受 Seed 或前置人生切片')
      }
      if (body.mode !== 'birth') {
        throw new HttpError(400, 'invalid_field', '开局方式必须是 birth')
      }
      document = createLifeDocument({
        config: validateBirthConfig(body.config, deps.rules),
        rules: deps.rules,
        events: deps.events,
        idGen,
        now: deps.now,
        worldText: typeof body.worldText === 'string' && body.worldText.trim() !== '' ? body.worldText : undefined
      })
      await deps.repository.create(document)
      deps.sessions.bindBranch(session, document.branchId)
      sendJson(response, 200, {
        branchId: document.branchId,
        saveId: document.saveId,
        title: document.title
      })
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'saves' && segments.length === 4 && segments[3] === 'restore-points') {
      const saveId = assertSafeId(segments[2], '存档 id')
      const document = await deps.repository.read(saveId)
      const points: RestorePointInfo[] = document.nodes.map((node) => ({
        nodeId: node.nodeId,
        gameTimeYears: node.gameTimeYears,
        createdAt: node.record.createdAt,
        ...recordTitle(node.record),
        isCurrent: node.nodeId === document.currentNodeId
      }))
      sendJson(response, 200, points)
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'saves' && segments.length === 4 && segments[3] === 'load') {
      const session = requireSession(request)
      const saveId = assertSafeId(segments[2], '存档 id')
      const body = (await readBody(request)) as { nodeId?: unknown }
      const source = await deps.repository.read(saveId)
      if (session.branchId && session.branchId !== saveId) {
        worldTasks.cancelOwnedBy(session.sessionId, session.branchId)
      }
      const nodeId = body.nodeId === undefined || body.nodeId === null ? undefined : assertSafeId(body.nodeId, '恢复点 id')
      const copy = copyLife({ source, nodeId, idGen, now: deps.now?.() })
      await deps.repository.create(copy)
      deps.sessions.bindBranch(session, copy.branchId)
      sendJson(response, 200, {
        branchId: copy.branchId,
        saveId: copy.saveId,
        derivedFrom: copy.derivedFrom
      })
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'advance') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const { sessionId, token } = credentialsOf(request)
      const session = deps.sessions.assertCanWrite(sessionId, token, branchId)
      const document = await deps.repository.read(branchId)
      if (document.pendingRound) {
        sendJson(response, 409, { error: { code: 'round_pending', message: '同一分支已有进行中的一轮' }, pending: describePending(document) })
        return
      }
      const body = (await readBody(request)) as Record<string, unknown>
      for (const key of Object.keys(body)) {
        if (!['text', 'constraints', 'timespanId', 'totalTimespanId'].includes(key)) {
          throw new HttpError(400, 'invalid_field', `推进请求不接受字段：${key}`)
        }
      }
      const text = typeof body.text === 'string' ? body.text : ''
      if (text.length > 2000) throw new HttpError(400, 'invalid_field', '意图文本过长')
      const constraints = body.constraints === undefined ? [] : requireStringArray(body.constraints, '限制')
      const timespanId = typeof body.timespanId === 'string' ? body.timespanId : ''
      if (!deps.rules.timespans.some((option) => option.id === timespanId)) {
        throw new HttpError(400, 'invalid_field', '未知时间跨度')
      }
      const totalTimespanId = typeof body.totalTimespanId === 'string' ? body.totalTimespanId : timespanId
      if (!deps.rules.timespans.some((option) => option.id === totalTimespanId)) {
        throw new HttpError(400, 'invalid_field', '未知单次推进时间')
      }
      let result: SaveDocument
      try {
        const env = roundEnvironment(branchId)
        env.onCommit = (committed) => afterCommit(branchId, committed, session.sessionId)
        result = await runAdvanceRequest(document, { text, constraints, timespanId, totalTimespanId }, env)
      } catch (error) {
        if ((error as { code?: unknown }).code === 'invalid_field') {
          sendJson(response, 400, { error: { code: 'invalid_field', message: (error as Error).message } })
          return
        }
        if (error instanceof RoundError) {
          const latest = await deps.repository.read(branchId).catch(() => null)
          sendJson(response, 409, {
            error: { code: 'round_error', message: error.message },
            pending: latest?.pendingRound ? describePending(latest) : null
          })
          return
        }
        throw error
      }
      sendJson(response, 200, {
        branchId,
        currentNodeId: result.currentNodeId,
        pending: result.pendingRound ? describePending(result) : null
      })
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'retry') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const { sessionId, token } = credentialsOf(request)
      const session = deps.sessions.assertCanWrite(sessionId, token, branchId)
      const document = await deps.repository.read(branchId)
      if (!document.pendingRound) {
        sendJson(response, 409, { error: { code: 'no_pending', message: '没有待重试的轮次' } })
        return
      }
      let result: SaveDocument
      try {
        result = await retryRound(document, roundEnvironment(branchId))
      } catch (error) {
        if (error instanceof RoundError) {
          const latest = await deps.repository.read(branchId).catch(() => null)
          sendJson(response, 409, {
            error: { code: 'round_error', message: error.message },
            pending: latest?.pendingRound ? describePending(latest) : null
          })
          return
        }
        throw error
      }
      afterCommit(branchId, result, session.sessionId)
      sendJson(response, 200, {
        branchId,
        currentNodeId: result.currentNodeId,
        pending: result.pendingRound ? describePending(result) : null
      })
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'events-export') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const document = await requireDocument(branchId)
      const file = serializeEventFile(document)
      const payload = JSON.stringify(file)
      response.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'content-length': Buffer.byteLength(payload),
        'content-disposition': `attachment; filename="gofate-events-${branchId}.json"`
      })
      response.end(payload)
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'events-import') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const { sessionId, token } = credentialsOf(request)
      deps.sessions.assertCanWrite(sessionId, token, branchId)
      const body = await readBody(request)
      const events = parseEventFile(body)
      const result = await deps.repository.update(branchId, (current) => importEvents(current, events, idGen).document)
      sendJson(response, 200, { branchId, imported: events.length, catalogSize: result.eventCatalog.length })
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'auto') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const { sessionId, token } = credentialsOf(request)
      const session = deps.sessions.assertCanWrite(sessionId, token, branchId)
      const body = (await readBody(request)) as { enabled?: unknown; timespanId?: unknown }
      if (typeof body.enabled !== 'boolean') {
        throw new HttpError(400, 'invalid_field', 'auto 请求必须提供 enabled 布尔值')
      }
      if (body.enabled) {
        const timespanId = typeof body.timespanId === 'string' ? body.timespanId : ''
        if (!deps.rules.timespans.some((option) => option.id === timespanId)) {
          throw new HttpError(400, 'invalid_field', 'auto 请求必须提供合法的 timespanId（玩家所选颗粒度）')
        }
        automation.bindBranch(branchId, timespanId)
        automation.start(branchId, session.sessionId)
        hub.emit(branchId, 'auto-state', { enabled: true, timespanId })
      } else {
        automation.stop(branchId)
        hub.emit(branchId, 'auto-state', { enabled: false })
      }
      sendJson(response, 200, { branchId, autoEnabled: automation.isEnabled(branchId) })
      return
    }

    if (method === 'POST' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'wait') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const body = (await readBody(request)) as { timeoutMs?: unknown }
      const timeoutMs = typeof body.timeoutMs === 'number' ? Math.min(30_000, Math.max(0, body.timeoutMs)) : 5000
      const ready = await worldTasks.waitReady(branchId, timeoutMs)
      sendJson(response, 200, { branchId, ready, generating: worldTasks.generatingCount(branchId) })
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'events') {
      const branchId = assertSafeId(segments[2], '副本 id')
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive'
      })
      response.write(`event: hello\ndata: ${JSON.stringify({ branchId })}\n\n`)
      const unsubscribe = hub.subscribe(branchId, (event) => {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify({ ...event, data: undefined, ...event.data })}\n\n`)
      })
      request.on('close', () => {
        unsubscribe()
        automation.stop(branchId)
      })
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'state') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const document = await requireDocument(branchId)
      const snapshot = getSnapshot(document)
      const state: BranchState = {
        saveId: document.saveId,
        branchId: document.branchId,
        currentNodeId: document.currentNodeId,
        gameTimeYears: snapshot.protagonist.age,
        snapshot,
        currentWorldText: currentWorldText(document),
        pending: document.pendingRound ? { phase: document.pendingRound.phase, error: document.pendingRound.error } : null
      }
      sendJson(response, 200, state)
      return
    }

    if (method === 'GET' && segments[0] === 'api' && segments[1] === 'branches' && segments.length === 4 && segments[3] === 'history') {
      const branchId = assertSafeId(segments[2], '副本 id')
      const document = await requireDocument(branchId)
      sendJson(
        response,
        200,
        document.nodes.map((node) => ({
          nodeId: node.nodeId,
          gameTimeYears: node.gameTimeYears,
          ...recordTitle(node.record),
          isCurrent: node.nodeId === document.currentNodeId
        }))
      )
      return
    }

    if (method === 'GET' && segments[0] !== 'api') {
      if (await sendStatic(deps.config.webDist, url.pathname, response)) return
      throw new HttpError(404, 'not_found', '页面不存在')
    }

    throw new HttpError(404, 'not_found', '未知接口')
  }

  function afterCommit(branchId: string, result: SaveDocument, ownerSession: string): void {
    if (result.pendingRound !== null) return
    const node = result.nodes.find((item) => item.nodeId === result.currentNodeId)
    const parentNode = node?.parentNodeId ? result.nodes.find((item) => item.nodeId === node!.parentNodeId) : undefined
    if (node && parentNode && node.worldVersionId !== parentNode.worldVersionId) {
      hub.emit(branchId, 'world-entered', { worldVersionId: node.worldVersionId })
    } else if (node) {
      hub.emit(branchId, 'round-committed', { nodeId: node.nodeId })
    }
    if (!deps.config.llm) return
    const committedRecord = node?.record
    if (committedRecord?.kind !== 'round' || committedRecord.needsWorldGeneration !== true) return
    const taskId = globalThis.crypto.randomUUID()
    hub.emit(branchId, 'world-generating', { taskId })
    const sourceSummary = node ? recordTitle(node.record).summary : ''
    const previousWorld = previousWorldText(result, node?.nodeId)
    void worldTasks
      .trigger(taskId, {
        branchId,
        sourceNodeId: result.currentNodeId,
        ownerSession,
        generate: async () => {
          const prompt = worldGenerationPrompt({ previousWorld, sourceSummary })
          const raw = await new ChatCompletionsLlm(deps.config.llm!).completeJson(prompt.system, prompt.user)
          const text = (raw as { text?: unknown }).text
          if (typeof text !== 'string' || text.trim() === '') {
            throw new LlmError('世界生成缺少文本')
          }
          return { text }
        }
      })
      .then(() => {
        const status = worldTasks.list(branchId).find((task) => task.taskId === taskId)
        if (status?.status === 'ready') {
          hub.emit(branchId, 'world-ready', { taskId })
        }
      })
  }

  function roundEnvironment(branchId: string): RoundEnvironment {
    const persist = (mutator: (document: SaveDocument) => SaveDocument) => deps.repository.update(branchId, mutator)
    return {
      rules: deps.rules,
      eventPools: deps.eventPools,
      progress: (progress) => hub.emit(branchId, 'round-progress', { ...progress }),
      jev: deps.config.typeSafeApi ? new TypeSafeJev(deps.config.typeSafeApi) : unconfiguredJev,
      llm: deps.config.llm ? new ChatCompletionsLlm(deps.config.llm) : unconfiguredLlm,
      random: cryptoRandomSource(),
      idGen: () => globalThis.crypto.randomUUID(),
      now: () => new Date(),
      persist
    }
  }

  async function requireDocument(branchId: string): Promise<SaveDocument> {
    const document = await deps.repository.read(branchId)
    if (document.branchId !== branchId) {
      throw new HttpError(404, 'not_found', '副本不存在')
    }
    return document
  }

  function currentWorldText(document: SaveDocument): string {
    const currentNode = document.nodes.find((node) => node.nodeId === document.currentNodeId)
    const worldVersionId = currentNode?.worldVersionId ?? ''
    return worldTextOf(document, worldVersionId)
  }

  return createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: { code: error.code, message: error.message } })
        return
      }
      if (error instanceof AuthError) {
        sendJson(response, 403, { error: { code: 'forbidden', message: error.message } })
        return
      }
      if (error instanceof Error && error.name === 'NotFoundError') {
        sendJson(response, 404, { error: { code: 'not_found', message: error.message } })
        return
      }
      if (error instanceof Error && 'code' in error) {
        const code = (error as { code: string }).code
        const status = code === 'conflict' ? 409 : 400
        sendJson(response, status, { error: { code, message: error.message } })
        return
      }
      if (error instanceof JevError || error instanceof LlmError) {
        sendJson(response, 503, { error: { code: 'provider_error', message: error.message } })
        return
      }
      sendJson(response, 500, { error: { code: 'internal', message: '服务内部错误' } })
    })
  })
}
