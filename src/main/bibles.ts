import { t } from '../shared/i18n'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { writeSafe } from './files'
import { QuoteIndex, topMatches, type Near } from './quotes'
import { normalize } from '../shared/text'
import { mapPlace, type Place } from '../shared/versification'
import { inCatalog } from '../shared/catalog'
import type { BibleFile, BibleHit, BibleStats, QuoteMatch, TranslationInfo } from '../shared/types'

/** Увесь переклад одним рядком: пошук підрядка в ньому в рази швидший, ніж обхід 31 тисячі віршів. */
interface Indexed {
  hits: BibleHit[]
  text: string
  /** Де в text починається кожен вірш */
  starts: number[]
}

/** Номери віршів, у яких є needle, за зростанням. */
function* versesWith(ix: Indexed, needle: string): Generator<number> {
  let from = 0
  for (;;) {
    const at = ix.text.indexOf(needle, from)
    if (at < 0) return
    let lo = 0
    let hi = ix.starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (ix.starts[mid] <= at) lo = mid
      else hi = mid - 1
    }
    yield lo
    from = ix.starts[lo + 1] ?? ix.text.length
  }
}
const describeSource = (f: BibleFile): { books: BibleFile['books']; short: string } => ({ books: f.books, short: describe(f, f.id.startsWith('own-')).short })

export function stats(books: BibleFile['books']): BibleStats {
  const filled = books.map((b) => b.filter((c) => c.some(Boolean)))
  const count = filled.filter((b) => b.length).length
  return {
    books: count,
    chapters: filled.reduce((n, b) => n + b.length, 0),
    verses: filled.reduce((n, b) => n + b.reduce((m, c) => m + c.filter(Boolean).length, 0), 0),
    partial: count < 66
  }
}

/** Підрахунок віршів обходить увесь переклад, тому робимо його раз на файл. */
const counted = new WeakMap<BibleFile['books'], BibleStats>()

export function describe(f: BibleFile, custom: boolean): TranslationInfo {
  let size = counted.get(f.books)
  if (!size) counted.set(f.books, (size = stats(f.books)))
  const known = inCatalog(f.source ?? '', f.name)
  // Український модуль зі словом «Синодальний» у назві не є російським Синодальним: лишаємо його власну назву.
  const c = known?.lang === f.lang ? known : undefined
  return {
    key: c?.key ?? '', id: f.id, short: custom && c ? c.uk.split(/ \(|,/)[0] : f.short, name: custom && c ? c.uk : f.name, nameEn: c?.en ?? f.name,
    lang: f.lang, license: c?.license ?? 'unknown', custom, ...size
  }
}

export class Bibles {
  private cache = new Map<string, Promise<BibleFile>>()
  private quotes = new Map<string, Promise<QuoteIndex>>()
  private index = new Map<string, Promise<Indexed>>()

  constructor(
    private builtin: string,
    private custom: string
  ) {}

  private path(id: string): string {
    const name = `${basename(id)}.json`
    const own = join(this.custom, name)
    return existsSync(own) ? own : join(this.builtin, name)
  }

  private get(id: string): Promise<BibleFile> {
    let p = this.cache.get(id)
    if (!p) {
      p = readFile(this.path(id), 'utf8').then((s) => JSON.parse(s) as BibleFile)
      p.catch(() => this.cache.delete(id))
      this.cache.set(id, p)
    }
    return p
  }

  async list(): Promise<TranslationInfo[]> {
    const ids = (dir: string): string[] =>
      existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []
    const custom = ids(this.custom)
    const out: TranslationInfo[] = []
    for (const id of [...custom, ...ids(this.builtin).sort().reverse()]) {
      try {
        out.push(describe(await this.get(id), custom.includes(id)))
      } catch (e) {
        console.error(`Переклад ${id} не читається`, e)
      }
    }
    // Два модулі з однаковою назвою в каталозі: показуємо й власну, щоб їх можна було розрізнити.
    const twice = new Set(out.map((x) => x.name).filter((n, i, all) => all.indexOf(n) !== i))
    for (const t of out) {
      if (!twice.has(t.name)) continue
      const own = (await this.get(t.id)).name
      if (own !== t.name) Object.assign(t, { name: `${t.name} (${own})`, nameEn: `${t.nameEn} (${own})` })
    }
    return out
  }

  /** Той самий переклад з іншого джерела оновлює наявний, а не з'являється вдруге. */
  async existing(parsed: Omit<BibleFile, 'id'>): Promise<string | null> {
    const entry = describe({ id: '', ...parsed }, true).key
    for (const t of await this.list()) {
      if (!t.custom) continue
      const f = await this.get(t.id)
      if (f.name === parsed.name || (entry && describe(f, true).key === entry)) return t.id
    }
    return null
  }

  async add(parsed: Omit<BibleFile, 'id'>): Promise<TranslationInfo> {
    const id = (await this.existing(parsed)) ?? `own-${createHash('sha256').update(parsed.name).digest('hex').slice(0, 10)}`
    await mkdir(this.custom, { recursive: true })
    const path = join(this.custom, `${id}.json`)
    const content = JSON.stringify({ id, ...parsed })
    await writeSafe(path, content)
    // Перевіряємо сам диск: повний диск чи антивірус можуть обрізати файл без помилки.
    if ((await stat(path)).size !== Buffer.byteLength(content)) throw new Error(t('bibles.theTranslationWasNotWritten', { p0: parsed.name }))
    this.cache.delete(id)
    this.index.delete(id)
    this.quotes.delete(id)
    return describe({ id, ...parsed }, true)
  }

  /** Файли перекладів змінено поза цим класом. */
  forget(): void {
    this.cache.clear()
    this.index.clear()
    this.quotes.clear()
  }

  async remove(id: string): Promise<void> {
    if (!id.startsWith('own-')) return
    await rm(join(this.custom, `${basename(id)}.json`), { force: true })
    this.cache.delete(id)
    this.index.delete(id)
    this.quotes.delete(id)
  }

  async chapter(id: string, book: number, chapter: number): Promise<string[]> {
    return (await this.get(id)).books[book]?.[chapter - 1] ?? []
  }

  async parallel(id: string, second: string, book: number, chapter: number): Promise<{ text: string; chapter: number; verse: number }[]> {
    const from = (await this.get(id)).books
    const to = (await this.get(second)).books
    return (from[book]?.[chapter - 1] ?? []).map((_, i) => {
      const p = mapPlace(from, to, book, { chapter, verse: i + 1 })
      return p ? { text: to[book][p.chapter - 1][p.verse - 1], ...p } : { text: '', chapter, verse: i + 1 }
    })
  }

  private quoteIndex(id: string): Promise<QuoteIndex> {
    let p = this.quotes.get(id)
    if (!p) {
      p = this.get(id).then((f) => QuoteIndex.build(f.books))
      p.catch(() => this.quotes.delete(id))
      this.quotes.set(id, p)
    }
    return p
  }

  /**
   * Проповідник може читати з будь-якого перекладу, тому шукаємо в усіх.
   * Те саме місце з різних перекладів повертається один раз, сусідні вірші об'єднуються.
   */
  async findQuotes(preferred: string, text: string, fresh?: number, near?: Near): Promise<QuoteMatch[]> {
    const everywhere = await this.quotesIn(preferred, text, fresh)
    if (!near) return everywhere
    // Спершу в названому розділі, потім у всій книзі. Там досить слабшого збігу,
    // але він не має ховати набагато точнішого вірша з іншої книги.
    const best = (list: QuoteMatch[]): number => Math.max(0, ...list.map((m) => m.score))
    for (const n of near.chapter ? [near, { book: near.book, chapter: null }] : [near]) {
      const inside = await this.quotesIn(preferred, text, fresh, n)
      if (inside.length && best(inside) > best(everywhere) - 0.12) return inside
    }
    return everywhere
  }

  /** Переклад, у якому уривок помітно ближчий до почутого, ніж в основному. */
  async closest(preferred: string, book: number, chapter: number, from: number, to: number, text: string): Promise<string | null> {
    const base = (await this.get(preferred)).books
    const at = { chapter, verse: from }
    let best: { id: string; share: number } | null = null
    let own = 0
    for (const t of await this.list()) {
      const books = (await this.get(t.id)).books
      const start = t.id === preferred ? at : mapPlace(base, books, book, at)
      if (!start) continue
      const passage = books[book][start.chapter - 1].slice(start.verse - 1, start.verse + (to - from)).join(' ')
      const share = (await this.quoteIndex(t.id)).share(text, passage)
      if (t.id === preferred) own = share
      if (!best || share > best.share) best = { id: t.id, share }
    }
    return best && best.id !== preferred && best.share >= 0.7 && best.share > own + 0.08 ? best.id : null
  }

  private async quotesIn(preferred: string, text: string, fresh?: number, near?: Near): Promise<QuoteMatch[]> {
    const list = await this.list()
    const base = (await this.get(preferred)).books
    const places = new Map<string, { place: Place; book: number; hits: { t: TranslationInfo; at: Place; score: number }[] }>()
    for (const info of list) {
      const own = (await this.get(info.id)).books
      for (const h of topMatches((await this.quoteIndex(info.id)).find(text, fresh, near && this.nearIn(own, base, near)))) {
        const at = { chapter: h.chapter, verse: h.verse }
        // Псалми в перекладах нумеруються по-різному: порівнюємо за нумерацією основного.
        const place = info.id === preferred ? at : (mapPlace(own, base, h.book, at) ?? at)
        const key = `${h.book}:${place.chapter}:${place.verse}`
        const entry = places.get(key) ?? { place, book: h.book, hits: [] }
        entry.hits.push({ t: info, at, score: h.score })
        places.set(key, entry)
      }
    }
    const sorted = [...places.values()].sort((a, b) => a.book - b.book || a.place.chapter - b.place.chapter || a.place.verse - b.place.verse)
    const runs: (typeof sorted)[] = []
    for (const p of sorted) {
      const last = runs[runs.length - 1]?.at(-1)
      if (last && last.book === p.book && last.place.chapter === p.place.chapter && p.place.verse === last.place.verse + 1) runs[runs.length - 1].push(p)
      else runs.push([p])
    }
    const out: QuoteMatch[] = []
    for (const run of runs) {
      const best = new Map<string, { t: TranslationInfo; score: number; n: number }>()
      for (const p of run) {
        for (const h of p.hits) {
          const b = best.get(h.t.id)
          best.set(h.t.id, { t: h.t, score: Math.max(b?.score ?? 0, h.score), n: (b?.n ?? 0) + 1 })
        }
      }
      // Показуємо тим перекладом, з якого читають; за однакового збігу основним.
      const ranked = [...best.values()].sort((a, b) => b.n - a.n || b.score - a.score || Number(b.t.id === preferred) - Number(a.t.id === preferred))
      const main = ranked[0]
      const at = run.flatMap((p) => p.hits.filter((h) => h.t.id === main.t.id).map((h) => h.at))
      const chapter = at[0].chapter
      const verses = at.filter((x) => x.chapter === chapter).map((x) => x.verse)
      const from = Math.min(...verses)
      const to = Math.max(...verses)
      const words = (await this.get(main.t.id)).books[run[0].book][chapter - 1].slice(from - 1, to).join(' ')
      out.push({
        translation: main.t.id, short: main.t.short, book: run[0].book, chapter, from, to, text: words,
        found: ranked.map((x) => x.t.short), score: Math.max(...ranked.map((x) => x.score))
      })
    }
    return out.sort((a, b) => b.to - b.from - (a.to - a.from) || b.score - a.score)
  }

  /** Псалом 23 основного перекладу може бути 22-м в іншому. */
  private nearIn(own: BibleFile['books'], base: BibleFile['books'], near: Near): Near {
    if (!near.chapter || own === base) return near
    return { book: near.book, chapter: mapPlace(base, own, near.book, { chapter: near.chapter, verse: 2 })?.chapter ?? near.chapter }
  }

  /** Готує пошук цитат, щоб перша фраза проповіді не чекала. */
  async warmQuotes(): Promise<void> {
    for (const t of await this.list()) await this.quoteIndex(t.id)
  }

  /** Індекс будується частинами: інакше вікна завмирали б на пів секунди на кожен переклад. */
  private build(id: string): Promise<Indexed> {
    let p = this.index.get(id)
    if (!p) {
      p = (async () => {
        const { books, short } = describeSource(await this.get(id))
        const hits: BibleHit[] = []
        const starts: number[] = []
        const parts: string[] = []
        let length = 0
        for (const [book, chapters] of books.entries()) {
          chapters.forEach((verses, c) =>
            verses.forEach((text, v) => {
              if (!text) return
              const norm = `\n ${normalize(text)}`
              hits.push({ translation: id, short, book, chapter: c + 1, verse: v + 1, text })
              starts.push(length)
              parts.push(norm)
              length += norm.length
            })
          )
          await new Promise((r) => setImmediate(r))
        }
        return { hits, starts, text: parts.join('') }
      })()
      p.catch(() => this.index.delete(id))
      this.index.set(id, p)
    }
    return p
  }

  /** Готує пошук для всіх перекладів наперед: після запуску й після імпорту. */
  async warm(): Promise<void> {
    for (const t of await this.list()) await this.build(t.id)
  }

  /** Спершу точна фраза, потім вірші з усіма словами. */
  async search(id: string, query: string, limit = 100): Promise<BibleHit[]> {
    const q = normalize(query)
    const words = q.split(' ').filter(Boolean)
    if (!words.length) return []
    const ix = await this.build(id)
    const found = new Set<number>()
    for (const n of versesWith(ix, ` ${q}`)) {
      found.add(n)
      if (found.size >= limit) break
    }
    if (words.length > 1 && found.size < limit) {
      // Найдовше слово зазвичай найрідкісніше: решту перевіряємо лише там, де воно є.
      const [rare, ...rest] = [...words].sort((a, b) => b.length - a.length)
      for (const n of versesWith(ix, ` ${rare}`)) {
        const verse = ix.text.slice(ix.starts[n], ix.starts[n + 1])
        if (rest.every((w) => verse.includes(` ${w}`))) found.add(n)
        if (found.size >= limit) break
      }
    }
    return [...found].map((n) => ix.hits[n])
  }

  async searchAll(first: string, query: string, limit = 100): Promise<BibleHit[]> {
    const ids = (await this.list()).map((t) => t.id).sort((a, b) => Number(b === first) - Number(a === first))
    const out: BibleHit[] = []
    for (const id of ids) out.push(...(await this.search(id, query, id === first ? limit : 20)))
    return out.slice(0, limit * 2)
  }
}
