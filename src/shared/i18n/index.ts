import { en } from './en'
import { uk, type Key } from './uk'

export type { Key }
export type UiLang = 'uk' | 'en'
const dictionaries: Record<UiLang, Record<Key, string>> = { uk, en }

let current: UiLang = 'uk'
const listeners = new Set<() => void>()

export const getLang = (): UiLang => current

export function setLang(lang: UiLang): void {
  if (lang === current || !(lang in dictionaries)) return
  current = lang
  for (const l of listeners) l()
}

export function onLangChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Рядок інтерфейсу поточною мовою. Викликати під час показу, а не під час завантаження модуля. */
export function t(key: Key, params?: Record<string, unknown>): string {
  const s = dictionaries[current][key]
  return params ? s.replace(/\{(\w+)\}/g, (all, name) => (name in params ? String(params[name]) : all)) : s
}
