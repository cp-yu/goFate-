import { useEffect, useState } from 'react'
import {
  ALLOCATED_ATTRS, ATTR_LABEL, BASE_POINTS, INITIAL_SPIRIT, MAX_PER_ATTR, TALENT_PICKS, TRAITS, TRAIT_INFO, TRAIT_MAX, TRAIT_MIN, type Allocation, type Offer, type Resolved, type Traits
} from '../shared/types.ts'
import { getJson, postJson } from './api.ts'
import { CURRENT_KEY, navigate } from './nav.ts'

const GRADE_NAME = ['普通', '稀有', '史诗', '传说']
const zeroAlloc: Allocation = { charm: 0, intelligence: 0, strength: 0, money: 0 }
const zeroTraits: Traits = { ambition: 0, adventure: 0, loyalty: 0, discipline: 0, rebellion: 0 }

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (value: number) => void; label: string }) {
  return (
    <span className="stepper">
      <button type="button" aria-label={`减少${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <output aria-label={label}>{value}</output>
      <button type="button" aria-label={`增加${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </span>
  )
}

export function Create() {
  const [offer, setOffer] = useState<Offer>()
  const [picked, setPicked] = useState<number[]>([])
  const [resolved, setResolved] = useState<Resolved>()
  const [alloc, setAlloc] = useState<Allocation>(zeroAlloc)
  const [traits, setTraits] = useState<Traits>(zeroTraits)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const saved = localStorage.getItem(CURRENT_KEY)

  useEffect(() => {
    getJson<Offer>('/api/offer').then(setOffer, (e: Error) => setError(e.message))
  }, [])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id: number) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length < TALENT_PICKS ? [...list, id] : list))
  const spent = ALLOCATED_ATTRS.reduce((sum, key) => sum + alloc[key], 0)
  const left = (resolved?.totalPoints ?? BASE_POINTS) - spent
  const traitSum = TRAITS.reduce((sum, key) => sum + traits[key], 0)
  const cap = offer?.traitCap ?? 0

  if (!offer) return <section className="panel">{error ? <p className="error">{error}</p> : <p>正在抽取天赋……</p>}</section>

  return (
    <section className="panel create">
      <h1>goFate!</h1>
      <p className="muted">看着一个人过完一生，偶尔推他一把。一局约 10 分钟。</p>
      {saved && <p><a href={`/life/${saved}`} onClick={(e) => { e.preventDefault(); navigate(`/life/${saved}`) }}>继续上一局</a></p>}

      {!resolved ? (
        <>
          <h2>1. 从 {offer.talents.length} 个天赋里选 {TALENT_PICKS} 个（已选 {picked.length}）</h2>
          <p className="muted">这一局的性格总和上限 X = <strong data-testid="trait-cap">{cap}</strong></p>
          <ul className="talents">
            {offer.talents.map((talent) => (
              <li key={talent.id}>
                <button type="button" className={`talent grade${talent.grade}${picked.includes(talent.id) ? ' picked' : ''}`} aria-pressed={picked.includes(talent.id)} onClick={() => toggle(talent.id)}>
                  <strong>{talent.name}</strong> <small>{GRADE_NAME[talent.grade]}{talent.points ? ` · 属性点 ${talent.points > 0 ? '+' : ''}${talent.points}` : ''}</small>
                  <span>{talent.description}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="primary" disabled={busy || picked.length !== TALENT_PICKS} onClick={() => run(async () => setResolved(await postJson<Resolved>('/api/offer/resolve', { seed: offer.seed, talents: picked })))}>
            确定天赋
          </button>
        </>
      ) : (
        <>
          <h2>2. 分配属性与性格</h2>
          <p>天赋：{resolved.talents.map((t) => t.name).join('、')}</p>
          <h3>属性点：还剩 <span data-testid="points-left" className={left === 0 ? 'ok' : 'warn'}>{left}</span> 点（共 {resolved.totalPoints}，每项最多 {MAX_PER_ATTR}）</h3>
          <ul className="steppers">
            {ALLOCATED_ATTRS.map((key) => (
              <li key={key}><span>{ATTR_LABEL[key]}</span><Stepper label={ATTR_LABEL[key]} value={alloc[key]} min={0} max={Math.min(MAX_PER_ATTR, alloc[key] + left)} onChange={(value) => setAlloc({ ...alloc, [key]: value })} /></li>
            ))}
            <li><span>{ATTR_LABEL.spirit}</span><output>{INITIAL_SPIRIT}（固定）</output></li>
          </ul>
          <h3>性格：总和 <span data-testid="trait-sum" className={traitSum > cap ? 'warn' : 'ok'}>{traitSum}</span> / 上限 {cap}（每项 {TRAIT_MIN}～{TRAIT_MAX}）</h3>
          <ul className="steppers">
            {TRAITS.map((key) => (
              <li key={key}>
                <span>{TRAIT_INFO[key].label} <small className="muted">{TRAIT_INFO[key].negative} ⇠ ⇢ {TRAIT_INFO[key].positive}</small></span>
                <Stepper label={TRAIT_INFO[key].label} value={traits[key]} min={TRAIT_MIN} max={TRAIT_MAX} onChange={(value) => setTraits({ ...traits, [key]: value })} />
              </li>
            ))}
          </ul>
          <div className="row">
            <button type="button" onClick={() => setResolved(undefined)}>重选天赋</button>
            <button
              type="button"
              className="primary"
              disabled={busy || left !== 0 || traitSum > cap}
              onClick={() =>
                run(async () => {
                  const { id } = await postJson<{ id: string }>('/api/lives', { seed: offer.seed, talents: picked, allocation: alloc, traits })
                  localStorage.setItem(CURRENT_KEY, id)
                  navigate(`/life/${id}`)
                })
              }
            >
              开始人生
            </button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}
