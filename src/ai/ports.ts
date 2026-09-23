export interface JevQuestion {
  id: string
  type: 'choice' | 'noul' | 'score'
  instructions: unknown
  criteria?: Record<string, string | null> | unknown[]
}

export interface JevAnswer {
  type: 'choice' | 'noul' | 'score'
  choice?: string
  probabilities?: Record<string, number>
  noul?: number
  score?: number
  legend?: Record<string, string>
  confidence?: number
}

export interface JevPort {
  ask(state: unknown, questions: JevQuestion[]): Promise<Record<string, JevAnswer>>
}

export interface LlmPort {
  completeJson(system: string, user: unknown): Promise<unknown>
}

export class JevError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JevError'
  }
}

export class LlmError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LlmError'
  }
}
