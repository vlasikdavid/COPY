import { normalize } from './text'
import type { Song } from './types'

interface Entry {
  title: string
  /** Рядки тексту: '\n' на початку кожного, слова через пробіл. Так видно і початок рядка, і межу слова. */
  body: string
}

/** Прив'язано до об'єкта пісні: після змін у бібліотеці перераховуються лише змінені пісні. */
const cache = new WeakMap<Song, Entry>()
const lines = (s: Song): string[] => s.text.split('\n').filter((l) => l.trim() && !/^\s*\[.+\]\s*$/.test(l))

function entry(s: Song): Entry {
  let e = cache.get(s)
  if (!e) {
    e = { title: normalize(s.title), body: [s.title, ...lines(s), s.author].map((l) => `\n${normalize(l)}`).join('') }
    cache.set(s, e)
  }
  return e
}

/** Готує індекс наперед, щоб перший пошук був таким самим швидким, як і наступні. */
export const indexSongs = (songs: Song[]): void => songs.forEach(entry)

/** Рядок зі збігом потрібен лише для пісень, які список справді показує. */
export const SHOWN = 200

export interface SongHit {
  song: Song
  /** Рядок, де знайдено запит; порожній, якщо збіглися номер чи назва */
  line: string
}

const hasWord = (body: string, w: string): boolean => body.includes(` ${w}`) || body.includes(`\n${w}`)

/** Номер → початок назви → назва → початок рядка → фраза → усі слова в будь-якому порядку. */
export function searchSongs(songs: Song[], query: string, limit = Infinity): SongHit[] {
  const q = normalize(query)
  if (!q) return songs.slice(0, limit).map((song) => ({ song, line: '' }))
  const words = q.split(' ')
  const groups: Song[][] = [[], [], [], [], [], []]
  for (const s of songs) {
    const { title, body } = entry(s)
    const rank =
      s.number === q ? 0
      : title.startsWith(q) ? 1
      : ` ${title}`.includes(` ${q}`) ? 2
      : body.includes(`\n${q}`) ? 3
      : body.includes(` ${q}`) ? 4
      : words.length > 1 && words.every((w) => hasWord(body, w)) ? 5
      : -1
    if (rank >= 0) groups[rank].push(s)
  }
  const out: SongHit[] = []
  for (const [rank, group] of groups.entries()) {
    for (const song of group) {
      if (out.length >= limit) return out
      out.push({ song, line: rank < 3 || out.length >= SHOWN ? '' : matchLine(song, q, words) })
    }
  }
  return out
}

/** Рядок зі збігом для пісні, до якої список догортали: наперед їх пораховано лише для початку. */
export function lineOf(s: Song, query: string): string {
  const q = normalize(query)
  if (!q || s.number === q || ` ${entry(s).title}`.includes(` ${q}`)) return ''
  return matchLine(s, q, q.split(' '))
}

function matchLine(s: Song, q: string, words: string[]): string {
  const list = lines(s)
  const norm = list.map((l) => ` ${normalize(l)}`)
  let i = norm.findIndex((l) => l.includes(` ${q}`))
  if (i < 0) i = norm.findIndex((l) => l.includes(` ${words[0]}`))
  return list[i]?.trim() ?? ''
}
