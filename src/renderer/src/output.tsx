import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { viewFor } from '../../shared/feeds'
import type { LiveState } from '../../shared/types'
import { LiveView } from './slides'
import { StageView } from './stage'
import './slide.css'

function Output() {
  const [live, setLive] = useState<LiveState | null>(null)
  useEffect(() => {
    const off = window.svitlo.onLive(setLive)
    void window.svitlo.getLive().then((s) => setLive((cur) => cur ?? s))
    return off
  }, [])
  if (!live) return null
  const own = /^#own-(\d+)$/.exec(location.hash)
  if (own) return <LiveView live={viewFor(live, Number(own[1]))} sound />
  return location.hash === '#stage' ? <StageView live={live} /> : <LiveView live={live} sound />
}

const style = document.createElement('style')
style.textContent = 'html,body,#root{margin:0;height:100%;background:#000;overflow:hidden;cursor:none;user-select:none}'
document.head.append(style)
createRoot(document.getElementById('root')!).render(<Output />)
