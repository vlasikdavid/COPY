import { ImagePlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../shared/i18n'
import type { Background, MediaItem, Theme } from '../../shared/types'
import { Check, Field, Segmented } from './ui'

/** Є майже на кожному Mac і Windows: запасний список, якщо система не дала свого. */
const COMMON = ['Arial', 'Georgia', 'Helvetica Neue', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']
let known: string[] | null = null

function useFonts(): string[] {
  const [fonts, setFonts] = useState(known ?? COMMON)
  useEffect(() => {
    if (known) return
    const query = (window as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
    query?.call(window).then((list) => {
      if (list.length) setFonts((known = [...new Set(list.map((f) => f.family))].filter((f) => !f.startsWith('.')).sort((a, b) => a.localeCompare(b))))
    }, () => {})
  }, [])
  return fonts
}

/** inherit: перший пункт списку з порожнім значенням, «як у тексту» */
export function FontSelect({ value, onChange, inherit, label = t('dialogs.font') }: { value: string; onChange: (font: string) => void; inherit?: string; label?: string }) {
  const fonts = useFonts()
  const custom = !['', 'sans', 'serif'].includes(value)
  return (
    <Field label={label}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {inherit && <option value="">{inherit}</option>}
        <option value="sans">{t('style.golos')}</option>
        <option value="serif">{t('style.literata')}</option>
        {custom && !fonts.includes(value) && <option value={value}>{value}</option>}
        {fonts.map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
    </Field>
  )
}

export function TextStyle({ theme, set }: { theme: Theme; set: (p: Partial<Theme>) => void }) {
  const weight = theme.weight ?? (theme.bold ? 700 : 450)
  const shadow = theme.shadow ?? 0
  return (
    <>
      <div className="columns">
        <FontSelect value={theme.font} onChange={(font) => set({ font })} />
        <Field label={t('style.weight', { p0: weight })}><input type="range" min={300} max={900} step={50} value={weight} onChange={(e) => set({ weight: Number(e.target.value), bold: Number(e.target.value) >= 600 })} /></Field>
      </div>
      <Check label={t('dialogs.textFillsTheSlide')} checked={theme.fill ?? true} onChange={(fill) => set({ fill })} />
      {!(theme.fill ?? true) && (
        <Field label={t('dialogs.textSize', { p0: theme.size })}><input type="range" min={4} max={24} step={0.5} value={theme.size} onChange={(e) => set({ size: Number(e.target.value) })} /></Field>
      )}
      <div className="columns">
        <Field label={t('dialogs.textColour')}><input type="color" value={theme.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
        <Field label={t('style.shadow', { p0: Math.round(shadow * 100) })}><input type="range" min={0} max={1} step={0.05} value={shadow} onChange={(e) => set({ shadow: Number(e.target.value) })} /></Field>
        {shadow > 0 && <Field label={t('style.shadowColour')}><input type="color" value={theme.shadowColor ?? '#000000'} onChange={(e) => set({ shadowColor: e.target.value })} /></Field>}
      </div>
    </>
  )
}

/** Весь вигляд теми: текст, фон, розташування. */
export function ThemeStyle({ theme, set, media, addImages }: { theme: Theme; set: (p: Partial<Theme>) => void; media: MediaItem[]; addImages: () => Promise<MediaItem[]> }) {
  const bg = theme.background
  const setKind = (kind: Background['kind']): void => {
    if (kind === bg.kind) return
    if (kind === 'color') set({ background: { kind, color: '#101820' } })
    if (kind === 'gradient') set({ background: { kind, from: '#14182c', to: '#33406b' } })
    if (kind === 'media' && media[0]) set({ background: { kind, mediaId: media[0].id }, dim: 0.4 })
  }
  return (
    <>
      <TextStyle theme={theme} set={set} />
      <div className="columns">
        <Segmented label={t('dialogs.background')} value={bg.kind} onChange={setKind} options={[['color', t('dialogs.colour')], ['gradient', t('dialogs.gradient')], ['media', t('dialogs.file')]]} />
        {bg.kind === 'color' && <input type="color" aria-label={t('dialogs.backgroundColour')} value={bg.color} onChange={(e) => set({ background: { ...bg, color: e.target.value } })} />}
        {bg.kind === 'gradient' && (
          <span className="pair">
            <input type="color" aria-label={t('dialogs.gradientStart')} value={bg.from} onChange={(e) => set({ background: { ...bg, from: e.target.value } })} />
            <input type="color" aria-label={t('dialogs.gradientEnd')} value={bg.to} onChange={(e) => set({ background: { ...bg, to: e.target.value } })} />
          </span>
        )}
        {bg.kind === 'media' && (
          <select aria-label={t('dialogs.backgroundFile')} value={bg.mediaId} onChange={(e) => set({ background: { kind: 'media', mediaId: e.target.value } })}>
            {media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        <button onClick={() => void addImages().then((items) => items[0] && set({ background: { kind: 'media', mediaId: items[0].id }, dim: theme.dim || 0.3 }))}><ImagePlus size={16} />{t('image.add')}</button>
      </div>
      <Field label={t('dialogs.darkenBackground', { p0: Math.round(theme.dim * 100) })}><input type="range" min={0} max={0.9} step={0.05} value={theme.dim} onChange={(e) => set({ dim: Number(e.target.value) })} /></Field>
      <div className="columns">
        <Segmented label={t('dialogs.alignment')} value={theme.align} onChange={(align) => set({ align })} options={[['left', t('dialogs.left')], ['center', t('dialogs.centre')]]} />
        <Segmented label={t('dialogs.position')} value={theme.position} onChange={(position) => set({ position })} options={[['top', t('dialogs.top')], ['center', t('dialogs.middle')], ['bottom', t('dialogs.bottom')]]} />
      </div>
      <Check label={t('dialogs.capitalLetters')} checked={theme.uppercase} onChange={(uppercase) => set({ uppercase })} />
    </>
  )
}
