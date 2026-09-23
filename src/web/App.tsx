import { useState } from 'react'
import { Load } from './Load.tsx'
import { Creation } from './Creation.tsx'
import { Life } from './Life.tsx'

type View = { name: 'create' } | { name: 'load' } | { name: 'life'; branchId: string }

const BRANCH_STORAGE_KEY = 'gofate.branch'

function initialView(): View {
  try {
    const branchId = window.localStorage.getItem(BRANCH_STORAGE_KEY)
    if (branchId) return { name: 'life', branchId }
  } catch {
    // 隐私模式等场景下退回载入入口
  }
  return { name: 'load' }
}

export function App() {
  const [view, setView] = useState<View>(initialView)

  function enterLife(branchId: string) {
    try {
      window.localStorage.setItem(BRANCH_STORAGE_KEY, branchId)
    } catch {
      // 忽略存储失败，仅影响刷新恢复
    }
    setView({ name: 'life', branchId })
  }

  function leaveLife() {
    try {
      window.localStorage.removeItem(BRANCH_STORAGE_KEY)
    } catch {
      // 同上
    }
    setView({ name: 'load' })
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>goFate!</h1>
        <nav>
          <button type="button" onClick={() => setView({ name: 'create' })}>
            新建人生
          </button>
          <button type="button" onClick={() => setView({ name: 'load' })}>
            载入人生
          </button>
        </nav>
      </header>
      <main>
        {view.name === 'create' && <Creation onCreated={enterLife} />}
        {view.name === 'load' && <Load onLoaded={enterLife} />}
        {view.name === 'life' && <Life branchId={view.branchId} onLeave={leaveLife} />}
      </main>
    </div>
  )
}
