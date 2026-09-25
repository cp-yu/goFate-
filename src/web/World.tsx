import { useEffect, useRef, useState } from 'react'

export type WorldStage = 'idle' | 'generating' | 'ready' | 'entered'

export interface RoundProgressView {
  requestId: string
  step: number
  totalSteps: number
  phase: string
}

const STAGE_TEXT: Record<Exclude<WorldStage, 'idle'>, string> = {
  generating: '上帝创建新的世界版本中',
  ready: '有了一个新的世界版本，快去探索吧',
  entered: 'wow，你进入了一个新的版本诶'
}

export function useWorldStage(
  branchId: string,
  onRoundCommitted?: () => void,
  handlers?: {
    onAutoState?: (state: { enabled: boolean; timespanId?: string }) => void
    onRoundError?: (error: { message: string }) => void
  }
): { stage: WorldStage; text: string | null; progress: RoundProgressView | null } {
  const [stage, setStage] = useState<WorldStage>('idle')
  const [text, setText] = useState<string | null>(null)
  const [progress, setProgress] = useState<RoundProgressView | null>(null)
  const enteredRef = useRef(false)
  const committedRef = useRef(onRoundCommitted)
  committedRef.current = onRoundCommitted
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    const source = new EventSource(`/api/branches/${branchId}/events`)
    const notifyCommitted = () => {
      setProgress(null)
      committedRef.current?.()
    }
    source.addEventListener('round-committed', notifyCommitted)
    source.addEventListener('round-progress', (event) => {
      const data = JSON.parse((event as MessageEvent).data) as RoundProgressView
      setProgress(data)
    })
    source.addEventListener('world-generating', () => {
      if (!enteredRef.current) {
        setStage('generating')
        setText(STAGE_TEXT.generating)
      }
    })
    source.addEventListener('world-ready', () => {
      if (!enteredRef.current) {
        setStage('ready')
        setText(STAGE_TEXT.ready)
      }
    })
    source.addEventListener('world-entered', () => {
      enteredRef.current = true
      setStage('entered')
      setText(STAGE_TEXT.entered)
      notifyCommitted()
    })
    source.addEventListener('auto-state', (event) => {
      const data = JSON.parse((event as MessageEvent).data) as { enabled: boolean; timespanId?: string }
      handlersRef.current?.onAutoState?.(data)
    })
    source.addEventListener('round-error', (event) => {
      const data = JSON.parse((event as MessageEvent).data) as { message: string }
      handlersRef.current?.onRoundError?.(data)
    })
    return () => source.close()
  }, [branchId])

  return { stage, text, progress }
}

export function WorldBanner({ stage, text }: { stage: WorldStage; text: string | null }) {
  if (stage === 'idle' || !text) return null
  return (
    <div className={`world-banner world-${stage}`} role="status">
      {text}
    </div>
  )
}
