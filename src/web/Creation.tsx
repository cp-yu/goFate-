import { useEffect, useState, type FormEvent } from 'react'
import { api, type SeedOptionView } from './api.ts'
import type { RuleConfig } from '../shared/types.ts'

export function Creation({ onCreated }: { onCreated: (branchId: string) => void }) {
  const [rules, setRules] = useState<RuleConfig | null>(null)
  const [seeds, setSeeds] = useState<SeedOptionView[]>([])
  const [mode, setMode] = useState<'birth' | 'seed'>('birth')
  const [name, setName] = useState('')
  const [personality, setPersonality] = useState('')
  const [buffs, setBuffs] = useState<string[]>([])
  const [desire, setDesire] = useState(30)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.rules().then((config) => {
      setRules(config)
      setPersonality((current) => current || config.personalities[0] || '')
    })
    api.seeds().then(setSeeds)
  }, [])

  async function submitBirth(event: FormEvent) {
    event.preventDefault()
    if (!rules) return
    setBusy(true)
    setError(null)
    try {
      const result = await api.createBirth({
        kind: 'birth',
        name,
        personality,
        buffs,
        desire
      })
      onCreated(result.branchId)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  async function submitSeed(seedId: string) {
    setBusy(true)
    setError(null)
    try {
      const result = await api.createSeed(seedId)
      onCreated(result.branchId)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="creation-page">
      <h2>新建人生</h2>
      <div className="mode-switch">
        <button type="button" className={mode === 'birth' ? 'active' : ''} onClick={() => setMode('birth')}>
          出生开局
        </button>
        <button type="button" className={mode === 'seed' ? 'active' : ''} onClick={() => setMode('seed')}>
          成年 Seed
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {mode === 'birth' && rules && (
        <form onSubmit={submitBirth}>
          <label>
            姓名
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            性格
            <select value={personality} onChange={(event) => setPersonality(event.target.value)}>
              {rules.personalities.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Buff</legend>
            {rules.buffs.map((buff) => (
              <label key={buff.id}>
                <input
                  type="checkbox"
                  checked={buffs.includes(buff.id)}
                  onChange={(event) =>
                    setBuffs((current) =>
                      event.target.checked ? [...current, buff.id] : current.filter((id) => id !== buff.id)
                    )
                  }
                />
                {buff.name}（{buff.description}）
              </label>
            ))}
          </fieldset>
          <label>
            心想事成度（0–{rules.desireMax}）
            <input
              type="number"
              min={0}
              max={rules.desireMax}
              value={desire}
              onChange={(event) => setDesire(Number(event.target.value))}
            />
          </label>
          <button type="submit" disabled={busy || name.trim() === ''}>
            创建出生角色
          </button>
        </form>
      )}
      {mode === 'seed' && (
        <ul className="seed-list">
          {seeds.map((seed) => (
            <li key={seed.seedId}>
              {seed.name}（{seed.age} 岁）
              <button type="button" disabled={busy} onClick={() => submitSeed(seed.seedId)}>
                以此 Seed 开局
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
