import { useEffect, useState } from 'react'
import { api, type RestorePointView } from './api.ts'
import type { SaveSummary } from '../shared/types.ts'

export function Load({ onLoaded }: { onLoaded: (branchId: string) => void }) {
  const [saves, setSaves] = useState<SaveSummary[]>([])
  const [points, setPoints] = useState<{ saveId: string; points: RestorePointView[] } | null>(null)
  const [selectedNode, setSelectedNode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.saves().then(setSaves).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '读取失败'))
  }, [])

  async function showPoints(saveId: string) {
    setError(null)
    try {
      const restorePoints = await api.restorePoints(saveId)
      setPoints({ saveId, points: restorePoints })
      setSelectedNode(restorePoints.at(-1)?.nodeId ?? null)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '读取失败')
    }
  }

  async function loadSelected() {
    if (!points || !selectedNode) return
    setBusy(true)
    setError(null)
    try {
      const result = await api.load(points.saveId, selectedNode)
      onLoaded(result.branchId)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '载入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="load-page">
      <h2>载入人生</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="save-list">
        {saves.map((save) => (
          <div className="save-card" key={save.saveId}>
            <span>{save.title}</span>
            <span>节点 {save.nodeCount} 个</span>
            <span>当前 {save.currentAge} 岁</span>
            <span className="save-start-node">起始节点 {save.startNodeId.slice(0, 8)}</span>
            {save.derivedFrom && <span>来自 {save.derivedFrom.sourceSaveId}</span>}
            <button type="button" onClick={() => showPoints(save.saveId)}>
              查看恢复点
            </button>
          </div>
        ))}
        {saves.length === 0 && <p>还没有已保存的人生。</p>}
      </div>
      {points && (
        <div className="restore-points">
          <h3>选择恢复点</h3>
          {points.points.map((point, index) => (
            <label className="restore-point" key={point.nodeId}>
              <input
                type="radio"
                name="restore-point"
                checked={selectedNode === point.nodeId}
                onChange={() => setSelectedNode(point.nodeId)}
              />
              {point.gameTimeYears} 岁 · {point.summary}
              {point.isCurrent && <span className="restore-point-current">当前</span>}
              {index === 0 && <span className="restore-point-hint">（最早）</span>}
            </label>
          ))}
          <button type="button" disabled={busy || !selectedNode} onClick={loadSelected}>
            载入此恢复点
          </button>
          <p className="hint">载入会创建一个新副本，源存档保持不变。</p>
        </div>
      )}
    </section>
  )
}
