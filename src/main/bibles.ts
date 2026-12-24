import { t } from '../shared/i18n'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { writeSafe } from './files'
import { normalize } from '../shared/text'
import { mapPlace } from '../shared/versification'
import { inCatalog } from '../shared/catalog'
import type { BibleFile, BibleHit, BibleStats, QuoteHit, TranslationInfo } from '../shared/types'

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

/** Початок слова замість цілого: «полюбив» і «полюбивши» вважаємо одним. */
const stems = (s: string): string[] =>
  normalize(s).split(' ').filter((w) => w.length > 2).map((w) => w.slice(0, 5))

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
  const c = inCatalog(f.source ?? '', f.name)
  return {
    id: f.id, short: custom && c ? c.uk.split(/ \(|,/)[0] : f.short, name: custom && c ? c.uk : f.name, nameEn: c?.en ?? f.name,
    lang: f.lang, license: c?.license ?? 'unknown', custom, ...size
  }
}

export class Bibles {
  private cache = new Map<string, Promise<BibleFile>>()
  private quotes = new Map<string, { verses: BibleHit[]; postings: Map<string, number[]> }>()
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
    return out
  }

  /** Той самий переклад з іншого джерела оновлює наявний, а не з'являється вдруге. */
  async existing(parsed: Omit<BibleFile, 'id'>): Promise<string | null> {
    const entry = inCatalog(parsed.source ?? '', parsed.name)
    for (const t of await this.list()) {
      if (!t.custom) continue
      const f = await this.get(t.id)
      if (f.name === parsed.name || (entry && inCatalog(f.source ?? '', f.name)?.key === entry.key)) return t.id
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

  /** Шукає вірш, найбільше схожий на почуту фразу. Рідкісні слова важать більше за часті. */
  async quote(id: string, text: string): Promise<QuoteHit | null> {
    const words = [...new Set(stems(text))]
    if (words.length < 5) return null
    let q = this.quotes.get(id)
    if (!q) {
      const { books, short } = describeSource(await this.get(id))
      const verses: BibleHit[] = []
      const postings = new Map<string, number[]>()
      books.forEach((chapters, book) =>
        chapters.forEach((list, c) =>
          list.forEach((t, v) => {
            if (!t) return
            const n = verses.push({ translation: id, short, book, chapter: c + 1, verse: v + 1, text: t }) - 1
            for (const s of new Set(stems(t))) {
              const p = postings.get(s)
              if (p) p.push(n)
              else postings.set(s, [n])
            }
          })
        )
      )
      q = { verses, postings }
      this.quotes.set(id, q)
    }
    const weight = (n: number): number => Math.log(q.verses.length / n)
    const score = new Map<number, { sum: number; hits: number }>()
    let total = 0
    for (const w of words) {
      const p = q.postings.get(w)
      // Слово, якого немає в перекладі, теж знижує певність.
      total += p ? weight(p.length) : 6
      for (const n of p ?? []) {
        const s = score.get(n) ?? { sum: 0, hits: 0 }
        s.sum += weight(p!.length)
        s.hits++
        score.set(n, s)
      }
    }
    let best = -1
    let top = 0
    for (const [n, s] of score) if (s.hits >= 5 && s.sum > top) [best, top] = [n, s.sum]
    const confidence = best < 0 ? 0 : top / total
    return confidence >= 0.62 ? { ...q.verses[best], confidence: Math.min(0.99, confidence) } : null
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
