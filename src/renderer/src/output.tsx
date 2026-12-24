import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { LiveState, ResolvedTheme, Slide } from '../../shared/types'
import { LiveView, TextView, TimerText, useNow } from './slides'
import './slide.css'

const words = (s: Slide | null): string => {
  if (!s) return ''
  if (s.type === 'media') return s.name
  if (s.type === 'text') return s.text
  return s.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('\n')
}

const stageTheme: ResolvedTheme = {
  id: 'stage', name: '', background: { kind: 'color', color: '#000000' }, dim: 0, textColor: '#ffffff',
  font: 'sans', size: 17, bold: true, uppercase: false, align: 'left', position: 'top'
}

/** Екран для ведучих: поточний текст, наступний, годинник і таймер. */
function Confidence({ live }: { live: LiveState }) {
  const now = useNow(true)
  return (
    <div className="confidence">
      <header>
        <span>{live.stage.clock && new Date(now).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit' })}</span>
        {live.stage.timer && (live.timer.running || live.timer.accumulatedMs > 0) && <TimerText timer={live.timer} />}
      </header>
      <div className="now"><TextView text={words(live.slide)} footer="" theme={stageTheme} /></div>
      {live.stage.next && <div className="then">{words(live.next)}</div>}
      {live.blackout && <div className="black on" />}
      {live.alert && live.alert.target !== 'main' && !live.blackout && (
        <div className="note" style={{ color: live.alert.textColor, background: live.alert.background }}>
          {live.alert.text}
        </div>
      )}
    </div>
  )
}

function Output() {
  const [live, setLive] = useState<LiveState | null>(null)
  useEffect(() => {
    const off = window.svitlo.onLive(setLive)
    void window.svitlo.getLive().then((s) => setLive((cur) => cur ?? s))
    return off
  }, [])
  if (!live) return null
  return location.hash === '#stage' ? <Confidence live={live} /> : <LiveView live={live} sound />
}

const style = document.createElement('style')
style.textContent = 'html,body,#root{margin:0;height:100%;background:#000;overflow:hidden;cursor:none;user-select:none}'
document.head.append(style)
createRoot(document.getElementById('root')!).render(<Output />)
