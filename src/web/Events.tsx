import { useRef, useState } from 'react'
import { api } from './api.ts'

export function Events({ branchId }: { branchId: string }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function exportEvents() {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/branches/${branchId}/events-export`, { credentials: 'same-origin' })
      if (!response.ok) throw new Error('导出失败')
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `gofate-events-${branchId}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      setMessage('事件文件已导出。')
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '导出失败')
    } finally {
      setBusy(false)
    }
  }

  async function importEvents(file: File) {
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const text = await file.text()
      const parsed: unknown = JSON.parse(text)
      const result = await api.importEvents(branchId, parsed)
      setMessage(`已导入 ${result.imported} 个候选事件。`)
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : '导入失败')
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  return (
    <div className="events">
      <h3>事件交换</h3>
      {message && <p className="hint" role="status">{message}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="events-buttons">
        <button type="button" disabled={busy} onClick={exportEvents}>
          导出本人生事件
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void importEvents(file)
          }}
        />
      </div>
      <p className="hint">导入的事件只是候选，未来匹配时才可能发生。</p>
    </div>
  )
}
