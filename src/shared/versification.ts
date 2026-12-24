import type { BibleFile } from './types'

export type Scheme = 'mt' | 'lxx'

const PSALMS = 18
const JOEL = 28
const MALACHI = 38

/** Огієнко, Турконяк 2006 і Деркач рахують псалми за Септуагінтою: там 9 і 10 псалми об'єднані. */
export function psalmScheme(books: BibleFile['books']): Scheme {
  return (books[PSALMS]?.[8]?.length ?? 0) > 30 ? 'lxx' : 'mt'
}

export interface Place {
  chapter: number
  verse: number
}

/** 20 віршів у 9 псалмі без заголовка, 21 із заголовком. */
const splitNine = (books: BibleFile['books']): number => ((books[PSALMS][8]?.length ?? 39) > 38 ? 21 : 20)

function toMt(p: Place, books: BibleFile['books']): Place {
  const { chapter: c, verse: v } = p
  const nine = splitNine(books)
  if (c === 9) return v <= nine ? p : { chapter: 10, verse: v - nine }
  if (c >= 10 && c <= 112) return { chapter: c + 1, verse: v }
  if (c === 113) return v <= 8 ? { chapter: 114, verse: v } : { chapter: 115, verse: v - 8 }
  if (c === 114) return { chapter: 116, verse: v }
  if (c === 115) return { chapter: 116, verse: v + 9 }
  if (c >= 116 && c <= 145) return { chapter: c + 1, verse: v }
  if (c === 146) return { chapter: 147, verse: v }
  if (c === 147) return { chapter: 147, verse: v + 11 }
  return p
}

function toLxx(p: Place, books: BibleFile['books']): Place {
  const { chapter: c, verse: v } = p
  if (c === 10) return { chapter: 9, verse: v + splitNine(books) }
  if (c >= 11 && c <= 113) return { chapter: c - 1, verse: v }
  if (c === 114) return { chapter: 113, verse: v }
  if (c === 115) return { chapter: 113, verse: v + 8 }
  if (c === 116) return v <= 9 ? { chapter: 114, verse: v } : { chapter: 115, verse: v - 9 }
  if (c >= 117 && c <= 146) return { chapter: c - 1, verse: v }
  if (c === 147) return v <= 11 ? { chapter: 146, verse: v } : { chapter: 147, verse: v - 11 }
  return p
}

/** Де той самий вірш стоїть в іншому перекладі. null: там такого вірша немає. */
export function mapPlace(from: BibleFile['books'], to: BibleFile['books'], book: number, place: Place): Place | null {
  let p = place
  if (book === PSALMS) {
    const a = psalmScheme(from)
    const b = psalmScheme(to)
    if (a === 'lxx' && b === 'mt') p = toMt(p, from)
    if (a === 'mt' && b === 'lxx') p = toLxx(p, to)
    // Частина перекладів рахує заголовок «Псалом Давида» першим віршем: тоді вся глава зсунута на 1–2.
    const one = from[book]?.[place.chapter - 1]?.length ?? 0
    const two = to[book]?.[p.chapter - 1]?.length ?? 0
    const shift = two - one
    const joined = [9, 10, 113, 114, 115, 116, 146, 147]
    const plain = a === b || !(joined.includes(place.chapter) || joined.includes(p.chapter))
    if (plain && one && two && Math.abs(shift) <= 2) p = { chapter: p.chapter, verse: p.verse + shift }
  } else if (book === JOEL || book === MALACHI) {
    p = remap(from[book]?.length, to[book]?.length, book, p)
  }
  return p.verse >= 1 && to[book]?.[p.chapter - 1]?.[p.verse - 1] ? p : null
}

/** Йоїл має 3 або 4 розділи, Малахія 3 або 4: межі розділів у виданнях різні. */
function remap(a = 0, b = 0, book: number, { chapter: c, verse: v }: Place): Place {
  if (book === JOEL && a === 3 && b === 4) {
    if (c === 2 && v > 27) return { chapter: 3, verse: v - 27 }
    if (c === 3) return { chapter: 4, verse: v }
  }
  if (book === JOEL && a === 4 && b === 3) {
    if (c === 3) return { chapter: 2, verse: v + 27 }
    if (c === 4) return { chapter: 3, verse: v }
  }
  if (book === MALACHI && a === 4 && b === 3 && c === 4) return { chapter: 3, verse: v + 18 }
  if (book === MALACHI && a === 3 && b === 4 && c === 3 && v > 18) return { chapter: 4, verse: v - 18 }
  return { chapter: c, verse: v }
}
