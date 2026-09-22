import type { BranchState, RuleConfig, SaveDocument, SaveSummary, SeedConfig } from '../shared/types.ts'

export interface RestorePointView {
  nodeId: string
  gameTimeYears: number
  createdAt: string
  summary: string
  origin: 'birth' | 'seed'
  isCurrent: boolean
}

export interface SeedOptionView {
  seedId: string
  name: string
  age: number
}

export interface CreateResult {
  branchId: string
  saveId: string
  title: string
}

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

let sessionReady: Promise<void> | null = null

function ensureSession(): Promise<void> {
  sessionReady ??= request<void>('POST', '/api/sessions')
  return sessionReady
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin'
  })
  const text = await response.text()
  let parsed: unknown = null
  try {
    parsed = text === '' ? null : JSON.parse(text)
  } catch {
    throw new ApiError('服务返回了无法解析的内容')
  }
  if (!response.ok) {
    const message = (parsed as { error?: { message?: string } } | null)?.error?.message ?? `请求失败（${response.status}）`
    throw new ApiError(message)
  }
  return parsed as T
}

export const api = {
  ensureSession,
  rules: () => request<RuleConfig>('GET', '/api/rules'),
  seeds: () => request<SeedOptionView[]>('GET', '/api/seeds'),
  saves: () => request<SaveSummary[]>('GET', '/api/saves'),
  restorePoints: (saveId: string) => request<RestorePointView[]>('GET', `/api/saves/${saveId}/restore-points`),
  createBirth: async (config: unknown) => {
    await ensureSession()
    return request<CreateResult>('POST', '/api/lives', { mode: 'birth', config })
  },
  createSeed: async (seedId: string) => {
    await ensureSession()
    return request<CreateResult>('POST', '/api/lives', { mode: 'seed', seedId })
  },
  load: async (saveId: string, nodeId?: string) => {
    await ensureSession()
    return request<CreateResult>('POST', `/api/saves/${saveId}/load`, nodeId ? { nodeId } : {})
  },
  state: (branchId: string) => request<BranchState>('GET', `/api/branches/${branchId}/state`),
  history: (branchId: string) => request<RestorePointView[]>('GET', `/api/branches/${branchId}/history`),
  advance: async (branchId: string, body: { text?: string; constraints?: string[]; timespanId: string }) => {
    await ensureSession()
    return request<{ branchId: string; currentNodeId: string }>('POST', `/api/branches/${branchId}/advance`, body)
  },
  retry: async (branchId: string) => {
    await ensureSession()
    return request<{ branchId: string; currentNodeId: string }>('POST', `/api/branches/${branchId}/retry`, {})
  },
  auto: async (branchId: string, enabled: boolean) => {
    await ensureSession()
    return request<{ branchId: string; autoEnabled: boolean }>('POST', `/api/branches/${branchId}/auto`, { enabled })
  },
  importEvents: async (branchId: string, file: unknown) => {
    await ensureSession()
    return request<{ branchId: string; imported: number; catalogSize: number }>(
      'POST',
      `/api/branches/${branchId}/events-import`,
      file
    )
  },
  autoEnabled: async (branchId: string) => {
    const state = await request<{ autoEnabled?: boolean }>('GET', `/api/branches/${branchId}/state`)
    return state.autoEnabled === true
  }
}

export type { SaveDocument, SeedConfig }
