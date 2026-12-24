import { readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, relative, sep } from 'node:path'
import { unzipSync } from 'fflate'
import { detectLanguage } from '../../shared/language'
import type { ImportedSong } from '../../shared/types'
import { readBibleQuote, readMyBible, type Files, type ParsedBible } from './bibles'
import { readJsonSongs, readTxt, readVbm } from './songs'
import { parseBibleFile } from '../../shared/bible'
import { decode } from './text'

const SINGLE = '*.txt'

export interface FoundBook {
  file: string
  name: string
  lang: string
  songs: ImportedSong[]
}

export interface Found {
  books: FoundBook[]
  bibles: (ParsedBible & { source: string })[]
  failed: string[]
}

const isIni = (name: string): boolean => /(^|\/)bibleqt\.ini$/i.test(name)
const isMyBible = (name: string): boolean =>
  /\.sqlite3$/i.test(name) && !/\.(commentaries|dictionary|crossreferences|subheadings|devotions|plan|words?|lexicon)\.sqlite3$/i.test(name)
const stem = (path: string): string => basename(path, extname(path))

function walk(dir: string, depth = 0): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.')) return []
    const p = join(dir, e.name)
    if (e.isDirectory()) return depth < 6 ? walk(p, depth + 1) : []
    return e.isFile() ? [p] : []
  })
}

const folderFiles = (dir: string): Files => ({
  names: walk(dir).map((p) => relative(dir, p).split(sep).join('/')),
  read: (name) => readFileSync(join(dir, name))
})

/** Читає вибрані файли або всю теку з модулями. Один зіпсований файл не зупиняє решту. */
export async function importPaths(paths: string[]): Promise<Found> {
  const out: Found = { books: [], bibles: [], failed: [] }
  const addSongs = (file: string, songs: ImportedSong[]): void => {
    if (!songs.length) throw new Error('немає пісень із текстом')
    // Окремі пісні з текстових файлів показуємо одним рядком.
    const single = songs.length === 1 && !songs[0].book
    const group = single && out.books.find((b) => b.file === SINGLE)
    if (group) {
      group.songs.push(...songs)
      group.lang = detectLanguage(group.songs.map((s) => s.text).join('\n'))
    } else {
      out.books.push({
        file: single ? SINGLE : file, name: single ? 'Окремі пісні' : (songs[0].book ?? file),
        lang: detectLanguage(songs.map((s) => s.text).join('\n')), songs
      })
    }
  }
  const addBible = (source: string, b: ParsedBible): void => {
    // Мову визначаємо з тексту: у модулях її часто не вказано.
    const sample = b.books.flatMap((x) => (x[0] ?? []).slice(0, 5)).join(' ')
    const lang = detectLanguage(sample)
    out.bibles.push({ ...b, source, lang: lang === 'other' ? b.lang : lang })
  }
  const attempt = async (label: string, fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn()
    } catch (e) {
      out.failed.push(`${label}: ${e instanceof SyntaxError ? 'файл пошкоджено' : e instanceof Error ? e.message : e}`)
    }
  }

  /** Збірник пісень або переклад Біблії. false: сторонній JSON. */
  const json = (data: Uint8Array, name: string): boolean => {
    const d = JSON.parse(decode(data))
    if (Array.isArray(d?.songs)) addSongs(name, readJsonSongs(d))
    else if (Array.isArray(d?.books)) addBible(name, parseBibleFile(d, name))
    else return false
    return true
  }

  const zip = async (path: string): Promise<void> => {
    const wanted = /(\.(vbm|ini|html?|txt|xhtml|sqlite3|json))$/i
    const entries = unzipSync(readFileSync(path), { filter: (f) => wanted.test(f.name) && f.originalSize < 200_000_000 })
    const names = Object.keys(entries)
    const files: Files = { names, read: (n) => entries[n] }
    let used = false
    for (const n of names) {
      if (isIni(n)) addBible(basename(dirname(n)) || stem(path), readBibleQuote(files, n))
      else if (/\.json$/i.test(n)) {
        if (!json(entries[n], stem(n))) continue
      } else if (/\.vbm$/i.test(n)) addSongs(basename(n), readVbm(Buffer.from(entries[n])))
      else if (isMyBible(n)) {
        // SQLite читає лише файл на диску.
        const dir = await mkdtemp(join(tmpdir(), 'svitlo-import-'))
        try {
          await writeFile(join(dir, 'module.sqlite3'), entries[n])
          addBible(stem(n), readMyBible(join(dir, 'module.sqlite3'), stem(n)))
        } finally {
          await rm(dir, { recursive: true, force: true })
        }
      } else continue
      used = true
    }
    if (!used) throw new Error('в архіві немає модулів, які програма вміє читати')
  }

  const one = async (path: string, chosen: boolean): Promise<void> => {
    const label = basename(path)
    const lower = label.toLowerCase()
    if (lower === 'bibleqt.ini') {
      await attempt(basename(dirname(path)), () => addBible(basename(dirname(path)), readBibleQuote(folderFiles(dirname(path)), label)))
    } else if (lower.endsWith('.vbm')) await attempt(label, () => addSongs(label, readVbm(readFileSync(path))))
    else if (isMyBible(lower)) await attempt(label, () => addBible(stem(path), readMyBible(path, stem(path))))
    else if (lower.endsWith('.zip')) {
      // У теці можуть лежати й сторонні архіви: про них не звітуємо.
      const before = out.failed.length
      await attempt(label, () => zip(path))
      if (!chosen) out.failed = out.failed.filter((f, i) => i < before || !f.includes('в архіві немає модулів'))
    } else if (chosen && lower.endsWith('.txt')) {
      await attempt(label, () => addSongs(label, readTxt(decode(readFileSync(path)), stem(path))))
    } else if (chosen && lower.endsWith('.json')) {
      await attempt(label, () => {
        if (!json(readFileSync(path), stem(path))) throw new Error('це не пісенник і не переклад Біблії')
      })
    } else if (chosen) out.failed.push(`${label}: непідтримуваний формат`)
  }

  for (const p of paths) {
    if (statSync(p).isDirectory()) {
      const files = walk(p)
      for (const f of files) await one(f, false)
      // .vbi супроводжує .vbm. Сам по собі пісень не дає, але мовчати про нього не можна.
      const have = new Set(files.map((f) => f.toLowerCase()))
      for (const f of files) {
        if (/\.vbi$/i.test(f) && !have.has(f.toLowerCase().replace(/vbi$/, 'vbm'))) out.failed.push(`${basename(f)}: поруч немає файлу .vbm з піснями`)
      }
    }
    else await one(p, true)
  }
  return out
}
