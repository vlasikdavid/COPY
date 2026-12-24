import { describe, expect, it } from 'vitest'
import { mapPlace, psalmScheme } from '../src/shared/versification'

/** Лише кількість віршів важлива для зіставлення. */
const make = (psalms: Record<number, number>, joel: number[] = [20, 32, 21]): string[][][] => {
  const books: string[][][] = Array.from({ length: 66 }, () => [])
  const verses = (n: number): string[] => Array.from({ length: n }, (_, i) => `в${i + 1}`)
  books[18] = Array.from({ length: 150 }, (_, i) => verses(psalms[i + 1] ?? 10))
  books[28] = joel.map(verses)
  return books
}

describe('узгодження перекладів', () => {
  const lxx = make({ 9: 39, 22: 6, 50: 21, 113: 26, 146: 11, 147: 9 })
  const uk = make({ 9: 21, 10: 18, 23: 6, 51: 21, 114: 8, 115: 18, 147: 20 })
  const en = make({ 9: 20, 10: 18, 23: 6, 51: 19 }, [20, 32, 21])
  it('впізнає нумерацію', () => expect([psalmScheme(lxx), psalmScheme(uk), psalmScheme(en)]).toEqual(['lxx', 'mt', 'mt']))
  it('псалми', () => {
    expect(mapPlace(lxx, uk, 18, { chapter: 22, verse: 1 })).toEqual({ chapter: 23, verse: 1 })
    expect(mapPlace(uk, lxx, 18, { chapter: 23, verse: 1 })).toEqual({ chapter: 22, verse: 1 })
    expect(mapPlace(lxx, uk, 18, { chapter: 9, verse: 22 })).toEqual({ chapter: 10, verse: 1 })
    expect(mapPlace(uk, lxx, 18, { chapter: 115, verse: 1 })).toEqual({ chapter: 113, verse: 9 })
    expect(mapPlace(uk, lxx, 18, { chapter: 147, verse: 12 })).toEqual({ chapter: 147, verse: 1 })
    expect(mapPlace(lxx, uk, 18, { chapter: 150, verse: 1 })).toEqual({ chapter: 150, verse: 1 })
  })
  it('заголовок псалма, полічений як вірш', () => {
    expect(mapPlace(uk, en, 18, { chapter: 51, verse: 3 })).toEqual({ chapter: 51, verse: 1 })
    expect(mapPlace(uk, en, 18, { chapter: 51, verse: 1 })).toBeNull()
  })
  it('Йоїл на 3 і 4 розділи', () => {
    const four = make({}, [20, 27, 5, 21])
    expect(mapPlace(en, four, 28, { chapter: 2, verse: 28 })).toEqual({ chapter: 3, verse: 1 })
    expect(mapPlace(four, en, 28, { chapter: 4, verse: 2 })).toEqual({ chapter: 3, verse: 2 })
  })
})
