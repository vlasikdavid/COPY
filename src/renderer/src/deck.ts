import { formatRef } from '../../shared/bible'
import { parseSong } from '../../shared/text'
import type { Library, MediaItem, PlanItem, ResolvedTheme, Slide, Theme } from '../../shared/types'

/** Те, що відкрито в центрі. Елемент плану без власного id. */
export type Open =
  | { kind: 'song'; songId: string }
  | { kind: 'bible'; translation: string; book: number; chapter: number; from: number | null; to: number | null }
  | { kind: 'media'; mediaId: string }
  | { kind: 'text'; id: string; title: string; text: string }

export interface DeckSlide {
  key: string
  label: string
  slide: Slide
}

export interface Deck {
  title: string
  subtitle: string
  slides: DeckSlide[]
}

export function resolveTheme(theme: Theme, media: MediaItem[]): ResolvedTheme {
  const { background, ...rest } = theme
  if (background.kind !== 'media') return { ...rest, background }
  const m = media.find((x) => x.id === background.mediaId)
  return { ...rest, background: m ? { kind: 'media', file: m.file, mediaKind: m.kind } : { kind: 'color', color: '#000000' } }
}

export function themeFor(lib: Library, id: string | null, fallback: string): ResolvedTheme {
  const t = lib.themes.find((x) => x.id === id) ?? lib.themes.find((x) => x.id === fallback) ?? lib.themes[0]
  return resolveTheme(t, lib.media)
}

export function mediaSlide(m: MediaItem): Slide {
  return { type: 'media', file: m.file, mediaKind: m.kind, name: m.name }
}

export function buildDeck(lib: Library, open: Open, verses: string[], short: string): Deck | null {
  if (open.kind === 'song') {
    const song = lib.songs.find((s) => s.id === open.songId)
    if (!song) return null
    const theme = themeFor(lib, song.themeId, lib.settings.songThemeId)
    return {
      title: song.title,
      subtitle: song.author,
      slides: parseSong(song.text).map((s, i) => ({
        key: `song:${song.id}:${i}`,
        label: s.label,
        slide: { type: 'text', text: s.text, footer: '', theme }
      }))
    }
  }
  if (open.kind === 'bible') {
    const theme = themeFor(lib, null, lib.settings.bibleThemeId)
    const { translation, book, chapter } = open
    return {
      title: formatRef(book, chapter, open.from, open.to),
      subtitle: short,
      slides: verses.flatMap((text, i) =>
        text
          ? [
              {
                key: `bible:${translation}:${book}:${chapter}:${i + 1}`,
                label: String(i + 1),
                slide: { type: 'text' as const, text, footer: `${formatRef(book, chapter, i + 1)} · ${short}`, theme }
              }
            ]
          : []
      )
    }
  }
  if (open.kind === 'media') {
    const m = lib.media.find((x) => x.id === open.mediaId)
    if (!m) return null
    return {
      title: m.name,
      subtitle: m.kind === 'image' ? 'Зображення' : 'Відео',
      slides: [{ key: `media:${m.id}`, label: '', slide: mediaSlide(m) }]
    }
  }
  const theme = themeFor(lib, null, lib.settings.songThemeId)
  return {
    title: open.title,
    subtitle: 'Оголошення',
    slides: parseSong(open.text).map((s, i) => ({
      key: `text:${open.id}:${i}`,
      label: s.label,
      slide: { type: 'text', text: s.text, footer: '', theme }
    }))
  }
}

export function planTitle(lib: Library, item: PlanItem): string {
  switch (item.kind) {
    case 'song':
      return lib.songs.find((s) => s.id === item.songId)?.title ?? 'Пісню видалено'
    case 'media':
      return lib.media.find((m) => m.id === item.mediaId)?.name ?? 'Файл видалено'
    case 'bible':
      return formatRef(item.book, item.chapter, item.from, item.to)
    case 'text':
      return item.title
  }
}
