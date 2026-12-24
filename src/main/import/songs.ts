import { t } from '../../shared/i18n'
import { inflateSync } from 'node:zlib'
import { reflow } from '../../shared/text'
import type { ImportedSong } from '../../shared/types'

const MAGIC = 'VisioBibleModule'

class Reader {
  at = 0
  constructor(private b: Buffer) {}
  u32(): number {
    const v = this.b.readUInt32LE(this.at)
    this.at += 4
    return v
  }
  str(): string {
    const end = this.at + 2 + this.b.readUInt16LE(this.at) * 2
    if (end > this.b.length) throw new RangeError(t('songs.aStringRunsPastThe'))
    const s = this.b.toString('utf16le', this.at + 2, end)
    this.at = end
    return s
  }
}

function unpack(data: Buffer): Buffer {
  const packed = data.readUInt32LE(20)
  const size = data.readUInt32LE(24)
  // Заголовок містить дві назви змінної довжини, тож шукаємо початок zlib-потоку й звіряємо розмір.
  for (let i = data.indexOf(0x78, 32); i >= 0; i = data.indexOf(0x78, i + 1)) {
    if (data.readUInt16BE(i) % 31 !== 0) continue
    try {
      const out = inflateSync(data.subarray(i, i + packed), { maxOutputLength: size + 1 })
      if (out.length === size) return out
    } catch {
      // Не той байт 0x78, шукаємо далі.
    }
  }
  throw new Error(t('songs.couldNotUnpackTheContents'))
}

const tidy = (s: string): string =>
  s.replace(/\r\n?|\v/g, '\n').replace(/<\/?[a-z][^>\n]*>/gi, '').split('\n').map((l) => l.trim()).join('\n').trim()

/** Частини пісні → формат редактора: [Мітка] і порожній рядок між слайдами. Куплети без номера нумеруємо. */
export function joinParts(parts: { name: string; text: string }[]): string {
  const clean = parts
    .map((p) => ({ name: p.name.replace(/[[\]\s]+/g, ' ').replace(/[:\s]+$/, '').trim(), text: reflow(tidy(p.text)) }))
    .filter((p) => p.text)
    .map((p) => ({ ...p, name: p.name.charAt(0).toUpperCase() + p.name.slice(1).toLowerCase() }))
  const verses = clean.filter((p) => p.name === 'Куплет').length
  let n = 0
  return clean
    .map((p) => (p.name === 'Куплет' && verses > 1 ? { ...p, name: `Куплет ${++n}` } : p))
    .map((p) => (p.name ? `[${p.name}]\n${p.text}` : p.text))
    .join('\n\n')
}

/**
 * Номер пісні у VisioBible буває у полі $ID$, на початку назви («100_О, як радісно») або лише як порядок у збірнику.
 * $ID$, далекий від порядку, лишився від копіювання з іншої пісні.
 */
export function numberAndTitle(rawTitle: string, meta: string, index: number): { number: string; title: string } {
  const title = rawTitle.trim()
  const prefix = /^(\d{1,5})_\s*(.*)$/s.exec(title)
  if (prefix) return { number: prefix[1], title: prefix[2] }
  const id = /\$ID\$=[ \t]*(\d+)/.exec(meta)?.[1]
  return { number: id && Math.abs(Number(id) - index) <= 60 ? id : String(index), title }
}

function toSong(book: string, index: number, rawTitle: string, author: string, meta: string, parts: { name: string; text: string }[]): ImportedSong | null {
  const text = joinParts(parts)
  if (!text) return null
  const { number, title } = numberAndTitle(rawTitle, meta, index)
  const first = text.split('\n').find((l) => l && !l.startsWith('['))!
  const name = (title || first).replace(/[\s,;–—-]+$/, '')
  return { title: name.charAt(0).toUpperCase() + name.slice(1), author, text, book, number }
}

/** «ПСАЛМОСПIВИ» з латинською I: виправляємо, інакше пошук і сортування її не знаходять. */
const cyrillicTitle = (s: string): string => (/\p{Script=Cyrillic}/u.test(s) ? s.replace(/(?<=\p{Script=Cyrillic})I|I(?=\p{Script=Cyrillic})/gu, 'І') : s).trim()

/** Збірник у JSON: { module, title, songs: [{ idx, title, tune, chunks: [{ type, text }] }] } */
export function readJsonSongs(data: any): ImportedSong[] {
  const book = cyrillicTitle(String(data.title ?? data.module ?? 'Збірник'))
  return data.songs.flatMap((s: any, i: number) => {
    if (!Array.isArray(s?.chunks)) return []
    const parts = s.chunks.map((c: any) => ({ name: String(c?.type ?? ''), text: String(c?.text ?? '') }))
    return toSong(book, Number(s.idx) || i + 1, String(s.title ?? ''), '', String(s.tune ?? ''), parts) ?? []
  })
}

/** Пісенник VisioBible (.vbm). */
export function readVbm(data: Buffer): ImportedSong[] {
  if (data.length < 36 || data.toString('latin1', 0, 16) !== MAGIC) throw new Error(t('songs.thisIsNotAVisiobible'))
  try {
    const r = new Reader(unpack(data))
    const book = cyrillicTitle(r.str())
    r.str()
    r.u32()
    r.str()
    const count = r.u32()
    const songs: ImportedSong[] = []
    for (let i = 0; i < count; i++) {
      const title = r.str().trim()
      r.str()
      const author = r.str().trim()
      r.u32()
      const meta = r.str()
      const parts: { name: string; text: string }[] = []
      for (let n = r.u32(); n > 0; n--) {
        parts.push({ name: r.str(), text: r.str() })
        r.u32()
      }
      const song = toSong(book, i + 1, title, author, meta, parts)
      if (song) songs.push(song)
    }
    return songs
  } catch (e) {
    if (e instanceof RangeError) throw new Error(t('songs.unknownSongbookStructure'), { cause: e })
    throw e
  }
}

/** Текстовий файл: одна пісня або збірник із заголовками «12. Назва» після порожнього рядка. */
export function readTxt(content: string, name: string): ImportedSong[] {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  const heads = [...text.matchAll(/(?:^|\n[ \t]*\n)[ \t]*(\d{1,5})\.[ \t]+([^\n]+)\n/g)]
  // Куплети теж нумерують «1. …»; у збірнику після кожного заголовка йде порожній рядок або номери сягають далі.
  const last = heads.length ? Number(heads[heads.length - 1][1]) : 0
  const ascending = heads.every((h, i) => i === 0 || Number(h[1]) > Number(heads[i - 1][1]))
  if (heads.length < 3 || !ascending || last < 12) return [{ title: name, author: '', text }]
  return heads
    .map((h, i) => ({
      title: h[2].trim(),
      author: '',
      number: h[1],
      book: name,
      text: tidy(text.slice(h.index + h[0].length, heads[i + 1]?.index ?? text.length))
    }))
    .filter((s) => s.text)
}
