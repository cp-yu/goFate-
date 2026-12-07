// 服务端配置：环境变量优先，其次 .env 文件。密钥只在服务端读取，不会进入浏览器构建。
import { readFileSync } from 'node:fs'

export interface AppConfig {
  port: number
  host: string
  saveDir: string
  dataPath: string
  webDist: string
  judge: { url?: string; model?: string; key?: string }
  writer: { url?: string; model?: string; key?: string }
}

export function readDotEnv(path = '.env'): Record<string, string> {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return {}
  }
  const values: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const index = trimmed.indexOf('=')
    if (index <= 0) continue
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, '')
  }
  return values
}

export function loadConfig(env: Record<string, string | undefined> = { ...readDotEnv(), ...process.env }): AppConfig {
  const pick = (...keys: string[]) => keys.map((key) => env[key]?.trim()).find(Boolean) || undefined
  const port = Number.parseInt(env.PORT ?? '3000', 10)
  return {
    port: Number.isInteger(port) && port > 0 ? port : 3000,
    host: pick('HOST') ?? '127.0.0.1',
    saveDir: pick('SAVE_DIR') ?? '.data/lives',
    dataPath: pick('DATA_PATH') ?? 'data/remake.json',
    webDist: pick('WEB_DIST') ?? 'dist/web',
    // 同时兼容主机上常见的小写别名键
    judge: { url: pick('TYPE_SAFE_API_URL', 'type_safe_api_url'), model: pick('TYPE_SAFE_API_MODEL', 'type_safe_api_model'), key: pick('TYPE_SAFE_API_KEY', 'type_safe_api') },
    writer: { url: pick('LLM_BASE_URL', 'llm_api_url'), model: pick('LLM_MODEL', 'llm_model'), key: pick('LLM_API_KEY', 'llm_api') }
  }
}
