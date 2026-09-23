import { useState } from 'react'
import { Load } from './Load.tsx'
import { Creation } from './Creation.tsx'
import { Life } from './Life.tsx'

type View = { name: 'create' } | { name: 'load' } | { name: 'life'; branchId: string }

export function App() {
  const [view, setView] = useState<View>({ name: 'load' })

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
        {view.name === 'create' && (
          <Creation
            onCreated={(branchId) => setView({ name: 'life', branchId })}
          />
        )}
        {view.name === 'load' && (
          <Load
            onLoaded={(branchId) => setView({ name: 'life', branchId })}
          />
        )}
        {view.name === 'life' && (
          <Life
            branchId={view.branchId}
            onLeave={() => setView({ name: 'load' })}
          />
        )}
      </main>
    </div>
  )
}
