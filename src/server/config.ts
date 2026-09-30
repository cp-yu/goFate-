import { readFileSync } from 'node:fs'

export interface ProviderConfig {
  url: string
  model: string
  key: string
}

export interface AppConfig {
  port: number
  host: string
  saveDir: string
  dataDir: string
  webDist: string
  typeSafeApi: ProviderConfig | null
  llm: ProviderConfig | null
  recallK: number
  maxRequestChars: number
}

function pick(env: NodeJS.ProcessEnv, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim()
    if (value) return value
  }
  return undefined
}

function readProvider(
  env: NodeJS.ProcessEnv,
  keys: { url: string[]; model: string[]; key: string[]; defaultModel?: string }
): ProviderConfig | null {
  const url = pick(env, ...keys.url)
  const model = pick(env, ...keys.model) ?? keys.defaultModel
  const key = pick(env, ...keys.key)
  if (!url || !model || !key) return null
  return { url, model, key }
}

export function readDotEnv(path = '.env'): NodeJS.ProcessEnv {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return {}
  }
  const values: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index <= 0) continue
    const key = trimmed.slice(0, index).trim()
    values[key] = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, '')
  }
  return values
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number.parseInt(env.PORT ?? '3000', 10),
    host: env.HOST?.trim() || '127.0.0.1',
    saveDir: env.SAVE_DIR?.trim() || '.data/saves',
    dataDir: env.DATA_DIR?.trim() || 'data',
    webDist: env.WEB_DIST?.trim() || 'dist/web',
    typeSafeApi: readProvider(env, {
      url: ['TYPE_SAFE_API_URL', 'type_safe_api_url'],
      model: ['TYPE_SAFE_API_MODEL', 'type_safe_api_model'],
      key: ['TYPE_SAFE_API_KEY', 'type_safe_api'],
      defaultModel: 'jev-latest'
    }),
    llm: readProvider(env, {
      url: ['LLM_BASE_URL', 'llm_api_url'],
      model: ['LLM_MODEL', 'llm_model'],
      key: ['LLM_API_KEY', 'llm_api']
    }),
    recallK: positiveInt(env.RECALL_K, 32),
    maxRequestChars: positiveInt(env.MAX_REQUEST_CHARS, 400_000)
  }
}
