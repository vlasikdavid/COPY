import { QUOTE_MIN_WEIGHT, QUOTE_MIN_WORDS, QUOTE_PER_TRANSLATION, QUOTE_WINDOWS, quoteThreshold } from '../shared/detect'
import { normalize, parseSong } from '../shared/text'
import type { BibleFile, Song, SongMatch } from '../shared/types'

/** Рідкісне слово не має перекривати всі інші, а незнайоме має знижувати збіг. */
const MAX_WEIGHT = 7
const UNKNOWN = 5
/** Слова, частіші за цю частку віршів, не допомагають знайти кандидатів. */
const COMMON = 0.04
const CANDIDATES = 12

/** Початок слова замість цілого: «полюбив» і «полюбивши» вважаємо одним. */
export const stems = (s: string): string[] => normalize(s).split(' ').filter((w) => w.length > 1).map((w) => w.slice(0, 5))

/** Місце, яке проповідник щойно назвав: спершу шукаємо в ньому. chapter null: лише книга. */
export interface Near {
  book: number
  chapter: number | null
}
/** У названому розділі досить слабшого збігу: місце вже відоме. */
const NEAR_EASE = { chapter: 0.75, book: 0.88 }
const NEAR_MIN_WEIGHT = 10
/** Слово з однією відмінною літерою (відмінок, помилка розпізнавання) важить менше за точне. */
const ALMOST = 0.8

export function similar(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1) return 0
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const rest = (x: string, skip: number): string => x.slice(i + skip)
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1) ? ALMOST : 0
}

interface Verse {
  book: number
  chapter: number
  verse: number
}
export interface QuoteScore extends Verse {
  score: number
}

export class QuoteIndex {
  private verses: (Verse & { stems: string[] })[] = []
  private postings = new Map<string, number[]>()

  /** Частинами: на повному перекладі це пів секунди роботи, а вікна не мають завмирати. */
  static async build(books: BibleFile['books']): Promise<QuoteIndex> {
    const ix = new QuoteIndex()
    for (const [book, chapters] of books.entries()) {
      chapters.forEach((list, c) =>
        list.forEach((text, v) => {
          if (!text) return
          const s = stems(text)
          const n = ix.verses.push({ book, chapter: c + 1, verse: v + 1, stems: s }) - 1
          for (const w of new Set(s)) {
            const p = ix.postings.get(w)
            if (p) p.push(n)
            else ix.postings.set(w, [n])
          }
        })
      )
      await new Promise((r) => setImmediate(r))
    }
    return ix
  }

  /** Частка почутого, яка є в уривку (кілька віршів разом). */
  share(text: string, passage: string): number {
    const words = stems(text)
    const weights = words.map((w) => this.weight(w))
    const total = weights.reduce((a, b) => a + b, 0)
    return total ? this.overlap(words, weights, stems(passage)) / total : 0
  }

  private weight(w: string): number {
    const n = this.postings.get(w)?.length
    return n ? Math.min(MAX_WEIGHT, Math.log(this.verses.length / n)) : UNKNOWN
  }

  /** Скільки ваги вікна збіглося з віршем у тому самому порядку слів. */
  private overlap(window: string[], weights: number[], verse: string[]): number {
    let prev = new Array<number>(verse.length + 1).fill(0)
    for (let i = 0; i < window.length; i++) {
      const row = [0]
      for (let j = 0; j < verse.length; j++) {
        const same = similar(window[i], verse[j])
        row.push(Math.max(same ? prev[j] + weights[i] * same : 0, prev[j + 1], row[j]))
      }
      prev = row
    }
    return prev[verse.length]
  }

  private window(words: string[], near?: Near): QuoteScore[] {
    const weights = words.map((w) => this.weight(w))
    const total = weights.reduce((a, b) => a + b, 0)
    const threshold = quoteThreshold(words.length) * (near ? (near.chapter ? NEAR_EASE.chapter : NEAR_EASE.book) : 1)
    const minimum = near ? NEAR_MIN_WEIGHT : QUOTE_MIN_WEIGHT
    if (total < minimum) return []
    const rough = new Map<number, number>()
    for (const [i, w] of words.entries()) {
      if (words.indexOf(w) !== i) continue
      const p = this.postings.get(w)
      if (!p || (!near && p.length > this.verses.length * COMMON)) continue
      for (const n of p) {
        const v = this.verses[n]
        if (near && (v.book !== near.book || (near.chapter && v.chapter !== near.chapter))) continue
        rough.set(n, (rough.get(n) ?? 0) + weights[i])
      }
    }
    const hits = [...rough]
      .sort((a, b) => b[1] - a[1])
      .slice(0, CANDIDATES)
      .flatMap(([n]) => {
        const v = this.verses[n]
        const matched = this.overlap(words, weights, v.stems)
        const score = matched / total
        return score >= threshold && matched >= minimum ? [{ book: v.book, chapter: v.chapter, verse: v.verse, score }] : []
      })
    // Те саме вікно майже дослівно є в одному вірші: сусідній зі схожою фразою (Ів 3:15 і 3:16) зайвий.
    const top = Math.max(0, ...hits.map((h) => h.score))
    return hits.filter((h) => h.score > top - 0.08)
  }

  /**
   * Ковзне вікно: words це останні почуті слова, з яких fresh щойно додалися.
   * Перевіряються вікна, що закінчуються в новій частині, тож вірш може починатися будь-де.
   */
  find(text: string, fresh = Infinity, near?: Near): QuoteScore[] {
    const words = stems(text)
    if (normalize(text).split(' ').length < QUOTE_MIN_WORDS || words.length < QUOTE_MIN_WORDS - 1) return []
    const best = new Map<string, QuoteScore & { windows: Set<number> }>()
    const first = Math.max(Math.min(words.length, QUOTE_WINDOWS[QUOTE_WINDOWS.length - 1]), words.length - fresh + 1)
    let id = 0
    for (let end = words.length; end >= first; end -= 2) {
      const sizes = QUOTE_WINDOWS.filter((n) => n <= end)
      for (const n of sizes.length ? sizes : [end]) {
        id++
        for (const hit of this.window(words.slice(end - n, end), near)) {
          const key = `${hit.book}:${hit.chapter}:${hit.verse}`
          const old = best.get(key)
          best.set(key, { ...hit, score: Math.max(old?.score ?? 0, hit.score), windows: (old?.windows ?? new Set()).add(id) })
        }
      }
    }
    const list = [...best.values()].sort((a, b) => b.score - a.score || b.windows.size - a.windows.size)
    return list
      // Поряд із майже дослівним збігом далекі схожі вірші лише заважають.
      .filter((h) => h.score > list[0].score - 0.2)
      // Ів 3:15 і 3:16 мають спільну фразу. Якщо все почуте з 3:15 є і в 3:16, а там збіглося ще більше, 3:15 зайвий.
      .filter((h) => !list.some((g) => g !== h && g.score >= h.score && g.windows.size > h.windows.size && [...h.windows].every((w) => g.windows.has(w))))
      .map(({ windows: _windows, ...h }) => h)
  }
}

/** Пісні тим самим способом: кожен куплет поводиться як вірш. */
export class SongQuotes {
  private built: { songs: Song[]; index: Promise<QuoteIndex> } | null = null
  constructor(private songs: () => Song[]) {}

  /** Індекс перебудовується, коли змінилася бібліотека. */
  warm(): Promise<QuoteIndex> {
    const songs = this.songs()
    if (this.built?.songs !== songs) this.built = { songs, index: QuoteIndex.build(chunk(songs)) }
    return this.built!.index
  }

  async find(text: string, fresh: number): Promise<SongMatch[]> {
    const index = await this.warm()
    const songs = this.built!.songs
    const seen = new Set<string>()
    return index.find(text, fresh).flatMap((h) => {
      const song = songs[h.book * CHUNK + h.chapter - 1]
      // Той самий приспів є в кількох виданнях: досить одного.
      const title = normalize(song.title)
      if (seen.has(title)) return []
      seen.add(title)
      return [{ songId: song.id, section: h.verse - 1, score: h.score }]
    }).slice(0, QUOTE_PER_TRANSLATION)
  }
}
const CHUNK = 200
/** Порціями по 200 пісень: між порціями будова індексу поступається вікнам. */
function chunk(songs: Song[]): string[][][] {
  const out: string[][][] = []
  for (let i = 0; i < songs.length; i += CHUNK) out.push(songs.slice(i, i + CHUNK).map((s) => parseSong(s.text).map((p) => p.text)))
  return out
}

/** Кращі збіги перекладу; вірші поспіль тримаються разом, щоб не розірвати уривок. */
export function topMatches(list: QuoteScore[]): QuoteScore[] {
  const kept = list.slice(0, QUOTE_PER_TRANSLATION)
  for (const h of list.slice(QUOTE_PER_TRANSLATION)) {
    if (kept.some((k) => k.book === h.book && k.chapter === h.chapter && Math.abs(k.verse - h.verse) === 1)) kept.push(h)
  }
  return kept
}
