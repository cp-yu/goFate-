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
}

function readProvider(env: NodeJS.ProcessEnv, prefix: string): ProviderConfig | null {
  const url = env[`${prefix}_URL`]?.trim()
  const model = env[`${prefix}_MODEL`]?.trim()
  const key = env[`${prefix}_KEY`]?.trim()
  if (!url || !model || !key) return null
  return { url, model, key }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number.parseInt(env.PORT ?? '3000', 10),
    host: env.HOST?.trim() || '127.0.0.1',
    saveDir: env.SAVE_DIR?.trim() || '.data/saves',
    dataDir: env.DATA_DIR?.trim() || 'data',
    webDist: env.WEB_DIST?.trim() || 'dist/web',
    typeSafeApi: readProvider(env, 'TYPE_SAFE_API'),
    llm: readProvider(env, 'LLM')
  }
}
