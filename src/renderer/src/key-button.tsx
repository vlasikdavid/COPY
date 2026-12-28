import { Keyboard } from 'lucide-react'
import { createContext, useContext, useEffect, useState } from 'react'
import { t } from '../../shared/i18n'
import { ACTIONS, bindTarget, comboOf, formatCombo, isReserved, ownerOf, type KeyTarget } from '../../shared/keys'
import type { Settings } from '../../shared/types'

const MAC = navigator.userAgent.includes('Mac')
export const comboName = (c: string): string => formatCombo(c, MAC, t('keys.space'))

export const ownerName = (o: NonNullable<ReturnType<typeof ownerOf>>): string => ('action' in o ? t(ACTIONS.find((a) => a.id === o.action)!.label) : o.target.label)

/** Перехоплює наступне натискання раніше за діалоги й пульт. Esc скасовує. */
export function useRecorder(active: boolean, onCombo: (c: string) => void, onCancel: () => void): void {
  useEffect(() => {
    if (!active) return
    const down = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
      const c = comboOf(e)
      if (!c || e.repeat) return
      if (c === 'Escape') onCancel()
      else onCombo(c)
    }
    const swallow = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', swallow, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      // Відпускання щойно призначеного пробілу не має натиснути кнопку у фокусі.
      setTimeout(() => window.removeEventListener('keyup', swallow, true), 300)
    }
  }, [active, onCombo])
}

export const SettingsContext = createContext<{ settings: Settings; set: (p: Partial<Settings>) => void } | null>(null)

type Target = KeyTarget extends infer T ? (T extends KeyTarget ? Omit<T, 'combo'> : never) : never

/** Кнопка, що прив'язує клавішу до конкретної теми, пісні, слайда, повідомлення чи таймера. */
export function KeyButton({ target }: { target: Target }) {
  const { settings, set } = useContext(SettingsContext)!
  const [recording, setRecording] = useState(false)
  const [note, setNote] = useState('')
  const same = settings.targets.find((x) => JSON.stringify({ ...x, combo: '' }) === JSON.stringify({ ...target, combo: '' }) || (x.label === target.label && x.type === target.type))
  useRecorder(
    recording,
    (combo) => {
      setRecording(false)
      if (isReserved(combo)) return setNote(t('keys.reserved', { p0: comboName(combo) }))
      setNote('')
      const owner = ownerOf(settings.keys, settings.targets, combo)
      const bind = (): void => set(bindTarget(settings.keys, settings.targets, { ...target, combo } as KeyTarget))
      if (!owner) return bind()
      void window.svitlo.confirm(t('keys.takenAsk', { p0: comboName(combo), p1: ownerName(owner) }), t('keys.use')).then((yes) => yes && bind())
    },
    () => setRecording(false)
  )
  return (
    <>
      <button className={recording ? 'recording' : ''} title={t('main.bindKey')} aria-label={`${t('main.bindKey')}: ${target.label}`} onClick={(e) => { e.currentTarget.blur(); setRecording(!recording) }}>
        <Keyboard size={16} />{recording ? t('keys.press') : same ? comboName(same.combo) : ''}
      </button>
      {note && <span className="hint">{note}</span>}
    </>
  )
}
