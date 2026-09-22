import { useEffect, useState } from 'react'
import { api, type RestorePointView } from './api.ts'
import type { BranchState } from '../shared/types.ts'

export function Life({ branchId, onLeave }: { branchId: string; onLeave: () => void }) {
  const [state, setState] = useState<BranchState | null>(null)
  const [history, setHistory] = useState<RestorePointView[]>([])
  const [detail, setDetail] = useState<RestorePointView | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([api.state(branchId), api.history(branchId)])
      .then(([branchState, nodes]) => {
        setState(branchState)
        setHistory(nodes)
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '读取失败'))
  }, [branchId])

  if (error) return <p className="error" role="alert">{error}</p>
  if (!state) return <p>读取中……</p>

  const { protagonist, npcs, relationships } = state.snapshot

  return (
    <section className="life-page">
      <h2>{state.snapshot.protagonist.name} 的人生</h2>
      <p className="branch-id">副本 {branchId}</p>
      <div className="protagonist">
        <p>
          {protagonist.name} · {protagonist.age} 岁 · 性格 {protagonist.personality}
        </p>
        <p>心想事成度：{protagonist.desire}</p>
        <ul className="ability-list">
          {Object.entries(protagonist.abilities).map(([id, value]) => (
            <li key={id}>
              {id}：{value}
            </li>
          ))}
        </ul>
      </div>
      <div className="current-world">
        <h3>当前世界</h3>
        <p>{state.currentWorldText}</p>
      </div>
      <div className="cast">
        <h3>人物</h3>
        {npcs.length === 0 && <p>还没有遇见其他人。</p>}
        <ul>
          {npcs.map((npc) => (
            <li key={npc.name}>
              {npc.name}（{npc.age} 岁）
              {relationships
                .filter((relationship) => relationship.npcName === npc.name)
                .map((relationship) => (
                  <span key={relationship.npcName}> · {relationship.description}</span>
                ))}
            </li>
          ))}
        </ul>
      </div>
      <div className="history">
        <h3>人生历史（只读）</h3>
        <ul>
          {history.map((point) => (
            <li className="history-point" key={point.nodeId}>
              {point.gameTimeYears} 岁 · {point.summary}
              {point.isCurrent && <span className="restore-point-current">当前</span>}
              <button
                type="button"
                onClick={() => setDetail(point)}
              >
                查看
              </button>
            </li>
          ))}
        </ul>
        {detail && (
          <div className="history-detail">
            <h4>{detail.gameTimeYears} 岁时的记录</h4>
            <p>{detail.summary}</p>
            <p className="hint">历史只供阅读；回到这里需要通过载入入口创建新副本。</p>
            <button type="button" onClick={() => setDetail(null)}>
              关闭
            </button>
          </div>
        )}
      </div>
      <button type="button" onClick={onLeave}>
        回到载入入口
      </button>
    </section>
  )
}
