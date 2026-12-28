import { useEffect, useState } from 'react'
import { t } from '../../shared/i18n'
import type { Theme } from '../../shared/types'
import { Check, Field } from './ui'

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

export function FontSelect({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const fonts = useFonts()
  const custom = !['sans', 'serif'].includes(value)
  return (
    <Field label={t('dialogs.font')}>
      <select aria-label={t('dialogs.font')} value={value} onChange={(e) => onChange(e.target.value)}>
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
