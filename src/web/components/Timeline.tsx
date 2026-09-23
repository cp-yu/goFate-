import type { RestorePointView } from '../api.ts'

export function Timeline({
  history,
  onView
}: {
  history: RestorePointView[]
  onView: (point: RestorePointView) => void
}) {
  return (
    <ul className="timeline">
      {history.map((point) => (
        <li className="history-point log" key={point.nodeId}>
          <span className="age font-mono">{point.gameTimeYears} 岁</span>
          <div className="content">
            <span className="summary">{point.summary}</span>
            {point.isCurrent && <span className="restore-point-current">当前</span>}
            <button type="button" onClick={() => onView(point)}>
              查看
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
