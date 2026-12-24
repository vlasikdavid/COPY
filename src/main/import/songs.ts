import { inflateSync } from 'node:zlib'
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
    if (end > this.b.length) throw new RangeError('рядок виходить за межі файлу')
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
  throw new Error('не вдалося розпакувати вміст')
}

const tidy = (s: string): string =>
  s.replace(/\r\n?/g, '\n').replace(/<\/?[a-z][^>\n]*>/gi, '').split('\n').map((l) => l.trim()).join('\n').trim()

/** Частини пісні → формат редактора: [Мітка] і порожній рядок між слайдами. */
export function joinParts(parts: { name: string; text: string }[]): string {
  return parts
    .map((p) => ({ name: p.name.replace(/[[\]\n\r]/g, '').trim(), text: tidy(p.text) }))
    .filter((p) => p.text)
    .map((p) => (p.name ? `[${p.name}]\n${p.text}` : p.text))
    .join('\n\n')
}

/** Пісенник VisioBible (.vbm). */
export function readVbm(data: Buffer): ImportedSong[] {
  if (data.length < 36 || data.toString('latin1', 0, 16) !== MAGIC) throw new Error('це не модуль VisioBible')
  try {
    const r = new Reader(unpack(data))
    const book = r.str().trim()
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
      const number = /\$ID\$=[ \t]*([^\r\n]+)/.exec(r.str())?.[1].trim()
      const parts: { name: string; text: string }[] = []
      for (let n = r.u32(); n > 0; n--) {
        parts.push({ name: r.str(), text: r.str() })
        r.u32()
      }
      const text = joinParts(parts)
      if (text) songs.push({ title: title || text.split('\n').find((l) => !l.startsWith('['))!, author, text, book, number })
    }
    return songs
  } catch (e) {
    if (e instanceof RangeError) throw new Error('невідома будова пісенника', { cause: e })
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
