import { defaultThemes } from '../../shared/defaults'
import { t, type Key } from '../../shared/i18n'
import { formatRef } from '../../shared/bible'
import { splitLines, versePages } from '../../shared/paging'
import { parseSong } from '../../shared/text'
import type {
  Backdrop, Background, BibleOpen, CustomDeck, CustomSlide, Library, MediaItem, PlanItem, ResolvedBackground, ResolvedElement, ResolvedTheme, Slide, Theme, TranslationInfo
} from '../../shared/types'

/** Те, що відкрито в центрі. Елемент плану без власного id. */
export type Open =
  | { kind: 'song'; songId: string }
  | BibleOpen
  | { kind: 'media'; mediaId: string }
  | { kind: 'deck'; deckId: string }
  | { kind: 'text'; id: string; title: string; text: string }
  | { kind: 'timer'; id: string; minutes: number }

export interface DeckSlide {
  key: string
  label: string
  slide: Slide
  /** Для Біблії: які вірші на слайді */
  verses?: [number, number]
}

export interface Deck {
  title: string
  subtitle: string
  slides: DeckSlide[]
}

export interface Chapter {
  id: string
  verses: string[]
  second: { text: string; chapter: number; verse: number }[]
}

export function resolveBackground(background: Background, media: MediaItem[]): ResolvedBackground {
  if (background.kind !== 'media') return background
  const m = media.find((x) => x.id === background.mediaId)
  return m ? { kind: 'media', file: m.file, mediaKind: m.kind } : { kind: 'color', color: '#000000' }
}

export function resolveTheme(theme: Theme, media: MediaItem[]): ResolvedTheme {
  return { ...theme, background: resolveBackground(theme.background, media) }
}

export function resolveSlide(slide: CustomSlide, media: MediaItem[]): Slide {
  const elements = slide.elements.flatMap((el): ResolvedElement[] => {
    if (el.type !== 'image') return [el]
    const { mediaId, ...rest } = el
    const m = media.find((x) => x.id === mediaId)
    return m ? [{ ...rest, file: m.file, mediaKind: m.kind }] : []
  })
  return { type: 'canvas', background: resolveBackground(slide.background, media), elements }
}

export function themeFor(lib: Library, id: string | null, fallback: string): ResolvedTheme {
  const t = lib.themes.find((x) => x.id === id) ?? lib.themes.find((x) => x.id === fallback) ?? lib.themes[0]
  return resolveTheme(t, lib.media)
}

/** Фон очікування з налаштувань або null, якщо його не вибрано. */
export function idleBackdrop(lib: Library): Backdrop | null {
  const t = lib.themes.find((x) => x.id === lib.settings.idleThemeId)
  return t ? { background: resolveBackground(t.background, lib.media), dim: t.dim } : null
}

function songSlides(text: string, key: string, theme: ResolvedTheme, maxLines: number): DeckSlide[] {
  return parseSong(text).flatMap((s, i) => {
    const pages = splitLines(s.text, maxLines)
    const name = s.repeat ? t('song.repeat', { p0: s.label }) : s.label
    return pages.map((t, p) => ({
      key: `${key}:${i}${pages.length > 1 ? `.${p}` : ''}`,
      label: pages.length > 1 && name ? `${name} (${p + 1}/${pages.length})` : name,
      slide: { type: 'text' as const, text: t, footer: '', theme }
    }))
  })
}

function bibleSlides(lib: Library, open: BibleOpen, chapter: Chapter, main: TranslationInfo | undefined, other: TranslationInfo | undefined): DeckSlide[] {
  const { settings } = lib
  const { translation, book, from, to } = open
  const theme = themeFor(lib, null, settings.bibleThemeId)
  const place = (ref: string, name = ''): string => [settings.showReference && ref, settings.showTranslation && name].filter(Boolean).join(' · ')
  const range = open.together && from !== null
  const parts = chapter.verses
    .map((text, i) => ({ verse: i + 1, text, second: chapter.second[i]?.text ?? '' }))
    .filter((v) => v.text && (!range || (v.verse >= from && v.verse <= (to ?? from))))
  const pages = versePages(parts, settings.maxChars, !!range, settings.verseNumbers)
  return pages.map((p) => {
    const part = pages.filter((x) => x.from === p.from && x.to === p.to)
    const at = part.indexOf(p)
    const second = chapter.second[p.from - 1]
    const last = chapter.second[p.to - 1]
    const secondTo = last?.chapter === second?.chapter ? last?.verse : second?.verse
    return {
      key: `bible:${translation}:${book}:${open.chapter}:${p.from}-${p.to}${part.length > 1 ? `.${at}` : ''}`,
      label: `${p.from === p.to ? p.from : `${p.from}–${p.to}`}${part.length > 1 ? ` (${at + 1}/${part.length})` : ''}`,
      verses: [p.from, p.to] as [number, number],
      slide: {
        type: 'text' as const,
        text: p.text,
        footer: place(formatRef(book, open.chapter, p.from, p.to, main?.lang), main?.short),
        theme,
        ...(p.second && second
          ? { second: { text: p.second, footer: place(formatRef(book, second.chapter, second.verse, secondTo, other?.lang), other?.short), layout: settings.secondLayout } }
          : {})
      }
    }
  })
}

export function deckSlides(deck: CustomDeck, media: MediaItem[]): DeckSlide[] {
  return deck.slides.map((s, i) => ({ key: `deck:${deck.id}:${s.id}`, label: String(i + 1), slide: resolveSlide(s, media) }))
}

export function buildDeck(lib: Library, open: Open, chapter: Chapter, main: TranslationInfo | undefined, other: TranslationInfo | undefined): Deck | null {
  switch (open.kind) {
    case 'song': {
      const song = lib.songs.find((s) => s.id === open.songId)
      if (!song) return null
      return {
        title: `${song.number ? `${song.number}. ` : ''}${song.title}`,
        subtitle: [song.author, song.book].filter(Boolean).join(', '),
        slides: songSlides(song.text, `song:${song.id}`, themeFor(lib, song.themeId, lib.settings.songThemeId), lib.settings.maxLines).map((s, i) =>
          i === 0 && lib.settings.songCredits && s.slide.type === 'text'
            ? { ...s, slide: { ...s.slide, footer: [song.title, song.author].filter(Boolean).join(' · ') } }
            : s
        )
      }
    }
    case 'bible':
      return {
        title: formatRef(open.book, open.chapter, open.from, open.to),
        subtitle: [main?.short, chapter.second.length > 0 && other?.short].filter(Boolean).join(' + '),
        slides: bibleSlides(lib, open, chapter, main, other)
      }
    case 'media': {
      const m = lib.media.find((x) => x.id === open.mediaId)
      if (!m) return null
      return {
        title: m.name,
        subtitle: m.kind === 'image' ? t('deck.image') : t('deck.video'),
        slides: [{ key: `media:${m.id}`, label: '', slide: { type: 'media', file: m.file, mediaKind: m.kind, name: m.name } }]
      }
    }
    case 'deck': {
      const d = lib.decks.find((x) => x.id === open.deckId)
      return d ? { title: d.title, subtitle: t('deck.customSlides'), slides: deckSlides(d, lib.media) } : null
    }
    case 'timer': {
      const idle = idleBackdrop(lib)
      return {
        title: t('main.timerMinutes', { p0: open.minutes }), subtitle: t('main.timer'),
        slides: [{ key: `timer:${open.id}`, label: `${open.minutes}:00`, slide: { type: 'canvas', background: idle?.background ?? { kind: 'color', color: '#000000' }, elements: [] } }]
      }
    }
    case 'text':
      return { title: open.title, subtitle: t('library.text'), slides: songSlides(open.text, `text:${open.id}`, themeFor(lib, null, lib.settings.songThemeId), 0) }
  }
}

export function planTitle(lib: Library, item: PlanItem): string {
  switch (item.kind) {
    case 'song': {
      const s = lib.songs.find((x) => x.id === item.songId)
      return s ? `${s.number ? `${s.number}. ` : ''}${s.title}` : t('deck.songDeleted')
    }
    case 'media':
      return lib.media.find((m) => m.id === item.mediaId)?.name ?? t('deck.fileDeleted')
    case 'deck':
      return lib.decks.find((d) => d.id === item.deckId)?.title ?? t('deck.slidesDeleted')
    case 'bible':
      return formatRef(item.book, item.chapter, item.from, item.to)
    case 'timer':
      return t('main.timerMinutes', { p0: item.minutes })
    case 'text':
      return item.title
  }
}

/** Назви вбудованих тем перекладаються, доки користувач не змінив їх. */
export function themeName(theme: Theme): string {
  const original = defaultThemes.find((d) => d.id === theme.id)
  return original && original.name === theme.name ? t(`theme.${theme.id}` as Key) : theme.name
}
