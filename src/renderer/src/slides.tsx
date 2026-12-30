import { createContext, Fragment, memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { formatTimer, timerValue } from '../../shared/timer'
import { defaultSettings } from '../../shared/defaults'
import type { NumberSpan } from '../../shared/paging'
import type { Alert, Backdrop, LiveState, ResolvedBackground, ResolvedElement, Slide, SlideLayout, Timer } from '../../shared/types'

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

export function BackgroundView({ background: b, dim = 0, still }: { background: ResolvedBackground; dim?: number; still: boolean }) {
  return (
    <div className="bg">
      {b.kind === 'color' && <div style={{ background: b.color }} />}
      {b.kind === 'gradient' && <div style={{ background: `linear-gradient(155deg, ${b.from}, ${b.to})` }} />}
      {b.kind === 'media' && <MediaView file={b.file} kind={b.mediaKind} sound={false} loop still={still} />}
      {dim > 0 && <div className="dim" style={{ background: `rgb(0 0 0 / ${dim})` }} />}
    </div>
  )
}

/** Поля, найбільший шрифт і міжрядковий інтервал із налаштувань */
export const LayoutContext = createContext<SlideLayout>(defaultSettings.layout)

/**
 * Підбирає найбільший розмір, за якого вміст не виходить за рамку.
 * fixed: бажаний розмір; тоді текст лише зменшується, якщо не вміщається.
 */
function useFit(box: RefObject<HTMLDivElement | null>, content: RefObject<HTMLDivElement | null>, fixed: number | null, max: number, keepLines: boolean, deps: unknown[]): void {
  useLayoutEffect(() => {
    const b = box.current!
    const c = content.current!
    const words = [...c.querySelectorAll<HTMLElement>('.words')]
    const fits = (size: number): boolean => {
      c.style.fontSize = `${size}cqh`
      return c.offsetHeight <= b.clientHeight && words.every((w) => w.scrollWidth <= w.clientWidth)
    }
    const largest = (limit: number): number => {
      if (fits(limit)) return limit
      let lo = 0.8
      let hi = limit
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2
        if (fits(mid)) lo = mid
        else hi = mid
      }
      return lo
    }
    const fit = (): void => {
      if (!b.clientHeight) return
      c.classList.remove('whole')
      let size = largest(fixed ?? max)
      if (fixed === null && keepLines) {
        // Рядки лишаються цілими, доки текст не стає помітно меншим.
        c.classList.add('whole')
        const whole = largest(max)
        if (whole >= size * 0.7) size = whole
        else c.classList.remove('whole')
      }
      c.style.fontSize = `${size}cqh`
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
  }, deps)
}

const FONTS: Record<string, string> = { sans: "'Golos Text Variable', sans-serif", serif: "'Literata Variable', serif" }
/** Шрифту з іншого комп'ютера тут може не бути: тоді діє вбудований. */
const fontFamily = (font: string): string => FONTS[font] ?? `"${font.replace(/["\\]/g, '')}", ${FONTS.sans}`

type TextSlide = Extract<Slide, { type: 'text' }>

export function TextView({ text, footer, theme, second, look, numbers, number }: Omit<TextSlide, 'type' | 'ref'> & { look?: TextSlide['ref'] }) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const fill = theme.fill ?? true
  const layout = useContext(LayoutContext)
  useFit(box, content, fill ? null : theme.size, layout.maxSize, !!layout.keepLines && text.includes('\n'), [text, footer, theme, fill, second?.text, second?.footer, second?.layout, look?.place, look?.size, number?.size, number?.font, layout.margin, layout.maxSize, layout.lineHeight, layout.keepLines])
  const caption = (f: string): ReactNode => (
    <div className={`footer ${look?.place === 'top' ? 'above' : ''}`} style={look && { fontSize: `${second ? look.size * 0.8 : look.size}cqh`, color: look.color || undefined, opacity: look.color ? 1 : undefined }}>{f}</div>
  )
  /** Номер вірша може мати свій розмір, шрифт і колір */
  const withNumbers = (t: string, spans?: NumberSpan[]): ReactNode => {
    if (!spans?.length || !number) return t
    const style = { fontSize: `${number.size / 100}em`, fontFamily: number.font ? fontFamily(number.font) : undefined, color: number.color || undefined }
    return spans.map(([from, to], i) => (
      <Fragment key={from}>
        {i === 0 && t.slice(0, from)}
        <span className="num" style={style}>{t.slice(from, to)}</span>
        {t.slice(to, spans[i + 1]?.[0])}
      </Fragment>
    ))
  }
  const block = (t: string, f: string, extra = '', spans?: NumberSpan[]): ReactNode => (
    <div className={`block ${extra}`}>
      {f && look?.place === 'top' && caption(f)}
      <div dir="auto" className="words" style={{ fontWeight: theme.weight ?? (theme.bold ? 700 : 450), textTransform: theme.uppercase ? 'uppercase' : 'none' }}>{withNumbers(t, spans)}</div>
      {f && look?.place !== 'top' && caption(f)}
    </div>
  )
  return (
    <div ref={box} className={`slide-text ${fill ? 'fill' : ''} ${theme.position}`} style={{ color: theme.textColor, fontFamily: fontFamily(theme.font), textShadow: theme.shadow ? `0 0.03em ${0.04 + theme.shadow * 0.22}em ${theme.shadowColor ?? '#000000'}, 0 0 ${theme.shadow * 0.08}em ${theme.shadowColor ?? '#000000'}` : undefined, textAlign: theme.align, inset: `${layout.margin * 1.15}cqh ${layout.margin}cqw`, ['--line' as string]: layout.lineHeight }}>
      <div ref={content} className={`content ${second ? second.layout : ''}`}>
        {block(text, footer, '', numbers)}
        {second && block(second.text, second.footer, 'second', second.numbers)}
      </div>
    </div>
  )
}

function ElementText({ el }: { el: Extract<ResolvedElement, { type: 'text' }> }) {
  const box = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useFit(box, content, el.size || null, 60, false, [el])
  return (
    <div
      ref={box}
      className={`el-text ${el.valign} font-${el.font}`}
      style={{ color: el.color, textAlign: el.align, fontWeight: el.bold ? 700 : 450, fontStyle: el.italic ? 'italic' : 'normal' }}
    >
      <div ref={content} className="content"><div dir="auto" className="words">{el.text}</div></div>
    </div>
  )
}

export function ElementView({ el, still, sound }: { el: ResolvedElement; still: boolean; sound: boolean }) {
  const frame: CSSProperties = { left: `${el.x}%`, top: `${el.y}%`, width: `${el.w}%`, height: `${el.h}%`, opacity: el.opacity }
  if (el.type === 'text') return <div className="el" style={{ ...frame, background: el.fill || undefined }}><ElementText el={el} /></div>
  if (el.type === 'shape') {
    return <div className="el" style={{ ...frame, background: el.color, borderRadius: el.shape === 'ellipse' ? '50%' : el.shape === 'round' ? '3cqh' : 0 }} />
  }
  return <div className={`el fit-${el.fit}`} style={frame}><MediaView file={el.file} kind={el.mediaKind} sound={sound} loop still={still} /></div>
}

function SlideBody({ slide, sound, still = false }: { slide: Slide; sound: boolean; still?: boolean }) {
  if (slide.type === 'text') return <TextView text={slide.text} footer={slide.footer} theme={slide.theme} second={slide.second} look={slide.ref} numbers={slide.numbers} number={slide.number} />
  if (slide.type === 'canvas') return <>{slide.elements.map((el) => <ElementView key={el.id} el={el} still={still} sound={sound} />)}</>
  return (
    <div className="bg full">
      <MediaView file={slide.file} kind={slide.mediaKind} sound={sound} loop={false} still={still} />
    </div>
  )
}

export const backgroundOf = (s: Slide | null): Backdrop | null =>
  s?.type === 'text' ? { background: s.theme.background, dim: s.theme.dim } : s?.type === 'canvas' ? { background: s.background, dim: 0 } : null

/** Нерухомий слайд для сітки: без анімацій і без відтворення відео. */
export const Thumb = memo(function Thumb({ slide }: { slide: Slide }) {
  const bg = backgroundOf(slide)
  return (
    <div className="stage">
      <div className="layer">
        {bg && <BackgroundView {...bg} still />}
        <SlideBody slide={slide} sound={false} still />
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

export function AlertView({ alert }: { alert: Alert }) {
  const { size = 4.6, opacity = 1, speed = 1, align = 'center' } = alert
  const run = `${Math.max(8, 6 + alert.text.length * 0.14) / speed}s`
  return (
    <div
      className={`alert ${alert.style} ${alert.position} at-${align}`}
      style={{ color: alert.textColor, background: alert.background, opacity, fontSize: `${size}cqh`, ['--run' as string]: run }}
    >
      {alert.scroll ? <span className="run">{alert.text}</span> : alert.text}
    </div>
  )
}

interface Shown<T> {
  id: string
  value: T
}

/** Тримає попередній стан, доки триває перехід. */
function useLayers<T>(id: string, value: T, ms: number): { current: Shown<T>; previous: Shown<T> | null } {
  const [state, setState] = useState<{ current: Shown<T>; previous: Shown<T> | null }>({ current: { id, value }, previous: null })
  if (state.current.id !== id) setState({ current: { id, value }, previous: state.current })
  useEffect(() => {
    if (!state.previous) return
    const t = setTimeout(() => setState((s) => ({ ...s, previous: null })), ms)
    return () => clearTimeout(t)
  }, [state.current.id, ms])
  return state.current.id === id ? state : { current: { id, value }, previous: state.current }
}

/** Те, що бачить зала. Один компонент для вікна виводу і для монітора оператора. */
export function LiveView({ live, sound }: { live: LiveState; sound: boolean }) {
  const { slide, transition } = live
  const ms = transition === 'cut' ? 0 : live.transitionMs
  // Після «Прибрати» тексту немає, а фон лишається. Медіа на весь екран фону не потребує.
  const back = slide ? backgroundOf(slide) : live.backdrop
  // Фон має власний ключ: між куплетами з однаковою темою він не блимає.
  const bg = useLayers(back ? JSON.stringify(back) : '', back, ms)
  const body = useLayers(slide ? JSON.stringify([live.key, slide]) : '', slide, ms)
  const enter = ms ? `enter-${transition}` : ''

  return (
    <LayoutContext.Provider value={live.layout}>
    <div className="stage" style={{ ['--ms' as string]: `${ms}ms` }}>
      {[bg.previous, bg.current].map(
        (l) =>
          l?.value && (
            <div key={l.id} data-live-bg className={`layer ${l === bg.current ? (ms ? 'enter-fade' : '') : bg.current.value ? '' : 'leave'}`}>
              <BackgroundView {...l.value} still={false} />
            </div>
          )
      )}
      {ms > 0 && body.previous?.value && (
        <div key={`out${body.previous.id}`} className="layer leave">
          <SlideBody slide={body.previous.value} sound={false} />
        </div>
      )}
      {body.current.value && (
        <div key={body.current.id} className={`layer ${enter}`} data-live-body>
          <SlideBody slide={body.current.value} sound={sound} />
        </div>
      )}
      {live.timer.onScreen && (
        <div className={`screen-timer ${slide ? 'small' : 'big'}`} style={slide ? undefined : { color: live.timer.color }}>
          <TimerText timer={live.timer} />
        </div>
      )}
      {live.alert && live.alert.target !== 'stage' && <AlertView key={JSON.stringify(live.alert)} alert={live.alert} />}
      <div className={`black ${live.black || live.blackout ? 'on' : ''}`} />
    </div>
    </LayoutContext.Provider>
  )
}
