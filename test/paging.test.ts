import { expect, it } from 'vitest'
import { splitInto, splitLines, versePages } from '../src/shared/paging'

it('ділить довгий текст за розділовими знаками й нічого не губить', () => {
  const t = 'Перше речення тут. Друге речення трохи довше, з комою. Третє речення завершує.'
  const p = splitInto(t, 2)
  expect(p).toHaveLength(2)
  expect(p.join(' ')).toBe(t)
  expect(p[0]).toMatch(/[.,]$/)
  expect(splitInto('одне', 3)).toEqual(['одне'])
})
it('ділить куплет рівно', () => {
  expect(splitLines('1\n2\n3\n4\n5\n6\n7\n8\n9', 8)).toEqual(['1\n2\n3\n4\n5', '6\n7\n8\n9'])
  expect(splitLines('1\n2', 8)).toEqual(['1\n2'])
  expect(splitLines('1\n2\n3', 0)).toHaveLength(1)
})
it('складає вірші разом, доки вміщаються', () => {
  const v = [1, 2, 3].map((verse) => ({ verse, text: 'а'.repeat(40), second: '' }))
  expect(versePages(v, 100, true).map((p) => [p.from, p.to])).toEqual([[1, 2], [3, 3]])
  expect(versePages(v, 100, false)).toHaveLength(3)
  const long = versePages([{ verse: 5, text: 'слово '.repeat(50).trim(), second: 'word '.repeat(50).trim() }], 300, false)
  expect(long).toHaveLength(2)
  expect(long.every((p) => p.text && p.second && p.from === 5)).toBe(true)
})
