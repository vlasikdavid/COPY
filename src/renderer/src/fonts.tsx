import { useState } from 'react'
import { t } from '../../shared/i18n'
import { Field } from './ui'

/** Є на більшості комп'ютерів; повний список завантажується на вимогу. */
const COMMON = ['Arial', 'Calibri', 'Georgia', 'Helvetica Neue', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']

let installed: string[] | null = null

export function useFonts(): [string[], () => Promise<void>] {
  const [list, setList] = useState(installed ?? COMMON)
  const load = async (): Promise<void> => {
    const query = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
    const fonts = await query?.().catch(() => [])
    if (fonts?.length) setList((installed = [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b))))
  }
  return [list, load]
}

export function FontFields({ family, weight, shadow, onChange }: {
  family: string
  weight: number
  shadow: number
  onChange: (p: { family?: string; weight?: number; shadow?: number }) => void
}) {
  const [fonts, load] = useFonts()
  return (
    <div className="columns">
      <Field label={t('dialogs.font')}>
        <select value={family} onPointerDown={() => void load()} onFocus={() => void load()} onChange={(e) => onChange({ family: e.target.value })}>
          <option value="">{t('set.fontTheme')}</option>
          {[...new Set([family, ...fonts].filter(Boolean))].map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
      </Field>
      <Field label={t('theme.weight', { p0: weight })}><input type="range" min={300} max={900} step={50} value={weight} onChange={(e) => onChange({ weight: Number(e.target.value) })} /></Field>
      <Field label={t('theme.shadow', { p0: Math.round(shadow * 100) })}><input type="range" min={0} max={1} step={0.05} value={shadow} onChange={(e) => onChange({ shadow: Number(e.target.value) })} /></Field>
    </div>
  )
}
