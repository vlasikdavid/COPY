import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { t } from '../../shared/i18n'
import { fitBox, NEXT_COUNT, STAGE_BLOCKS, stageOf, stagePreset, startOf, type StageBlock, type NextUnit, type StageBlockId, type StageOptions, type StagePreset } from '../../shared/stage'
import { formatTimer, timerValue } from '../../shared/timer'
import type { LiveState, Slide } from '../../shared/types'
import { LayoutContext, TextView, useNow } from './slides'
import { FontSelect } from './textstyle'
import { Check, Field, Segmented } from './ui'

const words = (s: Slide | null): string => {
  if (!s) return ''
  if (s.type === 'media') return s.name
  if (s.type === 'text') return s.text
  return s.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('\n')
}
/** Найбільший шрифт для блоків, які підбирають розмір самі, % екрана */
const MAX = 30

function Block({ id, block: b, stage, text, over }: { id: StageBlockId; block: StageBlock; stage: StageOptions; text: string; over?: boolean }) {
  // TextView рахує розміри від свого контейнера, а налаштування задано від усього екрана.
  const k = 100 / b.h
  const layout = useMemo(() => ({ margin: 1.5, maxSize: MAX * k, lineHeight: 1.25 }), [k])
  return (
    <div className={`stage-block ${id}`} style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, background: b.fill || undefined }}>
      {text && (
        <LayoutContext.Provider value={layout}>
          <TextView
            text={text} footer=""
            theme={{
              id, name: '', background: { kind: 'color', color: '#000000' }, dim: 0, textColor: over ? '#ff8a80' : b.color, font: stage.font, fill: b.size === 0, size: b.size * k,
              bold: b.bold, uppercase: stage.uppercase && id !== 'clock' && id !== 'timer', align: b.align as 'left', position: id === 'now' || id === 'next' ? 'top' : 'center'
            }}
          />
        </LayoutContext.Provider>
      )}
    </div>
  )
}

/** Екран для ведучих. sample: у налаштуваннях показує приклад там, де зараз порожньо; message: і зразок повідомлення. */
export function StageView({ live, sample = false, message = false }: { live: LiveState; sample?: boolean; message?: boolean }) {
  const now = useNow(true)
  const stage = useMemo(() => stageOf(live.stage), [live.stage])
  const { timer, slide, alert } = live
  const left = timerValue(timer, now)
  const counting = timer.running || timer.accumulatedMs > 0
  const texts: Record<StageBlockId, string> = {
    now: words(slide) || (sample ? t('set.sample1') : ''),
    next: startOf(words(live.next) || (sample ? t('stage.sampleNext') : ''), stage.nextUnit, stage.nextCount),
    title: slide ? (slide.type === 'text' && slide.footer) || live.title || '' : sample ? t('stage.sampleTitle') : '',
    clock: new Date(now).toLocaleTimeString('uk', { hour: '2-digit', minute: '2-digit', ...(stage.seconds ? { second: '2-digit' } : {}) }),
    timer: counting ? formatTimer(left, timer.kind) : sample ? '4:59' : '',
    message: alert && alert.target !== 'main' ? alert.text : message ? t('main.message') : ''
  }
  return (
    <div className="confidence" style={{ background: stage.background }}>
      {STAGE_BLOCKS.map((id) => {
        const b = stage.blocks[id]
        // Порожнє повідомлення не має лишати на екрані кольорову смугу.
        if (!b.on || (id === 'message' && !texts.message)) return null
        return <Block key={id} id={id} block={b} stage={stage} text={texts[id]} over={id === 'timer' && counting && left < 0} />
      })}
      {live.blackout && !sample && <div className="black on" />}
    </div>
  )
}

const names = (): Record<StageBlockId, string> => ({
  now: t('stage.now'), next: t('set.stageNext'), title: t('stage.title'), clock: t('set.stageClock'), timer: t('set.stageTimer'), message: t('main.message')
})

export function StageEditor({ value, live, onChange }: { value: StageOptions; live: LiveState; onChange: (s: StageOptions) => void }) {
  const saved = stageOf(value)
  // Під час перетягування змінюється лише чернетка: на екран ведучих іде готове положення.
  const [draft, setDraft] = useState<StageOptions | null>(null)
  const stage = draft ?? saved
  const [selected, setSelected] = useState<StageBlockId>('now')
  const box = useRef<HTMLDivElement>(null)
  const b = stage.blocks[selected]
  const withBlock = (id: StageBlockId, p: Partial<StageBlock>): StageOptions => ({ ...saved, blocks: { ...saved.blocks, [id]: fitBox({ ...saved.blocks[id], ...p }) } })
  const set = (p: Partial<StageBlock>): void => onChange(withBlock(selected, p))

  const drag = (e: PointerEvent, id: StageBlockId, mode: 'move' | 'size'): void => {
    e.stopPropagation()
    if (e.button !== 0) return
    setSelected(id)
    const area = box.current!.getBoundingClientRect()
    const from = saved.blocks[id]
    const start = { x: e.clientX, y: e.clientY }
    const node = e.currentTarget as HTMLElement
    node.setPointerCapture(e.pointerId)
    let last: StageOptions | null = null
    const move = (ev: globalThis.PointerEvent): void => {
      const dx = Math.round(((ev.clientX - start.x) / area.width) * 100)
      const dy = Math.round(((ev.clientY - start.y) / area.height) * 100)
      const p = mode === 'move' ? { x: from.x + dx, y: from.y + dy } : { w: Math.min(100 - from.x, from.w + dx), h: Math.min(100 - from.y, from.h + dy) }
      setDraft((last = withBlock(id, p)))
    }
    const up = (): void => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
      if (last) onChange(last)
      setDraft(null)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
  }
  const presets: [StagePreset, string][] = [['standard', t('stage.standard')], ['side', t('stage.side')], ['big', t('stage.big')], ['timer', t('stage.timer')]]
  return (
    <>
      <p className="hint">{t('stage.hint')}</p>
      <div className="choices" role="group" aria-label={t('stage.presets')}>
        {presets.map(([id, label]) => <button key={id} onClick={() => onChange({ ...stagePreset(id), nextUnit: saved.nextUnit, nextCount: saved.nextCount })}>{label}</button>)}
      </div>
      <div className="stage-editor" ref={box}>
        <StageView live={{ ...live, stage }} sample message={selected === 'message'} />
        {STAGE_BLOCKS.filter((id) => stage.blocks[id].on && (id !== 'message' || selected === id)).map((id) => {
          const r = stage.blocks[id]
          return (
            <div
              key={id} data-block={id} title={names()[id]} className={`handle ${id === selected ? 'on' : ''}`}
              style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%`, zIndex: id === selected ? 2 : 1 }}
              onPointerDown={(e) => drag(e, id, 'move')}
            >
              {id === selected && <span className="grip" onPointerDown={(e) => drag(e, id, 'size')} />}
            </div>
          )
        })}
      </div>
      <div className="stage-blocks" role="radiogroup" aria-label={t('stage.blocks')}>
        {STAGE_BLOCKS.map((id) => (
          <button key={id} role="radio" aria-checked={id === selected} className={stage.blocks[id].on ? '' : 'off'} onClick={() => setSelected(id)}>{names()[id]}</button>
        ))}
      </div>
      <Check label={t('stage.show', { p0: names()[selected] })} checked={b.on} onChange={(on) => set({ on })} />
      {b.on && selected === 'next' && (
        <>
          <Segmented
            label={t('stage.nextPart')} value={stage.nextUnit}
            onChange={(nextUnit: NextUnit) => onChange({ ...saved, nextUnit, nextCount: nextUnit === 'all' ? saved.nextCount : NEXT_COUNT[nextUnit].usual })}
            options={[['all', t('stage.nextAll')], ['lines', t('stage.nextLines')], ['words', t('stage.nextWords')], ['letters', t('stage.nextLetters')]]}
          />
          {stage.nextUnit !== 'all' && (
            <Field label={t(({ lines: 'stage.countLines', words: 'stage.countWords', letters: 'stage.countLetters' } as const)[stage.nextUnit], { p0: stage.nextCount })}>
              <input type="range" {...(({ min, max, step }) => ({ min, max, step }))(NEXT_COUNT[stage.nextUnit])} value={stage.nextCount} onChange={(e) => onChange({ ...saved, nextCount: Number(e.target.value) })} />
            </Field>
          )}
          <p className="hint">{t('stage.nextHint')}</p>
        </>
      )}
      {b.on && (
        <>
          <Field label={b.size ? t('stage.size', { p0: b.size }) : t('stage.sizeAuto')}>
            <input type="range" min={2} max={41} value={b.size || 41} onChange={(e) => set({ size: Number(e.target.value) > 40 ? 0 : Number(e.target.value) })} />
          </Field>
          <div className="columns">
            <Segmented label={t('dialogs.alignment')} value={b.align} onChange={(align) => set({ align })} options={[['left', t('dialogs.left')], ['center', t('dialogs.centre')], ['right', t('editor.right')]]} />
            <Check label={t('dialogs.bold')} checked={b.bold} onChange={(bold) => set({ bold })} />
          </div>
          <div className="columns">
            <Field label={t('dialogs.textColour')}><input type="color" value={b.color} onChange={(e) => set({ color: e.target.value })} /></Field>
            <Check label={t('stage.fill')} checked={!!b.fill} onChange={(on) => set({ fill: on ? '#302e3c' : '' })} />
            {b.fill && <input type="color" aria-label={t('stage.fill')} value={b.fill} onChange={(e) => set({ fill: e.target.value })} />}
          </div>
        </>
      )}
      <h3>{t('stage.whole')}</h3>
      <div className="columns">
        <FontSelect value={stage.font} onChange={(font) => onChange({ ...saved, font })} />
        <Field label={t('dialogs.backgroundColour')}><input type="color" value={stage.background} onChange={(e) => onChange({ ...saved, background: e.target.value })} /></Field>
      </div>
      <div className="columns">
        <Check label={t('dialogs.capitalLetters')} checked={stage.uppercase} onChange={(uppercase) => onChange({ ...saved, uppercase })} />
        <Check label={t('stage.seconds')} checked={stage.seconds} onChange={(seconds) => onChange({ ...saved, seconds })} />
      </div>
    </>
  )
}
