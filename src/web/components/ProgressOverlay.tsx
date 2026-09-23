export interface RoundProgressView {
  requestId: string
  step: number
  totalSteps: number
  phase: string
}

export function ProgressOverlay({
  progress,
  visible
}: {
  progress: RoundProgressView | null
  visible: boolean
}) {
  if (!visible) return null
  const step = progress?.step ?? 1
  const totalSteps = progress?.totalSteps ?? 1
  const phase = progress?.phase ?? '准备'
  return (
    <div className="progress-overlay" role="status">
      <div className="progress-card">
        <p className="progress-title">
          第 {step} / {totalSteps} 个子步
        </p>
        <p className="progress-phase">{phase}中……</p>
        <div className="progress-track">
          <div
            className="progress-bar"
            style={{ width: `${Math.min(100, Math.round((step / Math.max(1, totalSteps)) * 100))}%` }}
          />
        </div>
        <p className="progress-hint">AI 判断与生成需要一些时间，页面会随服务端进度更新。</p>
      </div>
    </div>
  )
}
