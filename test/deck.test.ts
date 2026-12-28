import { describe, expect, it } from 'vitest'
import { buildDeck } from '../src/renderer/src/deck'
import { defaultLibrary } from '../src/shared/defaults'
import type { Library, Settings } from '../src/shared/types'

const texts = (text: string, p: Partial<Settings> = {}): string[] => {
  const base = defaultLibrary
  const lib: Library = { ...base, songs: [{ id: 's', title: 'Пісня', author: '', text, themeId: null }], settings: { ...base.settings, ...p } }
  const deck = buildDeck(lib, { kind: 'song', songId: 's' }, { id: '', verses: [], second: [] }, undefined, undefined)
  return deck!.slides.map((s) => (s.slide.type === 'text' ? s.slide.text : ''))
}

describe('кінець пісні', () => {
  it('зірочки лише на останньому слайді', () => {
    expect(texts('[Куплет 1]\nраз\n\n[Приспів]\nдва\n\n[Куплет 2]\nтри\n\n[Приспів]')).toEqual(['раз', 'два', 'три', 'два\n* * *'])
    expect(texts('раз\nдва\nтри\nчотири', { maxLines: 2 })).toEqual(['раз\nдва', 'три\nчотири\n* * *'])
  })
  it('не повторює наявні й вимикається', () => {
    expect(texts('раз\n***')).toEqual(['раз\n***'])
    expect(texts('раз\n* * *')).toEqual(['раз\n* * *'])
    expect(texts('раз', { songEnd: false })).toEqual(['раз'])
  })
  it('порожня пісня лишається порожньою', () => expect(texts('').join('')).toBe(''))
})
