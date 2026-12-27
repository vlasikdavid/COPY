import { t } from '../../shared/i18n'
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Bold, Circle, Copy, Image, Italic, Plus, Square, Trash2, Type, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Background, CustomDeck, CustomSlide, MediaItem, SlideElement } from '../../shared/types'
import { resolveSlide } from './deck'
import { BackgroundView, ElementView, Thumb } from './slides'
import { Check, Field, Modal, Segmented } from './ui'

type TextEl = Extract<SlideElement, { type: 'text' }>
const id = (): string => crypto.randomUUID()

const text = (p: Partial<TextEl>): TextEl => ({
  id: id(), type: 'text', x: 8, y: 35, w: 84, h: 30, opacity: 1, text: t('library.text'), color: '#ffffff', size: 0, font: 'sans',
  bold: true, italic: false, align: 'center', valign: 'center', fill: '', ...p
})
const NIGHT: Background = { kind: 'gradient', from: '#14182c', to: '#33406b' }
const slide = (elements: SlideElement[], background: Background = NIGHT): CustomSlide => ({ id: id(), background, elements })

const templates = (): [string, () => CustomSlide][] => [
  [t('editor.heading'), () => slide([text({ text: t('editor.sermonTopic'), y: 28, h: 30 }), text({ text: t('editor.speakerName'), y: 62, h: 9, bold: false, opacity: 0.8 })])],
  [t('editor.headingAndText'), () => slide([
    text({ text: t('editor.heading'), x: 6, y: 6, w: 88, h: 16, align: 'left' }),
    text({ text: t('editor.firstThoughtSecondThoughtThird'), x: 6, y: 27, w: 88, h: 64, align: 'left', valign: 'top', bold: false })
  ])],
  [t('editor.twoColumns'), () => slide([
    text({ text: t('editor.heading'), x: 6, y: 6, w: 88, h: 16 }),
    text({ text: t('editor.leftColumn'), x: 6, y: 27, w: 42, h: 64, align: 'left', valign: 'top', bold: false }),
    text({ text: t('editor.rightColumn'), x: 52, y: 27, w: 42, h: 64, align: 'left', valign: 'top', bold: false })
  ])],
  [t('editor.blank'), () => slide([])]
]

export const newDeck = (): CustomDeck => ({ id: id(), title: t('library.newSlides'), slides: [templates()[0][1]()] })

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
/** Притягує до країв, середини та сітки в 1%. */
const snap = (v: number, size: number, free: boolean): number => {
  if (free) return v
  for (const [edge, target] of [[v, 0], [v + size, 100], [v + size / 2, 50]]) if (Math.abs(edge - target) < 1.2) return v + target - edge
  return Math.round(v)
}

export function SlideEditor({ deck, media, onSave, onDelete, onImport, onClose }: {
  deck: CustomDeck
  media: MediaItem[]
  onSave: (d: CustomDeck) => void
  onDelete: ((d: CustomDeck) => void) | null
  onImport: () => Promise<MediaItem[]>
  onClose: () => void
}) {
  const [draft, setDraft] = useState(deck)
  const [past, setPast] = useState<CustomDeck[]>([])
  const [current, setCurrent] = useState(deck.slides[0]?.id ?? '')
  const [selected, setSelected] = useState<string | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const lastTag = useRef('')

  const page = draft.slides.find((s) => s.id === current) ?? draft.slides[0]
  const el = page?.elements.find((e) => e.id === selected)
  const resolved = useMemo(() => (page ? resolveSlide(page, media) : null), [page, media])

  /** tag об'єднує дрібні зміни одного виду (набір тексту, перетягування) в один крок скасування. */
  const change = (next: CustomDeck, tag = ''): void => {
    if (!tag || tag !== lastTag.current) setPast((p) => [...p.slice(-49), draft])
    lastTag.current = tag
    setDraft(next)
  }
  const undo = (): void => {
    const last = past[past.length - 1]
    if (!last) return
    lastTag.current = ''
    setPast(past.slice(0, -1))
    setDraft(last)
  }
  const setPage = (p: Partial<CustomSlide>, tag = ''): void =>
    change({ ...draft, slides: draft.slides.map((s) => (s.id === page.id ? { ...s, ...p } : s)) }, tag)
  const setEl = (p: Partial<SlideElement>, tag = ''): void => {
    if (el) setPage({ elements: page.elements.map((e) => (e.id === el.id ? ({ ...e, ...p } as SlideElement) : e)) }, tag && `${tag}:${el.id}`)
  }
  const add = (e: SlideElement): void => {
    setPage({ elements: [...page.elements, e] })
    setSelected(e.id)
  }
  const remove = (): void => {
    if (!el) return
    setPage({ elements: page.elements.filter((e) => e.id !== el.id) })
    setSelected(null)
  }
  const order = (dir: 1 | -1): void => {
    const i = page.elements.findIndex((e) => e.id === selected)
    const j = i + dir
    if (i < 0 || j < 0 || j >= page.elements.length) return
    const elements = [...page.elements]
    ;[elements[i], elements[j]] = [elements[j], elements[i]]
    setPage({ elements })
  }
  const addSlide = (s: CustomSlide): void => {
    const at = draft.slides.findIndex((x) => x.id === page?.id) + 1
    change({ ...draft, slides: [...draft.slides.slice(0, at), s, ...draft.slides.slice(at)] })
    setCurrent(s.id)
    setSelected(null)
  }
  const moveSlide = (dir: 1 | -1): void => {
    const i = draft.slides.findIndex((s) => s.id === page.id)
    const slides = [...draft.slides]
    if (!slides[i + dir]) return
    ;[slides[i], slides[i + dir]] = [slides[i + dir], slides[i]]
    change({ ...draft, slides })
  }
  const removeSlide = (): void => {
    const i = draft.slides.findIndex((s) => s.id === page.id)
    const slides = draft.slides.filter((s) => s.id !== page.id)
    change({ ...draft, slides })
    setCurrent(slides[Math.min(i, slides.length - 1)]?.id ?? '')
    setSelected(null)
  }
  const place = (mediaId: string): void => add({ id: id(), type: 'image', x: 25, y: 20, w: 50, h: 60, opacity: 1, mediaId, fit: 'contain' })
  const addImage = async (): Promise<void> => {
    const items = await onImport()
    if (items[0]) place(items[0].id)
  }

  const drag = (e: PointerEvent, target: SlideElement, mode: 'move' | 'size'): void => {
    e.stopPropagation()
    if (e.button !== 0) return
    setSelected(target.id)
    const box = canvas.current!.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY }
    const node = e.currentTarget as HTMLElement
    node.setPointerCapture(e.pointerId)
    const before = draft
    let moved = false
    const move = (ev: globalThis.PointerEvent): void => {
      const dx = ((ev.clientX - start.x) / box.width) * 100
      const dy = ((ev.clientY - start.y) / box.height) * 100
      if (!moved && Math.abs(dx) + Math.abs(dy) < 0.4) return
      if (!moved) setPast((p) => [...p.slice(-49), before])
      moved = true
      lastTag.current = ''
      const p =
        mode === 'move'
          ? { x: clamp(snap(target.x + dx, target.w, ev.altKey), 2 - target.w, 98), y: clamp(snap(target.y + dy, target.h, ev.altKey), 2 - target.h, 98) }
          : { w: clamp(Math.round(target.w + dx), 3, 100), h: clamp(Math.round(target.h + dy), 3, 100) }
      setDraft({
        ...before,
        slides: before.slides.map((s) => (s.id === page.id ? { ...s, elements: s.elements.map((x) => (x.id === target.id ? { ...x, ...p } : x)) } : s))
      })
    }
    const up = (): void => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
      e.preventDefault()
      return undo()
    }
    if (!el) return
    const d = e.shiftKey ? 5 : 1
    const step: Record<string, Partial<SlideElement>> = {
      ArrowLeft: { x: el.x - d }, ArrowRight: { x: el.x + d }, ArrowUp: { y: el.y - d }, ArrowDown: { y: el.y + d }
    }
    if (step[e.code]) setEl(step[e.code], 'nudge')
    else if (e.code === 'Delete' || e.code === 'Backspace') remove()
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const fn = (e: KeyboardEvent): void => keys.current(e)
    window.addEventListener('keydown', fn)
    return () => window.removeEventListener('keydown', fn)
  }, [])

  const close = async (): Promise<void> => {
    if (draft === deck || (await window.svitlo.confirm(t('dialogs.closeWithoutSaving'), t('main.close')))) onClose()
  }
  const bg = page?.background
  const setBg = (background: Background, tag = ''): void => setPage({ background }, tag)

  return (
    <Modal
      full
      title={t('main.slides')}
      onClose={() => void close()}
      footer={
        <>
          {onDelete && (
            <button className="danger" onClick={async () => (await window.svitlo.confirm(t('editor.deleteTheSlides', { p0: deck.title }), t('main.delete'))) && onDelete(deck)}>{t('main.delete')}</button>
          )}
          <button className="end" onClick={() => void close()}>{t('dialogs.cancel')}</button>
          <button className="primary" disabled={!draft.title.trim() || !draft.slides.length} onClick={() => onSave({ ...draft, title: draft.title.trim() })}>{t('dialogs.save')}</button>
        </>
      }
    >
      <div className="editor">
        <div className="editor-slides">
          <input aria-label={t('editor.slidesTitle')} value={draft.title} onChange={(e) => change({ ...draft, title: e.target.value }, 'title')} />
          <ol>
            {draft.slides.map((s, i) => (
              <li key={s.id}>
                <button aria-pressed={s.id === page?.id} aria-label={t('editor.slide', { p0: i + 1 })} onClick={() => { setCurrent(s.id); setSelected(null) }}>
                  <span className="thumb"><Thumb slide={resolveSlide(s, media)} /></span>
                </button>
              </li>
            ))}
          </ol>
          <div className="tools">
            <button className="icon" aria-label={t('editor.moveSlideUp')} disabled={!page} onClick={() => moveSlide(-1)}><ArrowUp size={16} /></button>
            <button className="icon" aria-label={t('editor.moveSlideDown')} disabled={!page} onClick={() => moveSlide(1)}><ArrowDown size={16} /></button>
            <button className="icon" aria-label={t('editor.duplicateSlide')} disabled={!page} onClick={() => addSlide({ ...page, id: id(), elements: page.elements.map((e) => ({ ...e, id: id() })) })}><Copy size={16} /></button>
            <button className="icon" aria-label={t('editor.deleteSlide')} disabled={!page} onClick={removeSlide}><Trash2 size={16} /></button>
          </div>
          <p className="hint">{t('editor.addASlide')}</p>
          {templates().map(([name, make]) => <button key={name} onClick={() => addSlide(make())}><Plus size={15} />{name}</button>)}
        </div>

        <div className="editor-main">
          <div className="tools">
            <button disabled={!page} onClick={() => add(text({}))}><Type size={16} />{t('library.text')}</button>
            <button disabled={!page} onClick={() => void addImage()}><Image size={16} />{t('editor.imageOrVideo')}</button>
            {media.length > 0 && (
              <select className="from-media" aria-label={t('editor.fromMedia')} disabled={!page} value="" onChange={(e) => place(e.target.value)}>
                <option value="">{t('editor.fromMedia')}</option>
                {media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
            <button disabled={!page} onClick={() => add({ id: id(), type: 'shape', shape: 'round', x: 30, y: 35, w: 40, h: 30, opacity: 0.8, color: '#f2b84b' })}><Square size={16} />{t('editor.rectangle')}</button>
            <button disabled={!page} onClick={() => add({ id: id(), type: 'shape', shape: 'ellipse', x: 39, y: 30, w: 22.5, h: 40, opacity: 0.8, color: '#f2b84b' })}><Circle size={16} />{t('editor.circle')}</button>
            <button className="end" disabled={!past.length} onClick={undo}><Undo2 size={16} />{t('editor.undo')}</button>
          </div>
          {page && resolved?.type === 'canvas' && (
            <div className="canvas-wrap">
              <div className="canvas" ref={canvas} onPointerDown={() => setSelected(null)}>
                <div className="stage">
                  <div className="layer">
                    <BackgroundView background={resolved.background} still />
                    {resolved.elements.map((e) => <ElementView key={e.id} el={e} still sound={false} />)}
                  </div>
                </div>
                {page.elements.map((e) => (
                  <div
                    key={e.id}
                    data-handle={e.type}
                    className={`handle ${e.id === selected ? 'on' : ''}`}
                    style={{ left: `${e.x}%`, top: `${e.y}%`, width: `${e.w}%`, height: `${e.h}%` }}
                    onPointerDown={(ev) => drag(ev, e, 'move')}
                  >
                    {e.id === selected && <span className="grip" onPointerDown={(ev) => drag(ev, e, 'size')} />}
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="hint">{t('editor.dragItemsWithTheMouse')}</p>
        </div>

        <div className="editor-props">
          {el ? (
            <>
              {el.type === 'text' && (
                <>
                  <Field label={t('library.text')}><textarea rows={5} value={el.text} onChange={(e) => setEl({ text: e.target.value }, 'text')} /></Field>
                  <Check label={t('editor.largestSizeThatFits')} checked={el.size === 0} onChange={(v) => setEl({ size: v ? 0 : 8 })} />
                  {el.size > 0 && <Field label={t('editor.size', { p0: el.size })}><input type="range" min={2} max={40} step={0.5} value={el.size} onChange={(e) => setEl({ size: Number(e.target.value) }, 'size')} /></Field>}
                  <div className="tools">
                    <button className="icon toggle" aria-label={t('dialogs.bold')} aria-pressed={el.bold} onClick={() => setEl({ bold: !el.bold })}><Bold size={16} /></button>
                    <button className="icon toggle" aria-label={t('editor.italic')} aria-pressed={el.italic} onClick={() => setEl({ italic: !el.italic })}><Italic size={16} /></button>
                    {([['left', AlignLeft, t('dialogs.left')], ['center', AlignCenter, t('dialogs.centre')], ['right', AlignRight, t('editor.right')]] as const).map(([a, Icon, label]) => (
                      <button key={a} className="icon toggle" aria-label={label} aria-pressed={el.align === a} onClick={() => setEl({ align: a })}><Icon size={16} /></button>
                    ))}
                  </div>
                  <Segmented label={t('editor.textPosition')} value={el.valign} onChange={(valign) => setEl({ valign })} options={[['top', t('dialogs.top')], ['center', t('editor.centre')], ['bottom', t('dialogs.bottom')]]} />
                  <Segmented label={t('dialogs.font')} value={el.font} onChange={(font) => setEl({ font })} options={[['sans', t('dialogs.sansSerif')], ['serif', t('dialogs.serif')]]} />
                  <Field label={t('dialogs.textColour')}><input type="color" value={el.color} onChange={(e) => setEl({ color: e.target.value }, 'color')} /></Field>
                  <Check label={t('editor.backing')} checked={!!el.fill} onChange={(v) => setEl({ fill: v ? '#000000' : '' })} />
                  {el.fill && <Field label={t('editor.backingColour')}><input type="color" value={el.fill} onChange={(e) => setEl({ fill: e.target.value }, 'fill')} /></Field>}
                </>
              )}
              {el.type === 'shape' && <Field label={t('dialogs.colour')}><input type="color" value={el.color} onChange={(e) => setEl({ color: e.target.value }, 'color')} /></Field>}
              {el.type === 'image' && (
                <>
                  <Field label={t('dialogs.file')}><select value={el.mediaId} onChange={(e) => setEl({ mediaId: e.target.value })}>{media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
                  <Segmented label={t('editor.fit')} value={el.fit} onChange={(fit) => setEl({ fit })} options={[['contain', t('editor.whole')], ['cover', t('editor.fill')]]} />
                </>
              )}
              <Field label={t('editor.opacity', { p0: Math.round(el.opacity * 100) })}><input type="range" min={0.05} max={1} step={0.05} value={el.opacity} onChange={(e) => setEl({ opacity: Number(e.target.value) }, 'opacity')} /></Field>
              <div className="tools">
                <button onClick={() => order(1)}>{t('editor.forward')}</button>
                <button onClick={() => order(-1)}>{t('editor.backward')}</button>
                <button className="icon end" aria-label={t('editor.deleteItem')} onClick={remove}><Trash2 size={16} /></button>
              </div>
            </>
          ) : (
            bg && (
              <>
                <h3>{t('editor.slideBackground')}</h3>
                <Segmented
                  label={t('dialogs.background')}
                  value={bg.kind}
                  options={[['color', t('dialogs.colour')], ['gradient', t('dialogs.gradient')], ['media', t('dialogs.file')]]}
                  onChange={(kind) => {
                    if (kind === 'color') setBg({ kind, color: '#101820' })
                    if (kind === 'gradient') setBg({ kind, from: '#14182c', to: '#33406b' })
                    if (kind === 'media' && media[0]) setBg({ kind, mediaId: media[0].id })
                  }}
                />
                {bg.kind === 'color' && <input type="color" aria-label={t('dialogs.backgroundColour')} value={bg.color} onChange={(e) => setBg({ kind: 'color', color: e.target.value }, 'bg')} />}
                {bg.kind === 'gradient' && (
                  <span className="pair">
                    <input type="color" aria-label={t('dialogs.gradientStart')} value={bg.from} onChange={(e) => setBg({ ...bg, from: e.target.value }, 'bg')} />
                    <input type="color" aria-label={t('dialogs.gradientEnd')} value={bg.to} onChange={(e) => setBg({ ...bg, to: e.target.value }, 'bg')} />
                  </span>
                )}
                {bg.kind === 'media' && <select aria-label={t('dialogs.backgroundFile')} value={bg.mediaId} onChange={(e) => setBg({ kind: 'media', mediaId: e.target.value })}>{media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>}
                <button onClick={() => void onImport().then((items) => items[0] && setBg({ kind: 'media', mediaId: items[0].id }))}><Image size={16} />{t('image.add')}</button>
                <button onClick={() => change({ ...draft, slides: draft.slides.map((s) => ({ ...s, background: bg })) })}>{t('editor.applyToAllSlides')}</button>
                <p className="hint">{t('editor.clickAnItemOnThe')}</p>
              </>
            )
          )}
        </div>
      </div>
    </Modal>
  )
}
