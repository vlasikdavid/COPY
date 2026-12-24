import { useSyncExternalStore } from 'react'
import { getLang, onLangChange, type UiLang } from '../../shared/i18n'

/** Перемальовує компонент, коли змінюється мова інтерфейсу. */
export const useLang = (): UiLang => useSyncExternalStore(onLangChange, getLang)
