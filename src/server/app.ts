// HTTP 接口：开局、读取人生、逐年推进（SSE 流式）、人生总结，以及网页静态文件。
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { CallFailedError } from '../foundation/failure.ts'
import { CorruptError, NotFoundError, OutdatedError, type LifeStore } from '../foundation/save.ts'
import { advanceLife, checkAdvance, type Deps } from '../gameplay/advance.ts'
import { createLife, newSeed, offerFor, resolveTalents } from '../gameplay/creation.ts'
import { RejectError } from '../gameplay/errors.ts'
import type { LifeRecord } from '../gameplay/model.ts'
import { POOL_WAIT_MS, withPool } from '../gameplay/pool.ts'
import { PoolFormatError, writePoolEvents } from '../gameplay/story.ts'
import { writeSummary } from '../gameplay/summary.ts'
import { lifeView } from '../gameplay/view.ts'
import type { CreateInput, StreamEvent } from '../shared/types.ts'

export interface AppDeps extends Deps {
  store: LifeStore<LifeRecord>
  /** 浏览器构建产物目录；不提供则只服务 /api */
  webDist?: string
  /** 下一轮开始前最多等待后台剧情池生成多久，默认 15 秒（测试里可以调短） */
  poolWaitMs?: number
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > 64 * 1024) throw new RejectError('请求内容过大', 413)
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>
  } catch {
    // 落到下面统一报错
  }
  throw new RejectError('请求内容不是有效的 JSON 对象')
}

function fail(res: ServerResponse, error: unknown): void {
  if (res.headersSent) return
  if (error instanceof RejectError) return sendJson(res, error.status, { error: error.message })
  if (error instanceof NotFoundError) return sendJson(res, 404, { error: error.message })
  if (error instanceof OutdatedError) return sendJson(res, 410, { error: error.message })
  if (error instanceof CorruptError) return sendJson(res, 500, { error: error.message })
  console.error(error)
  sendJson(res, 500, { error: '服务出错，请稍后重试' })
}

function errorMessage(error: unknown): string {
  if (error instanceof CallFailedError) return error.attempts > 1 ? `${error.message}（已自动重试 ${error.attempts - 1} 次），请重试` : `${error.message}，请重试`
  if (error instanceof RejectError || error instanceof NotFoundError || error instanceof CorruptError || error instanceof OutdatedError) return error.message
  console.error(error)
  return '服务出错，请稍后重试'
}

function openStream(res: ServerResponse) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' })
  return {
    send(event: StreamEvent) {
      // 页面关闭后写入会失败，忽略：服务端仍会把这一轮做完并保存
      if (!res.writableEnded && !res.destroyed) res.write(`data: ${JSON.stringify(event)}\n\n`)
    },
    end() {
      if (!res.writableEnded) res.end()
    }
  }
}

export function createApp(deps: AppDeps): Server {
  const { catalog, store } = deps
  const busy = new Set<string>()
  /** 每局最多一个后台剧情池生成任务 */
  const pools = new Map<string, { done: Promise<void>; abort: AbortController }>()

  /** 提交这一轮之后在后台写一批剧情池事件：失败、被放弃或这局已经往前走了，结果都丢弃，不影响游戏。 */
  function startPool(life: LifeRecord): void {
    const abort = new AbortController()
    const cancelled = new Promise<never>((_, reject) => abort.signal.addEventListener('abort', () => reject(new CallFailedError('已取消', 1))))
    cancelled.catch(() => undefined)
    const done = (async () => {
      try {
        const events = await Promise.race([writePoolEvents(deps, life, abort.signal), cancelled])
        const fresh = await store.get(life.id)
        if (fresh.history.length === life.history.length) await store.put(withPool(fresh, events))
      } catch (error) {
        if (!(error instanceof CallFailedError || error instanceof PoolFormatError)) console.error(error)
      }
    })()
    pools.set(life.id, { done, abort })
  }

  /** 下一轮开始前等待进行中的剧情池生成，最多 poolWaitMs；超时就放弃它。返回是否等过。 */
  async function settlePool(id: string): Promise<boolean> {
    const job = pools.get(id)
    if (!job) return false
    const timer = setTimeout(() => job.abort.abort(), deps.poolWaitMs ?? POOL_WAIT_MS)
    await job.done
    clearTimeout(timer)
    pools.delete(id)
    return true
  }

  /** 同一局同一时间只处理一轮；规则检查通过后才打开 SSE 流。 */
  async function streamed(
    res: ServerResponse,
    id: string,
    precheck: (life: LifeRecord) => void,
    run: (life: LifeRecord, send: (event: StreamEvent) => void) => Promise<{ life: LifeRecord; generatePool?: boolean }>
  ): Promise<void> {
    if (busy.has(id)) return sendJson(res, 409, { error: '这局人生正在处理上一轮，请稍候' })
    busy.add(id)
    try {
      let life = await store.get(id)
      precheck(life)
      if (await settlePool(id)) life = await store.get(id)
      const stream = openStream(res)
      try {
        const { life: next, generatePool } = await run(life, stream.send)
        if (next !== life) await store.put(next)
        if (generatePool) startPool(next)
        stream.send({ type: 'done', life: lifeView(catalog, next), entry: next.history.length > life.history.length ? next.history[life.history.length] : undefined })
      } catch (error) {
        stream.send({ type: 'error', message: errorMessage(error) })
      } finally {
        stream.end()
      }
    } catch (error) {
      fail(res, error)
    } finally {
      busy.delete(id)
    }
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    const method = req.method ?? 'GET'
    if (path === '/api/offer' && method === 'GET') return sendJson(res, 200, offerFor(catalog, newSeed()))
    if (path === '/api/offer/resolve' && method === 'POST') {
      const body = await readBody(req)
      return sendJson(res, 200, resolveTalents(catalog, body.seed as string, body.talents as number[]))
    }
    if (path === '/api/lives' && method === 'POST') {
      const life = createLife(catalog, (await readBody(req)) as unknown as CreateInput)
      await store.create(life)
      return sendJson(res, 200, { id: life.id })
    }
    const match = /^\/api\/lives\/([^/]+)(?:\/(advance|summary))?$/.exec(path)
    if (match) {
      const id = match[1] as string
      if (!match[2] && method === 'GET') return sendJson(res, 200, lifeView(catalog, await store.get(id)))
      if (match[2] === 'advance' && method === 'POST') {
        const body = await readBody(req)
        const text = typeof body.text === 'string' ? body.text.trim() || undefined : undefined
        return streamed(res, id, (life) => checkAdvance(life, text), (life, send) => advanceLife(deps, life, text, { onText: (delta) => send({ type: 'text', delta }), onReset: () => send({ type: 'reset' }) }))
      }
      if (match[2] === 'summary' && method === 'POST') {
        return streamed(res, id, (life) => { if (!life.ended) throw new RejectError('人生还没有结束', 409) }, async (life, send) => ({ life: await writeSummary(deps, life, { onText: (delta) => send({ type: 'text', delta }), onReset: () => send({ type: 'reset' }) }) }))
      }
    }
    sendJson(res, 404, { error: '没有这个接口' })
  }

  function serveWeb(res: ServerResponse, path: string): void {
    const root = deps.webDist
    if (!root || !existsSync(join(root, 'index.html'))) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      return void res.end('网页还没有构建，请先运行 npm run build')
    }
    const base = normalize(root)
    let candidate = join(base, 'index.html')
    try {
      const requested = normalize(join(base, decodeURIComponent(path)))
      if (requested.startsWith(base + sep) && existsSync(requested) && statSync(requested).isFile()) candidate = requested
    } catch {
      // 路径无法解码：按普通页面路径处理，返回首页
    }
    const file = candidate
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(res)
  }

  return createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (path.startsWith('/api/')) api(req, res, path).catch((error) => fail(res, error))
    else if (req.method === 'GET' || req.method === 'HEAD') serveWeb(res, path)
    else sendJson(res, 405, { error: '不支持的请求方法' })
  })
}
