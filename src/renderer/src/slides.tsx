import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatTimer, timerValue } from '../../shared/timer'
import type { Alert, LiveState, ResolvedTheme, Slide, Timer } from '../../shared/types'

export const mediaUrl = (file: string): string => `svitlo-media://media/${encodeURIComponent(file)}`

function MediaView({ file, kind, sound, loop, still }: {
  file: string
  kind: 'image' | 'video'
  sound: boolean
  loop: boolean
  still: boolean
}) {
  return kind === 'image' ? (
    <img src={mediaUrl(file)} alt="" draggable={false} />
  ) : (
    <video src={mediaUrl(file)} muted={!sound} loop={loop} autoPlay={!still} preload={still ? 'metadata' : 'auto'} playsInline />
  )
}

function BackgroundView({ theme, still }: { theme: ResolvedTheme; still: boolean }) {
  const b = theme.background
  return (
    <div className="bg">
      {b.kind === 'color' && <div style={{ background: b.color }} />}
      {b.kind === 'gradient' && <div style={{ background: `linear-gradient(155deg, ${b.from}, ${b.to})` }} />}
      {b.kind === 'media' && <MediaView file={b.file} kind={b.mediaKind} sound={false} loop still={still} />}
      {theme.dim > 0 && <div className="dim" style={{ background: `rgb(0 0 0 / ${theme.dim})` }} />}
    </div>
  )
}

/** Найбільший шрифт у режимі «на весь слайд», % висоти: одне слово не має перетворюватися на плакат. */
const MAX_SIZE = 24

/** Підбирає розмір так, щоб текст був якнайбільший і ніколи не виходив за край. */
export function TextView({ text, footer, theme }: { text: string; footer: string; theme: ResolvedTheme }) {
  const box = useRef<HTMLDivElement>(null)
  const words = useRef<HTMLDivElement>(null)
  const fill = theme.fill ?? true

  useLayoutEffect(() => {
    const b = box.current!
    const w = words.current!
    const fits = (size: number): boolean => {
      w.style.fontSize = `${size}cqh`
      // Не scrollHeight: у центрованому блоці він не враховує те, що вийшло за верхній край.
      const first = w.offsetTop
      const last = b.lastElementChild as HTMLElement
      return last.offsetTop + last.offsetHeight - first <= b.clientHeight && w.scrollWidth <= b.clientWidth
    }
    const largest = (max: number): number => {
      if (fits(max)) return max
      let lo = 1
      let hi = max
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2
        if (fits(mid)) lo = mid
        else hi = mid
      }
      return lo
    }
    const fit = (): void => {
      if (!b.clientHeight) return
      w.style.whiteSpace = 'pre-line'
      let size = largest(fill ? MAX_SIZE : theme.size)
      if (fill && text.includes('\n')) {
        // Рядки пісні краще не ламати, якщо через це текст не стає помітно меншим.
        w.style.whiteSpace = 'pre'
        const whole = largest(MAX_SIZE)
        if (whole >= size * 0.7) size = whole
        else w.style.whiteSpace = 'pre-line'
      }
      w.style.fontSize = `${size}cqh`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(b)
    let alive = true
    void document.fonts.ready.then(() => alive && fit())
    return () => {
      alive = false
      ro.disconnect()
    }
  }, [text, footer, theme, fill])

  return (
    <div
      ref={box}
      className={`slide-text ${fill ? 'fill' : ''} ${theme.position} font-${theme.font}`}
      style={{ color: theme.textColor, textAlign: theme.align }}
    >
      <div
        ref={words}
        className="words"
        style={{ fontWeight: theme.bold ? 700 : 450, textTransform: theme.uppercase ? 'uppercase' : 'none' }}
      >
        {text}
      </div>
      {footer && <div className="footer">{footer}</div>}
    </div>
  )
}

function SlideBody({ slide, sound }: { slide: Slide; sound: boolean }) {
  if (slide.type === 'text') return <TextView {...slide} />
  return (
    <div className="bg full">
      <MediaView file={slide.file} kind={slide.mediaKind} sound={sound} loop={false} still={false} />
    </div>
  )
}

/** Нерухомий слайд для сітки: без анімацій і без відтворення відео. */
export const Thumb = memo(function Thumb({ slide }: { slide: Slide }) {
  return (
    <div className="stage">
      <div className="layer">
        {slide.type === 'text' ? (
          <>
            <BackgroundView theme={slide.theme} still />
            <TextView {...slide} />
          </>
        ) : (
          <div className="bg full">
            <MediaView file={slide.file} kind={slide.mediaKind} sound={false} loop={false} still />
          </div>
        )}
      </div>
    </div>
  )
})

export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [active])
  return active ? now : Date.now()
}

export function TimerText({ timer }: { timer: Timer }) {
  const value = timerValue(timer, useNow(timer.running || timer.kind === 'until'))
  return <span className={value < 0 ? 'over' : undefined}>{formatTimer(value, timer.kind)}</span>
}

function AlertView({ alert }: { alert: Alert }) {
  const run = `${Math.max(8, 6 + alert.text.length * 0.14)}s`
  return (
    <div
      className={`alert ${alert.style} ${alert.position}`}
      style={{ color: alert.textColor, background: alert.background, ['--run' as string]: run }}
    >
      {alert.scroll ? <span className="run">{alert.text}</span> : alert.text}
    </div>
  )
}

interface Shown {
  id: string
  slide: Slide | null
}

/** Тримає попередній стан, доки триває перехід. */
function useLayers(id: string, slide: Slide | null, ms: number): { current: Shown; previous: Shown | null } {
  const [state, setState] = useState<{ current: Shown; previous: Shown | null }>({ current: { id, slide }, previous: null })
  if (state.current.id !== id) setState({ current: { id, slide }, previous: state.current })
  useEffect(() => {
    if (!state.previous) return
    const t = setTimeout(() => setState((s) => ({ ...s, previous: null })), ms)
    return () => clearTimeout(t)
  }, [state.current.id, ms])
  return state.current.id === id ? state : { current: { id, slide }, previous: state.current }
}

/** Те, що бачить зала. Один компонент для вікна виводу і для монітора оператора. */
export function LiveView({ live, sound }: { live: LiveState; sound: boolean }) {
  const { slide, transition } = live
  const ms = transition === 'cut' ? 0 : live.transitionMs
  const theme = slide?.type === 'text' ? slide.theme : null
  // Фон має власний ключ: між куплетами з однаковою темою він не блимає.
  const bg = useLayers(theme ? JSON.stringify([theme.background, theme.dim]) : '', theme ? slide : null, ms)
  const body = useLayers(slide ? JSON.stringify([live.key, slide]) : '', slide, ms)
  const enter = ms ? `enter-${transition}` : ''

  return (
    <div className="stage" style={{ ['--ms' as string]: `${ms}ms` }}>
      {[bg.previous, bg.current].map(
        (l) =>
          l?.slide?.type === 'text' && (
            <div key={l.id} className={`layer ${l === bg.current ? (ms ? 'enter-fade' : '') : bg.current.slide ? '' : 'leave'}`}>
              <BackgroundView theme={l.slide.theme} still={false} />
            </div>
          )
      )}
      {ms > 0 && body.previous?.slide && (
        <div key={`out${body.previous.id}`} className="layer leave">
          <SlideBody slide={body.previous.slide} sound={false} />
        </div>
      )}
      {body.current.slide && (
        <div key={body.current.id} className={`layer ${enter}`} data-live-body>
          <SlideBody slide={body.current.slide} sound={sound} />
        </div>
      )}
      {live.timer.onScreen && (
        <div className={`screen-timer ${slide ? 'small' : 'big'}`}>
          <TimerText timer={live.timer} />
        </div>
      )}
      {live.alert && <AlertView key={JSON.stringify(live.alert)} alert={live.alert} />}
      <div className={`black ${live.black ? 'on' : ''}`} />
    </div>
  )
}
