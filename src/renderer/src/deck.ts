import { defaultThemes } from '../../shared/defaults'
import { t, type Key } from '../../shared/i18n'
import { formatRef, slideRef } from '../../shared/bible'
import { splitLines, versePages } from '../../shared/paging'
import { markEnd } from '../../shared/songtext'
import { formatTimer } from '../../shared/timer'
import { parseSong } from '../../shared/text'
import type {
  Backdrop, Background, BibleOpen, CustomDeck, CustomSlide, Library, MediaItem, PlanItem, ResolvedBackground, ResolvedElement, ResolvedTheme, Slide, Theme, Timer, TranslationInfo
} from '../../shared/types'

/** Те, що відкрито в центрі. Елемент плану без власного id. */
export type Open =
  | { kind: 'song'; songId: string }
  | BibleOpen
  | { kind: 'media'; mediaId: string }
  | { kind: 'deck'; deckId: string }
  | { kind: 'text'; id: string; title: string; text: string }
  | Extract<PlanItem, { kind: 'timer' }>
  /** Усі слайди плану підряд */
  | { kind: 'plan' }

export interface DeckSlide {
  key: string
  label: string
  slide: Slide
  /** Для Біблії: які вірші на слайді */
  verses?: [number, number]
  /** Замість тексту запускає таймер */
  timer?: Extract<PlanItem, { kind: 'timer' }>['timer']
  /** Для плану: назва елемента перед його першим слайдом */
  group?: string
  /** Для плану: звідки слайд */
  source?: PlanItem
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
  const m = lib.media.find((x) => x.id === lib.settings.idleMediaId)
  if (m) return { background: { kind: 'media', file: m.file, mediaKind: m.kind }, dim: 0 }
  const t = lib.themes.find((x) => x.id === lib.settings.idleThemeId)
  return t ? { background: resolveBackground(t.background, lib.media), dim: t.dim } : null
}

const timerPreview = (x: Pick<Timer, 'kind' | 'durationMs' | 'until'>): string => (x.kind === 'until' ? x.until : formatTimer(x.kind === 'elapsed' ? 0 : x.durationMs, x.kind))

function songSlides(text: string, key: string, theme: ResolvedTheme, maxLines: number): DeckSlide[] {
  return parseSong(text).flatMap((s, i) => {
    const pages = splitLines(s.text, maxLines)
    return pages.map((t, p) => ({
      key: `${key}:${i}${pages.length > 1 ? `.${p}` : ''}`,
      label: pages.length > 1 && s.label ? `${s.label} (${p + 1}/${pages.length})` : s.label,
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
    .map((text, i) => ({ verse: i + 1, text, second: chapter.second[i]?.text ?? '', secondVerse: chapter.second[i]?.verse }))
    .filter((v) => v.text && (!range || (v.verse >= from && v.verse <= (to ?? from))))
  const pages = versePages(parts, settings.maxChars, !!range, settings.verseNumbers, settings.verseNumberSingle)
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
        footer: place(slideRef(settings.refFormat, book, open.chapter, p.from, p.to, main?.lang), main?.short),
        ref: { place: settings.refPlace, size: settings.refSize, color: settings.refColor },
        numbers: p.numbers,
        number: { size: settings.numberSize, font: settings.numberFont, color: settings.numberColor },
        theme,
        ...(p.second && second
          ? { second: { text: p.second, footer: place(slideRef(settings.refFormat, book, second.chapter, second.verse, secondTo ?? second.verse, other?.lang), other?.short), layout: settings.secondLayout, numbers: p.secondNumbers } }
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
      const { songThemeId, maxLines, songCredits, songEnd } = lib.settings
      const slides = songSlides(song.text, `song:${song.id}`, themeFor(lib, song.themeId, songThemeId), maxLines)
      const first = slides[0]?.slide
      const last = slides.at(-1)?.slide
      if (songCredits && first?.type === 'text') first.footer = [song.title, song.author].filter(Boolean).join(' · ')
      if (songEnd && last?.type === 'text' && last.text) last.text = markEnd(last.text)
      return {
        title: `${song.number ? `${song.number}. ` : ''}${song.title}`,
        subtitle: [song.author, song.book].filter(Boolean).join(', '),
        slides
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
    case 'timer':
      return {
        title: open.title, subtitle: t('main.timer'),
        slides: [{
          key: `timer:${open.id}`, label: '', timer: open.timer,
          slide: { type: 'text', text: timerPreview(open.timer), footer: '', theme: themeFor(lib, lib.settings.idleThemeId, 'black') }
        }]
      }
    case 'plan':
      return null
    case 'text':
      return { title: open.title, subtitle: t('library.text'), slides: songSlides(open.text, `text:${open.id}`, themeFor(lib, null, lib.settings.songThemeId), 0) }
  }
}

/** Для якого розділу потрібні вірші. */
export const chapterKey = (b: Pick<BibleOpen, 'translation' | 'book' | 'chapter'>, second: string | null): string => `${b.translation}:${b.book}:${b.chapter}:${second}`

/** Весь план одним списком: слайди кожного елемента готові наперед. */
export function buildPlan(lib: Library, chapterOf: (b: BibleOpen) => Chapter | undefined, info: (id: string | null) => TranslationInfo | undefined, second: string | null): Deck {
  const slides = lib.plan.flatMap((item): DeckSlide[] => {
    const chapter = item.kind === 'bible' ? chapterOf(item) : undefined
    if (item.kind === 'bible' && !chapter) return []
    const deck = buildDeck(lib, item, chapter ?? { id: '', verses: [], second: [] }, item.kind === 'bible' ? info(item.translation) : undefined, info(second))
    const own = (deck?.slides ?? []).filter((s) => item.kind !== 'bible' || (s.verses![1] >= item.from && s.verses![0] <= item.to))
    return own.map((s, i) => ({ ...s, key: `${s.key}@${item.id}`, source: item, ...(i === 0 ? { group: planTitle(lib, item) } : {}) }))
  })
  return { title: t('plan.all'), subtitle: t('plan.count', { p0: lib.plan.length, p1: slides.length }), slides }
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
    case 'text':
    case 'timer':
      return item.title
  }
}

/** Назви вбудованих тем перекладаються, доки користувач не змінив їх. */
export function themeName(theme: Theme): string {
  const original = defaultThemes.find((d) => d.id === theme.id)
  return original && original.name === theme.name ? t(`theme.${theme.id}` as Key) : theme.name
}
