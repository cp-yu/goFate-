import { useEffect, useState } from 'react'
import { Create } from './Create.tsx'
import { Play } from './Play.tsx'

export function App() {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const id = /^\/life\/([^/]+)$/.exec(path)?.[1]
  return <main className="app">{id ? <Play key={id} id={id} /> : <Create />}</main>
}
