import { existsSync, readdirSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { normalize } from '../shared/text'
import type { BibleFile, BibleHit, TranslationInfo } from '../shared/types'

export class Bibles {
  private cache = new Map<string, Promise<BibleFile>>()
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
        const { short, name, lang } = await this.get(id)
        out.push({ id, short, name, lang, custom: custom.includes(id) })
      } catch (e) {
        console.error(`Переклад ${id} не читається`, e)
      }
    }
    return out
  }

  /** Повторний імпорт перекладу з тією самою назвою замінює попередній. */
  async add(parsed: Omit<BibleFile, 'id'>): Promise<TranslationInfo> {
    const id = `own-${createHash('sha256').update(parsed.name).digest('hex').slice(0, 10)}`
    await mkdir(this.custom, { recursive: true })
    await writeFile(join(this.custom, `${id}.json`), JSON.stringify({ id, ...parsed }))
    this.cache.delete(id)
    this.index.delete(id)
    return { id, short: parsed.short, name: parsed.name, lang: parsed.lang, custom: true }
  }

  async remove(id: string): Promise<void> {
    if (!id.startsWith('own-')) return
    await rm(join(this.custom, `${basename(id)}.json`), { force: true })
    this.cache.delete(id)
    this.index.delete(id)
  }

  async chapter(id: string, book: number, chapter: number): Promise<string[]> {
    return (await this.get(id)).books[book]?.[chapter - 1] ?? []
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
