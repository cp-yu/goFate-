import { useEffect, useRef, useState } from 'react'
import { AGE_CAP, ATTRS, ATTR_LABEL, DIFFICULTY_LABEL, PUSH_MIN_AGE, TRAITS, TRAIT_INFO, type Entry, type LifeView, type PushRecord } from '../shared/types.ts'
import { getJson, postStream } from './api.ts'
import { CURRENT_KEY, navigate } from './nav.ts'

export const BASE_DELAY_MS = 7000
const SPEEDS = [0.5, 1, 2]
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))

/** 成功率的组成：难度基础值 + 属性修正 + 性格修正 = 最终成功率 */
export function PushBreakdown({ push }: { push: PushRecord }) {
  const attr = push.attr.key ? `${ATTR_LABEL[push.attr.key]} ${push.attr.value} → ${signed(push.attr.delta)}%` : '属性无关 → 0%'
  const trait = `${TRAIT_INFO[push.trait.key]?.label ?? '性格'} ${push.trait.value}（${push.trait.direction > 0 ? '顺着正面' : '顺着负面'}）→ ${signed(push.trait.delta)}%`
  return (
    <p className="breakdown">
      难度「{DIFFICULTY_LABEL[push.difficulty]}」{push.base}% · {attr} · {trait} = <strong>{Math.round(push.p * 100)}%</strong>
      <span className={push.success ? 'ok' : 'warn'}>{push.success ? ' 成功' : ' 失败'}</span>
    </p>
  )
}

function EntryView({ entry }: { entry: Entry }) {
  return (
    <li className={`entry ${entry.source}`}>
      <span className="age">{entry.age} 岁</span>
      <div>
        {entry.talents.map((name) => <p key={name} className="talent-note">天赋【{name}】发动</p>)}
        {entry.push && <p className="push">你推了一把：「{entry.push.text}」</p>}
        {entry.push && <PushBreakdown push={entry.push} />}
        {entry.lines.map((line, index) => <p key={index}>{line}</p>)}
      </div>
    </li>
  )
}

function Summary({ life, onChange }: { life: LifeView; onChange: (life: LifeView) => void }) {
  const [live, setLive] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const started = useRef(false)

  const generate = async () => {
    setBusy(true)
    setError(undefined)
    setLive('')
    try {
      await postStream(`/api/lives/${life.id}/summary`, {}, (event) => {
        if (event.type === 'text') setLive((text) => text + event.delta)
        else if (event.type === 'reset') setLive('')
        else if (event.type === 'done') onChange(event.life)
        else if (event.type === 'error') {
          setLive('')
          throw new Error(event.message)
        }
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!life.summary?.title && !started.current) {
      started.current = true
      void generate()
    }
  })

  const summary = life.summary
  return (
    <section className="panel summary" aria-label="人生总结">
      <h2>人生总结</h2>
      <p className="score">
        分数 <strong data-testid="score">{summary?.score}</strong> · 评级 <strong data-testid="grade">{summary?.grade}</strong> / 7 · 享年 {life.history.at(-1)?.age ?? 0} 岁 · {life.endReason === 'cap' ? `寿终正寝（${AGE_CAP} 岁）` : '一生结束'}
      </p>
      {summary?.title ? (
        <>
          <h3 data-testid="title">{summary.title}</h3>
          <p>{summary.text}</p>
        </>
      ) : (
        <>
          {live && <p className="live">{live}</p>}
          {busy && !live && <p className="muted">正在写人生总结……</p>}
          {error && (
            <p className="error" role="alert">
              {error} <button type="button" onClick={() => void generate()}>重试</button>
            </p>
          )}
        </>
      )}
      <h3>你推过的几次</h3>
      {life.pushes.length === 0 ? (
        <p className="muted">一次都没有推过。</p>
      ) : (
        <ul className="pushes">
          {life.pushes.map((push) => (
            <li key={push.age}>{push.age} 岁 {push.text}（{Math.round(push.p * 100)}%）{push.success ? '✓' : '✗'}</li>
          ))}
        </ul>
      )}
      <button type="button" className="primary" onClick={() => { localStorage.removeItem(CURRENT_KEY); navigate('/') }}>再来一局</button>
    </section>
  )
}

export function Play({ id }: { id: string }) {
  const [life, setLife] = useState<LifeView>()
  const [loadError, setLoadError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState('')
  const [error, setError] = useState<string>()
  const [auto, setAuto] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [focused, setFocused] = useState(false)
  const [text, setText] = useState('')
  const busyRef = useRef(false)
  const failedText = useRef<string | undefined>(undefined)
  const logEnd = useRef<HTMLLIElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    getJson<LifeView>(`/api/lives/${id}`).then(
      (view) => {
        setLife(view)
        localStorage.setItem(CURRENT_KEY, id)
      },
      (e: Error) => setLoadError(e.message)
    )
  }, [id])

  const run = async (pushText?: string) => {
    if (busyRef.current || !life || life.ended) return
    busyRef.current = true
    setBusy(true)
    setError(undefined)
    setLive('')
    failedText.current = pushText
    try {
      await postStream(`/api/lives/${id}/advance`, { text: pushText }, (event) => {
        if (event.type === 'text') setLive((current) => current + event.delta)
        else if (event.type === 'reset') setLive('')
        else if (event.type === 'done') {
          setLife(event.life)
          setLive('')
          if (pushText) setText('')
        } else if (event.type === 'error') {
          setLive('')
          throw new Error(event.message)
        }
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  const runRef = useRef(run)
  runRef.current = run

  // 自动播放：每年停留 7 秒（按速度缩放）；输入框获得焦点、出错、暂停或人生结束时不播放。推一把那一年在文字显示完后（busy 结束）才开始计时。
  useEffect(() => {
    if (!life || life.ended || !auto || busy || error || focused) return
    const delay = life.history.length === 0 ? 800 : BASE_DELAY_MS / speed
    const timer = setTimeout(() => void runRef.current(), delay)
    return () => clearTimeout(timer)
  }, [life, auto, busy, error, focused, speed])

  useEffect(() => {
    logEnd.current?.scrollIntoView({ block: 'end' })
  }, [life?.history.length, live])

  if (loadError) {
    return (
      <section className="panel">
        <p className="error" role="alert">{loadError}</p>
        <button type="button" className="primary" onClick={() => navigate('/')}>开新局</button>
      </section>
    )
  }
  if (!life) return <section className="panel"><p>正在读取这局人生……</p></section>

  const canPush = life.nextAge >= PUSH_MIN_AGE && !life.ended
  const trimmed = text.trim()
  const submit = () => {
    input.current?.blur() // 提交后继续自动播放
    void run(canPush && trimmed ? trimmed : undefined)
  }

  return (
    <div className="play">
      <aside className="panel side">
        <h2>下一年：{life.nextAge} 岁</h2>
        <ul className="attrs">
          {ATTRS.map((key) => (
            <li key={key}><span>{ATTR_LABEL[key]}</span><meter min={0} max={20} value={Math.max(0, life.props[key])} /><output data-testid={`attr-${key}`}>{life.props[key]}</output></li>
          ))}
        </ul>
        <h3>性格</h3>
        <ul className="traits">
          {TRAITS.map((key) => <li key={key}>{TRAIT_INFO[key].label} <output>{signed(life.traits[key])}</output></li>)}
        </ul>
        <h3>天赋</h3>
        <p>{life.talents.join('、') || '无'}</p>
        {life.fate && !life.ended && <p className="fate">命运方向：「{life.fate.text}」</p>}
      </aside>

      <section className="panel log">
        <ol className="entries" aria-label="人生经历">
          {life.history.map((entry, index) => <EntryView key={index} entry={entry} />)}
          {live && <li className="entry llm live"><span className="age">{life.nextAge} 岁</span><div><p>{live}</p></div></li>}
          <li ref={logEnd} aria-hidden="true" />
        </ol>

        {life.ended ? (
          <Summary life={life} onChange={setLife} />
        ) : (
          <div className="controls">
            {error && (
              <p className="error" role="alert">
                {error}{' '}
                <button type="button" onClick={() => void run(failedText.current)}>重试</button>
              </p>
            )}
            <div className="row">
              <button type="button" onClick={() => setAuto(!auto)}>{auto ? '切换为手动' : '切换为自动播放'}</button>
              {auto && <button type="button" onClick={() => setAuto(false)}>暂停</button>}
              {auto && (
                <label>
                  速度
                  <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                    {SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
                  </select>
                </label>
              )}
              {auto && focused && <span className="muted">正在输入，已暂停</span>}
            </div>
            <form
              className="row push-form"
              onSubmit={(e) => {
                e.preventDefault()
                submit()
              }}
            >
              <input
                ref={input}
                aria-label="推一把"
                value={text}
                disabled={!canPush}
                placeholder={canPush ? '写下你想推他一把的方向，例如：去考清华' : `${PUSH_MIN_AGE} 岁起可以推一把`}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
              />
              <button type="submit" className="primary" disabled={busy || (auto && !trimmed)}>{trimmed && canPush ? '推一把' : '下一年'}</button>
            </form>
          </div>
        )}
      </section>
    </div>
  )
}
