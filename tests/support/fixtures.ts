import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'

export async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'gofate-test-'))
  try {
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

let generatorSeq = 0

export function deterministicIdGen(prefix = 'id'): () => string {
  let counter = 0
  const token = `${prefix}${++generatorSeq}`
  return () => `${token}-${++counter}`
}

export interface TestServerHandle {
  port: number
  close(): Promise<void>
}

export interface JsonResponse {
  status: number
  body: string
  json(): unknown
  setCookie: string[]
}

export async function api(
  port: number,
  method: string,
  path: string,
  options: { body?: unknown; cookie?: string } = {}
): Promise<JsonResponse> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {})
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  })
  const text = await response.text()
  return {
    status: response.status,
    body: text,
    json(): unknown {
      return JSON.parse(text)
    },
    setCookie: response.headers.getSetCookie()
  }
}

export function cookiesFrom(setCookie: string[]): string {
  return setCookie.map((line) => line.split(';')[0]).join('; ')
}

export async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'))
}
