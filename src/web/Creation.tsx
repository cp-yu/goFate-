import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api.ts'
import type { RuleConfig } from '../shared/types.ts'

export function Creation({ onCreated }: { onCreated: (branchId: string) => void }) {
  const [rules, setRules] = useState<RuleConfig | null>(null)
  const [name, setName] = useState('')
  const [gender, setGender] = useState('女')
  const [personality, setPersonality] = useState('')
  const [buffs, setBuffs] = useState<string[]>([])
  const [desire, setDesire] = useState(30)
  const [worldText, setWorldText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.rules().then(setRules)
  }, [])

  async function submitBirth(event: FormEvent) {
    event.preventDefault()
    if (!rules) return
    if (buffs.length > 3) {
      setError('开局 Buff 至多选择 3 个')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await api.createBirth(
        {
          kind: 'birth',
          name,
          gender,
          personality,
          buffs,
          desire
        },
        worldText.trim() === '' ? undefined : worldText
      )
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
      <p className="creation-hint">第一版从出生开始：经历 1～8 岁观察期后，9 岁起可介入。</p>
      {error && <p className="error" role="alert">{error}</p>}
      {rules && (
        <form onSubmit={submitBirth}>
          <label>
            姓名
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            性别
            <select value={gender} onChange={(event) => setGender(event.target.value)}>
              <option value="女">女</option>
              <option value="男">男</option>
              <option value="其他">其他</option>
            </select>
          </label>
          <label>
            性格
            <input
              value={personality}
              onChange={(event) => setPersonality(event.target.value)}
              required
              placeholder="自由描述角色的性格倾向"
            />
          </label>
          <fieldset>
            <legend>Buff（至多选 3 个）</legend>
            {rules.buffs.map((buff) => (
              <label key={buff.id}>
                <input
                  type="checkbox"
                  checked={buffs.includes(buff.id)}
                  onChange={(event) =>
                    setBuffs((current) => {
                      if (event.target.checked) {
                        if (current.length >= 3) {
                          setError('开局 Buff 至多选择 3 个')
                          return current
                        }
                        setError(null)
                        return [...current, buff.id]
                      }
                      return current.filter((id) => id !== buff.id)
                    })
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
          <label>
            世界文本（可选，导入后作为本局世界）
            <textarea
              value={worldText}
              onChange={(event) => setWorldText(event.target.value)}
              rows={4}
              placeholder="不填则使用默认世界"
            />
          </label>
          <button type="submit" disabled={busy || name.trim() === ''}>
            创建出生角色
          </button>
        </form>
      )}
    </section>
  )
}
