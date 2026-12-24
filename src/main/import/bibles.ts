import { DatabaseSync } from 'node:sqlite'
import { BOOKS, parseBibleFile } from '../../shared/bible'
import { normalize } from '../../shared/text'
import type { BibleFile } from '../../shared/types'
import { decode, plain } from './text'

export type ParsedBible = Omit<BibleFile, 'id'>

/** Файли модуля: з теки або з архіву. */
export interface Files {
  names: string[]
  read(name: string): Uint8Array
}

const RUSSIAN =
  'быт исх лев чис втор нав суд руф - - - - 1пар 2пар езд неем есф иов пс прит еккл песн ис иер плач иез дан ос иоил ам авд ион мих наум авв соф агг зах мал мф мк лк ин деян рим 1кор 2кор гал еф флп кол 1фес 2фес 1тим 2тим тит флм евр иак 1пет 2пет 1ин 2ин 3ин иуд откр'
    .split(' ')
const FILLER = new Set(
  'книга книги св святого святе послання пророка пророк апостола ап павла євангелія євангеліє від до мойсея мойсеєва а я е ша га та соборне перша перше друга друге третя третє четверта'.split(' ')
)
const ORDINALS: Record<string, string> = { перша: '1', перше: '1', друга: '2', друге: '2', третя: '3', третє: '3', четверта: '4' }

const squash = (s: string): string => normalize(s).replace(/ /g, '')

function bookByName(raw: string, chapters: number): number {
  const words = normalize(raw).split(' ')
  const ordinal = words.map((w) => ORDINALS[w]).find(Boolean) ?? ''
  const key = ordinal + words.filter((w) => !FILLER.has(w)).join('')
  // «1–4 Царств» і «1–2 Самуїлова, 1–2 Царів» мають однакові назви для різних книг: розрізняємо за кількістю розділів.
  if (/^[1-4]цар/.test(key)) return { 31: 8, 24: 9, 22: 10, 25: 11 }[chapters] ?? -1
  for (const k of [squash(raw), key]) {
    if (!k) continue
    const i = BOOKS.findIndex((b) => b.exact.has(k))
    if (i >= 0) return i
    const ru = RUSSIAN.indexOf(k)
    if (ru >= 0) return ru
  }
  return key.length >= 4 ? BOOKS.findIndex((b) => squash(b.name).startsWith(key)) : -1
}

const emptyBooks = (): string[][][] => BOOKS.map(() => [])

/** Доповнює пропуски: книги без тексту лишаються порожніми, вірші без тексту стають порожнім рядком. */
function finish(books: string[][][], name: string, short: string, lang: string): ParsedBible {
  const full = books.map((b) => Array.from(b, (c) => Array.from(c ?? [], (v) => v ?? '')))
  if (!full.some((b) => b.some((c) => c.some(Boolean)))) throw new Error('у модулі не знайдено віршів')
  return { name, short: (short || name).slice(0, 14), lang, books: full }
}

function put(books: string[][][], book: number, chapter: number, verse: number, text: string): void {
  if (!text || !(chapter >= 1 && chapter <= 200) || !(verse >= 1 && verse <= 200)) return
  const c = ((books[book][chapter - 1] ??= []))
  c[verse - 1] = c[verse - 1] ? `${c[verse - 1]} ${text}` : text
}

/** BibleQuote: bibleqt.ini і HTML-файл на кожну книгу. */
export function readBibleQuote(files: Files, iniName: string): ParsedBible {
  const ini = decode(files.read(iniName))
  const meta: Record<string, string> = {}
  const list: { path: string; names: string[]; chapters: number }[] = []
  for (const line of ini.split(/\r\n?|\n/)) {
    const m = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m) continue
    const key = m[1].toLowerCase()
    const book = list[list.length - 1]
    if (key === 'pathname') list.push({ path: m[2], names: [], chapters: 0 })
    else if (key === 'fullname' && book) book.names.unshift(m[2])
    else if (key === 'shortname' && book) book.names.push(...m[2].split(/\s+(?=\p{L}|\d)/u), ...m[2].split(/\s+/))
    else if (key === 'chapterqty' && book) book.chapters = Number(m[2]) || 0
    else meta[key] ??= m[2]
  }
  if (/^n/i.test(meta.bible ?? '')) throw new Error('це не Біблія, а інший модуль BibleQuote')
  if (!meta.chaptersign || !meta.versesign) throw new Error('у bibleqt.ini немає позначок розділів і віршів')

  const base = iniName.slice(0, iniName.length - 'bibleqt.ini'.length)
  const byLower = new Map(files.names.map((n) => [n.toLowerCase(), n]))
  const strong = /^y/i.test(meta.strongnumbers ?? '')
  const books = emptyBooks()
  for (const b of list) {
    const file = byLower.get((base + b.path.replace(/\\/g, '/')).toLowerCase())
    const book = b.names.map((n) => bookByName(n, b.chapters)).find((i) => i >= 0)
    if (!file || book === undefined || books[book].length) continue
    const html = decode(files.read(file), meta.defaultencoding)
    splitChapters(html, meta.chaptersign).forEach((part, c) => {
      // Розділ 0 містить вступ.
      const chapter = /^y/i.test(meta.chapterzero ?? '') ? c : c + 1
      const segments = splitBy(part, meta.versesign).slice(1)
      for (const s of segments) {
        const m = /^(?:\s|<[^>]+>)*(\d{1,3})[.:)]?(?!\d)/.exec(s)
        // Абзац без номера: підзаголовок редакції, а не вірш.
        if (!m) continue
        const text = plain(s.slice(m[0].length))
        put(books, book, chapter, Number(m[1]), strong ? text.replace(/\s\d{1,5}(?=[\s.,;:!?]|$)/g, '') : text)
      }
    })
  }
  const name = meta.biblename || 'Переклад'
  return finish(books, name, meta.bibleshortname ?? '', 'uk')
}

function splitBy(text: string, marker: string): string[] {
  const out: string[] = []
  const low = text.toLowerCase()
  const m = marker.toLowerCase()
  let from = 0
  for (let i = low.indexOf(m); i >= 0; i = low.indexOf(m, i + m.length)) {
    out.push(text.slice(from, i))
    from = i + m.length
  }
  out.push(text.slice(from))
  return out
}

/** Тією самою позначкою часто оформлено й назву книги, тому беремо лише заголовки з цифрою. */
function splitChapters(html: string, sign: string): string[] {
  const parts = splitBy(html, sign).slice(1)
  const numbered = parts.filter((p) => /^[^\d]{0,80}\d/.test(plain(p.slice(0, 200))))
  return numbered.length ? numbered : parts
}

const MYBIBLE = [
  10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 190, 220, 230, 240, 250, 260, 290, 300, 310, 330, 340,
  350, 360, 370, 380, 390, 400, 410, 420, 430, 440, 450, 460, 470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 590,
  600, 610, 620, 630, 640, 650, 660, 670, 680, 690, 700, 710, 720, 730
]

/** MyBible: база SQLite з таблицями info і verses. */
export function readMyBible(path: string, fallback: string): ParsedBible {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const has = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'verses'").get()
    if (!has) throw new Error('це не переклад MyBible')
    const info: Record<string, string> = {}
    for (const r of db.prepare('SELECT name, value FROM info').all()) info[String(r.name)] = String(r.value ?? '')
    const books = emptyBooks()
    for (const r of db.prepare('SELECT book_number AS b, chapter AS c, verse AS v, text AS t FROM verses').iterate()) {
      const book = MYBIBLE.indexOf(Number(r.b))
      if (book >= 0) put(books, book, Number(r.c), Number(r.v), plain(String(r.t ?? '')))
    }
    return finish(books, info.description || fallback, fallback, info.language || 'uk')
  } finally {
    db.close()
  }
}

export function readJsonBible(data: Uint8Array, fallback: string): ParsedBible {
  return parseBibleFile(JSON.parse(decode(data)), fallback)
}
