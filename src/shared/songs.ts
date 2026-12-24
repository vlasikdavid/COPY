import { normalize } from './text'
import type { ImportedSong, Song } from './types'

const firstLine = (text: string): string => normalize(text.split('\n').find((l) => l.trim() && !/^\s*\[.+\]\s*$/.test(l)) ?? '')

/**
 * Дубль: та сама назва й той самий номер. Якщо в одної з пісень номера немає (додана вручну),
 * порівнюємо назву й перший рядок: однакова назва буває в різних пісень.
 */
export function mergeSongs(existing: Song[], incoming: ImportedSong[], makeId: () => string): { added: Song[]; duplicates: number } {
  const byNumber = new Set<string>()
  const byText = new Map<string, boolean>()
  const remember = (s: ImportedSong): void => {
    const title = normalize(s.title)
    if (s.number) byNumber.add(`${s.number}|${title}`)
    const key = `${title}|${firstLine(s.text)}`
    byText.set(key, (byText.get(key) ?? false) || !s.number)
  }
  existing.forEach(remember)
  const added: Song[] = []
  for (const s of incoming) {
    const title = normalize(s.title)
    const seen = byText.get(`${title}|${firstLine(s.text)}`)
    // seen === true: така пісня вже є без номера
    if (s.number ? byNumber.has(`${s.number}|${title}`) || seen === true : seen !== undefined) continue
    remember(s)
    added.push({ ...s, id: makeId(), themeId: null })
  }
  return { added, duplicates: incoming.length - added.length }
}
