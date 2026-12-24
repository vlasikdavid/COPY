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

export function describe(f: BibleFile, custom: boolean): TranslationInfo {
  const c = inCatalog(f.source ?? '', f.name)
  return {
    id: f.id, short: custom && c ? c.uk.split(/ \(|,/)[0] : f.short, name: custom && c ? c.uk : f.name, nameEn: c?.en ?? f.name,
    lang: f.lang, license: c?.license ?? 'unknown', custom, ...stats(f.books)
  }
}

export class Bibles {
  private cache = new Map<string, Promise<BibleFile>>()
  private quotes = new Map<string, { verses: BibleHit[]; postings: Map<string, number[]> }>()
  private index = new Map<string, { hit: BibleHit; norm: string }[]>()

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
      const { books } = await this.get(id)
      const verses: BibleHit[] = []
      const postings = new Map<string, number[]>()
      books.forEach((chapters, book) =>
        chapters.forEach((list, c) =>
          list.forEach((t, v) => {
            if (!t) return
            const n = verses.push({ book, chapter: c + 1, verse: v + 1, text: t }) - 1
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

  async search(id: string, query: string, limit = 100): Promise<BibleHit[]> {
    const words = normalize(query).split(' ').filter(Boolean)
    if (!words.length) return []
    let idx = this.index.get(id)
    if (!idx) {
      const { books } = await this.get(id)
      idx = books.flatMap((chapters, book) =>
        chapters.flatMap((verses, c) =>
          verses.flatMap((text, v) =>
            text ? [{ hit: { book, chapter: c + 1, verse: v + 1, text }, norm: ` ${normalize(text)}` }] : []
          )
        )
      )
      this.index.set(id, idx)
    }
    const out: BibleHit[] = []
    for (const { hit, norm } of idx) {
      if (words.every((w) => norm.includes(` ${w}`))) {
        out.push(hit)
        if (out.length >= limit) break
      }
    }
    return out
  }
}
