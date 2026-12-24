import { normalize } from './text'
import type { BibleFile } from './types'

/** [назва, коротка назва, інші скорочення та англійські назви]; порядок канонічний, 66 книг */
const RAW: [string, string, string][] = [
  ['Буття', 'Бут', 'genesis gen'],
  ['Вихід', 'Вих', 'exodus exod ex'],
  ['Левит', 'Лев', 'leviticus lev'],
  ['Числа', 'Чис', 'numbers num'],
  ['Повторення Закону', 'Повт', 'второзаконня втор deuteronomy deut'],
  ['Ісус Навин', 'Нав', 'joshua josh ісусанавина'],
  ['Судді', 'Суд', 'суддів judges judg'],
  ['Рут', 'Рут', 'рути ruth'],
  ['1 Самуїлова', '1 Сам', '1 samuel 1 sam'],
  ['2 Самуїлова', '2 Сам', '2 samuel 2 sam'],
  ['1 Царів', '1 Цар', '1 kings 1 kgs'],
  ['2 Царів', '2 Цар', '2 kings 2 kgs'],
  ['1 Хронік', '1 Хр', '1 параліпоменон 1 пар 1 chronicles 1 chr'],
  ['2 Хронік', '2 Хр', '2 параліпоменон 2 пар 2 chronicles 2 chr'],
  ['Ездра', 'Езд', 'ездри ezra'],
  ['Неемія', 'Неем', 'неемії nehemiah neh'],
  ['Естер', 'Ест', 'есфір esther esth'],
  ['Йов', 'Йов', 'іов йова job'],
  ['Псалми', 'Пс', 'псалом псалтир psalms psalm ps'],
  ['Приповісті', 'Прип', 'притчі прит proverbs prov приказки'],
  ['Екклезіяст', 'Екл', 'еклезіаст екк проповідник ecclesiastes eccl'],
  ['Пісня над піснями', 'Пісн', 'пісня пісень song of songs song of solomon song'],
  ['Ісая', 'Іс', 'ісаї ісаія isaiah isa'],
  ['Єремія', 'Єр', 'єремії jeremiah jer'],
  ['Плач Єремії', 'Плач', 'lamentations lam'],
  ['Єзекіїль', 'Єз', 'єзекіїля ezekiel ezek'],
  ['Даниїл', 'Дан', 'даниїла daniel dan'],
  ['Осія', 'Ос', 'осії hosea hos'],
  ['Йоїл', 'Йоїл', 'йоіла joel'],
  ['Амос', 'Ам', 'амоса amos'],
  ['Овдій', 'Овд', 'авдій obadiah obad'],
  ['Йона', 'Йона', 'йони jonah'],
  ['Михей', 'Мих', 'михея micah mic'],
  ['Наум', 'Наум', 'nahum nah'],
  ['Авакум', 'Ав', 'habakkuk hab'],
  ['Софонія', 'Соф', 'zephaniah zeph'],
  ['Огій', 'Ог', 'аггей haggai hag'],
  ['Захарія', 'Зах', 'zechariah zech'],
  ['Малахія', 'Мал', 'malachi mal'],
  ['Матвія', 'Мт', 'матвій матвія матея мат мв matthew matt mt'],
  ['Марка', 'Мк', 'марко мар mark mk'],
  ['Луки', 'Лк', 'лука лук luke lk'],
  ['Івана', 'Ів', 'іван йоана ін john jn'],
  ['Дії апостолів', 'Дії', 'дія діяння acts'],
  ['Римлян', 'Рим', 'до римлян romans rom'],
  ['1 Коринтян', '1 Кор', '1 до коринтян 1 корінтян 1 corinthians 1 cor'],
  ['2 Коринтян', '2 Кор', '2 до коринтян 2 корінтян 2 corinthians 2 cor'],
  ['Галатів', 'Гал', 'до галатів galatians gal'],
  ['Ефесян', 'Еф', 'до ефесян ephesians eph'],
  ["Филип'ян", 'Флп', 'до филипян фил philippians phil'],
  ['Колосян', 'Кол', 'до колосян colossians col'],
  ['1 Солунян', '1 Сол', '1 до солунян 1 фес 1 thessalonians 1 thess'],
  ['2 Солунян', '2 Сол', '2 до солунян 2 фес 2 thessalonians 2 thess'],
  ['1 Тимофія', '1 Тим', '1 до тимофія 1 timothy 1 tim'],
  ['2 Тимофія', '2 Тим', '2 до тимофія 2 timothy 2 tim'],
  ['Тита', 'Тит', 'до тита titus'],
  ['Филимона', 'Флм', 'до филимона philemon phlm'],
  ['Євреїв', 'Євр', 'до євреїв hebrews heb'],
  ['Якова', 'Як', 'яків james jas'],
  ['1 Петра', '1 Пет', '1 петро 1 peter 1 pet'],
  ['2 Петра', '2 Пет', '2 петро 2 peter 2 pet'],
  ['1 Івана', '1 Ів', '1 іван 1 john 1 jn'],
  ['2 Івана', '2 Ів', '2 іван 2 john 2 jn'],
  ['3 Івана', '3 Ів', '3 іван 3 john 3 jn'],
  ['Юди', 'Юди', 'юда jude'],
  ["Об'явлення", 'Об', 'одкровення одкр апокаліпсис revelation rev']
]

const squash = (s: string): string => normalize(s).replace(/ /g, '')

export const BOOKS = RAW.map(([name, short, extra]) => ({
  name,
  short,
  exact: new Set([squash(name), squash(short), ...aliases(extra)])
}))

/** «1 john 1 jn» → [«1john», «1jn»]; звичайні слова окремо і разом. */
function aliases(extra: string): string[] {
  if (/^\d/.test(extra)) return extra.split(/ (?=\d)/).map(squash)
  return [...extra.split(' ').filter((w) => w.length > 1 && !['до', 'of'].includes(w)).map(squash), squash(extra)]
}

export function findBook(query: string): number {
  const q = squash(query)
  if (!q) return -1
  const exact = BOOKS.findIndex((b) => b.exact.has(q))
  if (exact >= 0) return exact
  const byName = BOOKS.findIndex((b) => squash(b.name).startsWith(q))
  if (byName >= 0) return byName
  return BOOKS.findIndex((b) => [...b.exact].some((a) => a.startsWith(q)))
}

export interface BibleRef {
  book: number
  chapter: number
  from: number | null
  to: number | null
}

/** «Ів 3:16-18», «1 Кор 13», «Пс 23 1», «John 3:16» */
export function parseRef(input: string): BibleRef | null {
  const m = /^\s*((?:[123]\s*)?[^\d]+?)\.?\s*(\d+)(?:\s*[:.,\s]\s*(\d+)(?:\s*[-–—]\s*(\d+))?)?\s*$/u.exec(input)
  if (!m) return null
  const book = findBook(m[1])
  if (book < 0) return null
  const from = m[3] ? Number(m[3]) : null
  const to = m[4] ? Number(m[4]) : from
  return { book, chapter: Number(m[2]), from, to: from !== null && to !== null ? Math.max(from, to) : null }
}

export function formatRef(book: number, chapter: number, from?: number | null, to?: number | null): string {
  const base = `${BOOKS[book]?.name ?? '?'} ${chapter}`
  if (!from) return base
  return to && to !== from ? `${base}:${from}–${to}` : `${base}:${from}`
}

/** Прибирає сліди інших видань: «(23-1) Ніхто…», «32 (13.1)Отже», «Давида.Господь». */
function cleanVerse(t: string): string {
  return t
    .replace(/^\s*\d*\s*\(\d+[-.:]\d+\)\s*/, '')
    .replace(/(\p{Ll}[.!?])(?=\p{Lu})/gu, '$1 ')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[,.;:!?\]])/g, '')
    .replace(/\[ /g, '[')
    .trim()
}

/**
 * Приймає формат програми (масиви) або { books: [{ no?, chapters: [{ chapter | n, verses: [{ verse | number | n, text }] }] }] }.
 * Без поля no має бути рівно 66 книг; із ним переклад може бути неповним, а книги після 66-ї пропускаються.
 */
export function parseBibleFile(data: unknown, fallbackName: string): Omit<BibleFile, 'id'> {
  const d = data as Record<string, any>
  if (!Array.isArray(d?.books)) throw new Error('У файлі немає списку книг "books"')
  const numbered = d.books.length > 0 && d.books.every((b: any) => Number.isInteger(b?.no))
  if (!numbered && d.books.length !== 66) throw new Error('У файлі має бути 66 книг у полі "books"')
  const books: string[][][] = BOOKS.map(() => [])
  d.books.forEach((b: any, i: number) => {
    const at = numbered ? b.no - 1 : i
    if (at < 0 || at > 65) return
    const place = BOOKS[at].name
    const chapters = Array.isArray(b) ? b : b?.chapters
    if (!Array.isArray(chapters)) throw new Error(`Немає розділів: ${place}`)
    const out: string[][] = []
    chapters.forEach((c: any, ci: number) => {
      const verses = Array.isArray(c) ? c : c?.verses
      const cn = Array.isArray(c) ? ci + 1 : Number(c?.chapter ?? c?.n ?? ci + 1)
      if (!Array.isArray(verses) || !Number.isInteger(cn) || cn < 1 || cn > 200) throw new Error(`Некоректний розділ: ${place} ${ci + 1}`)
      const list: string[] = []
      verses.forEach((v: any, vi: number) => {
        const n = typeof v === 'string' ? vi + 1 : Number(v?.verse ?? v?.number ?? v?.n ?? vi + 1)
        const text = typeof v === 'string' ? v : v?.text
        if (!Number.isInteger(n) || n < 1 || n > 200 || typeof text !== 'string') throw new Error(`Некоректний вірш: ${place} ${cn}`)
        list[n - 1] = cleanVerse(text)
      })
      out[cn - 1] = Array.from(list, (t) => t ?? '')
    })
    books[at] = Array.from(out, (c) => c ?? [])
  })
  if (!books.some((b) => b.some((c) => c.some(Boolean)))) throw new Error('У файлі немає тексту віршів')
  const str = (v: unknown, f: string): string => (typeof v === 'string' && v.trim() ? v.trim() : f)
  const name = str(d.name ?? d.title ?? d.translation, fallbackName)
  // «Огієнко (Біблія, переклад І. Огієнка)» → на слайді досить «Огієнко».
  const short = str(d.short ?? d.abbreviation, name.split(/[(,]/)[0].trim() || name)
  return { name, short: short.slice(0, 22), lang: str(d.lang ?? d.language, 'uk'), books }
}
