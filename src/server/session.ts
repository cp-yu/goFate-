import { randomBytes, randomUUID } from 'node:crypto'

export class AuthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthError'
  }
}

export interface Session {
  sessionId: string
  writeToken: string
  branchId: string | null
}

export const SESSION_COOKIE = 'gf_session'
export const WRITE_COOKIE = 'gf_write'

export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
  }
  return cookies
}

function cookieHeader(name: string, value: string): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`
}

export class SessionStore {
  private readonly sessions = new Map<string, Session>()

  create(): Session {
    const session: Session = {
      sessionId: randomUUID(),
      writeToken: randomBytes(32).toString('base64url'),
      branchId: null
    }
    this.sessions.set(session.sessionId, session)
    return session
  }

  setCookies(session: Session): string[] {
    return [cookieHeader(SESSION_COOKIE, session.sessionId), cookieHeader(WRITE_COOKIE, session.writeToken)]
  }

  authenticate(sessionId: unknown, token: unknown): Session {
    if (typeof sessionId !== 'string' || typeof token !== 'string') {
      throw new AuthError('缺少会话写入凭据')
    }
    const session = this.sessions.get(sessionId)
    if (!session || session.writeToken !== token) {
      throw new AuthError('会话写入凭据无效')
    }
    return session
  }

  assertCanWrite(sessionId: unknown, token: unknown, branchId: string): Session {
    const session = this.authenticate(sessionId, token)
    if (session.branchId !== branchId) {
      throw new AuthError('当前会话没有该副本的写入权限')
    }
    return session
  }

  bindBranch(session: Session, branchId: string): void {
    session.branchId = branchId
  }
}
