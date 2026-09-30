import { useEffect, useRef, useState } from 'react'
import { api, type RestorePointView } from './api.ts'
import type { BranchState, RuleConfig } from '../shared/types.ts'
import { Characters } from './Characters.tsx'
import { useWorldStage, WorldBanner } from './World.tsx'
import { Events } from './Events.tsx'
import { ProgressOverlay } from './components/ProgressOverlay.tsx'
import { Timeline } from './components/Timeline.tsx'
import { REMAKE_LICENSE_NOTICE } from './third-party/remake-license.ts'

void REMAKE_LICENSE_NOTICE

export function Life({ branchId, onLeave }: { branchId: string; onLeave: () => void }) {
  const [state, setState] = useState<BranchState | null>(null)
  const [history, setHistory] = useState<RestorePointView[]>([])
  const [rules, setRules] = useState<RuleConfig | null>(null)
  const [detail, setDetail] = useState<RestorePointView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [intent, setIntent] = useState('')
  const [granularityId, setGranularityId] = useState('')
  const [totalId, setTotalId] = useState('')
  const [busy, setBusy] = useState(false)
  const [autoEnabled, setAutoEnabled] = useState(false)
  const world = useWorldStage(branchId, () => {
    refresh(branchId).catch(() => undefined)
  }, {
    onAutoState: (autoState) => {
      setAutoEnabled(autoState.enabled)
      if (autoState.timespanId) setGranularityId(autoState.timespanId)
      if (autoState.enabled) refresh(branchId).catch(() => undefined)
    },
    onRoundError: (roundError) => {
      setError(roundError.message)
      refresh(branchId).catch(() => undefined)
    }
  })

  useEffect(() => {
    api.rules().then((config) => {
      setRules(config)
      setGranularityId((current) => current || config.timespans[0]?.id || '')
    })
  }, [])

  const granularityYears = rules?.timespans.find((option) => option.id === granularityId)?.years ?? 1
  const legalTotals = (rules?.timespans ?? []).filter(
    (option) => option.years >= granularityYears && option.years % granularityYears === 0
  )
  useEffect(() => {
    if (legalTotals.length > 0 && !legalTotals.some((option) => option.id === totalId)) {
      setTotalId(legalTotals[0]!.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [granularityId, rules])

  const refreshLock = useRef({ inFlight: false, trailing: false })

  function refresh(branch = branchId): Promise<void> {
    const lock = refreshLock.current
    if (lock.inFlight) {
      lock.trailing = true
      return Promise.resolve()
    }
    lock.inFlight = true
    const run = async () => {
      const [branchState, nodes] = await Promise.all([api.state(branch), api.history(branch)])
      setState(branchState)
      setHistory(nodes)
    }
    return run()
      .catch(() => undefined)
      .finally(() => {
        lock.inFlight = false
        if (lock.trailing) {
          lock.trailing = false
          void refresh(branch)
        }
      })
  }

  useEffect(() => {
    refresh(branchId).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '读取失败'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId])

  async function advance(withIntent: boolean) {
    setBusy(true)
    setError(null)
    try {
      await api.advance(branchId, {
        text: withIntent ? intent : undefined,
        timespanId: granularityId,
        totalTimespanId: totalId
      })
      setIntent('')
      await refresh()
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '推进失败')
      await refresh().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  async function retry() {
    setBusy(true)
    setError(null)
    try {
      await api.retry(branchId)
      await refresh()
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '重试失败')
      await refresh().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }

  const showProgress = busy || autoEnabled

  useEffect(() => {
    // SSE 只是通知通道；busy/自动推进期间以服务端 JSON 轮询兜底，防止通知丢失导致界面冻结
    if (!showProgress) return
    const timer = setInterval(() => {
      refresh(branchId).catch(() => undefined)
    }, 2500)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showProgress, branchId])

  if (error && !state) return <p className="error" role="alert">{error}</p>
  if (!state) return <p>读取中……</p>

  const { protagonist, npcs, relationships } = state.snapshot
  const canIntervene = protagonist.age >= 9

  return (
    <section className="life-page">
      <ProgressOverlay progress={world.progress} visible={showProgress} />
      <h2>{protagonist.name} 的人生</h2>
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
        <WorldBanner stage={world.stage} text={world.text} />
        <p>{state.currentWorldText}</p>
      </div>
      <Characters npcs={npcs} relationships={relationships} />
      <div className="advance">
        <h3>推进时间</h3>
        {rules && (
          <>
            <label>
              模拟时间颗粒度
              <select
                className="granularity"
                value={granularityId}
                disabled={busy}
                onChange={(event) => setGranularityId(event.target.value)}
              >
                {rules.timespans.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              单次推进时间
              <select
                className="total-timespan"
                value={totalId}
                disabled={busy}
                onChange={(event) => setTotalId(event.target.value)}
              >
                {legalTotals.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label>
          期待与限制（自然语言）
          <textarea
            value={intent}
            disabled={!canIntervene || busy}
            placeholder={canIntervene ? '这段时间想做什么？有什么限制也一并写下，例如：开一家小店，但不能借债' : '观察期内（9 岁前）不能介入'}
            onChange={(event) => setIntent(event.target.value)}
          />
        </label>
        <div className="advance-buttons">
          <button type="button" className="primary" disabled={busy} onClick={() => advance(false)}>
            让生活自己流动
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                if (!autoEnabled && !granularityId) {
                  setError('请先选择模拟时间颗粒度')
                  return
                }
                await api.auto(branchId, !autoEnabled, granularityId || undefined)
                setAutoEnabled(!autoEnabled)
              } catch (cause: unknown) {
                setError(cause instanceof Error ? cause.message : '自动推进失败')
              } finally {
                setBusy(false)
              }
            }}
          >
            {autoEnabled ? '停止自动推进' : '开始自动推进'}
          </button>
          <button type="button" disabled={busy || !canIntervene || intent.trim() === ''} onClick={() => advance(true)}>
            介入这段时间
          </button>
          {state.pending && (
            <button type="button" className="retry" disabled={busy} onClick={retry}>
              重试本轮
            </button>
          )}
        </div>
        {!canIntervene && <p className="hint">9 岁起才能插手自己的生活。</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {state.pending && (
          <p className="pending-hint" role="status">
            有一轮停在「{state.pending.phase}」{state.pending.error ? `：${state.pending.error}` : ''}
          </p>
        )}
      </div>
      <div className="history">
        <h3>人生历史（只读）</h3>
        <Timeline history={history} onView={setDetail} />
        {state.declarations.length > 0 && (
          <ul className="declarations">
            {state.declarations.map((declaration, index) => (
              <li className="declaration" key={index}>
                <span className="age font-mono">{declaration.madeAtGameTimeYears} 岁</span> 想要：{declaration.text}
                {declaration.legacyLimits.length > 0 && <span className="legacy-limits">（当时的限制：{declaration.legacyLimits.join('、')}）</span>}
              </li>
            ))}
          </ul>
        )}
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
      <Events branchId={branchId} />
      <button type="button" onClick={onLeave}>
        回到载入入口
      </button>
    </section>
  )
}
