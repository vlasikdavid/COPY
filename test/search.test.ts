import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Bibles } from '../src/main/bibles'
import { indexSongs, searchSongs } from '../src/shared/search'
import type { Song } from '../src/shared/types'

const song = (title: string, text: string, number?: string): Song => ({ id: title, title, author: '', text, themeId: null, number })
const titles = (songs: Song[], q: string): string[] => searchSongs(songs, q).map((h) => h.song.title)

describe('пісні', () => {
  const songs = [
    song('Отче небесний', '[Куплет 1]\nБудь тут із нами,\nнас просвіти!', '2'),
    song('Любо йти', '[Приспів]\nОтче наш, веди нас', '20'),
    song('О, як радісно', 'У дружбі з Господом йти,\nоперши’сь на Його рам’я', '100'),
    song('Радість', 'Веди, Отче, дім наш', '7')
  ]
  it('номер, назва, початок рядка, слова в будь-якому порядку', () => {
    expect(titles(songs, '100')).toEqual(['О, як радісно'])
    expect(titles(songs, 'отче')[0]).toBe('Отче небесний')
    expect(titles(songs, 'будь тут')).toEqual(['Отче небесний'])
    expect(titles(songs, 'рамя його')).toEqual(['О, як радісно'])
    // Точний початок рядка вище за ті самі слова врозкид
    expect(titles(songs, 'отче наш')).toEqual(['Любо йти', 'Радість'])
    expect(searchSongs(songs, 'дружбі')[0].line).toBe('У дружбі з Господом йти,')
    expect(titles(songs, 'куплет')).toEqual([])
    expect(titles(songs, 'немаєтакого')).toEqual([])
  })
  it('зміна тексту одразу видна в пошуку', () => {
    const edited = songs.map((s) => (s.number === '7' ? { ...s, text: 'Новий рядок' } : s))
    expect(titles(edited, 'новий рядок')).toEqual(['Радість'])
    expect(titles(edited, 'дім наш')).toEqual([])
  })
  it('2500 пісень швидше за 100 мс', () => {
    const words = 'Господь любов радість небо земля серце хвала молитва віра надія спасіння благодать світло дорога'.split(' ')
    const many = Array.from({ length: 2500 }, (_, i) =>
      song(`Пісня ${i}`, Array.from({ length: 24 }, (_, l) => Array.from({ length: 6 }, (_, w) => words[(i * 7 + l * 3 + w * 5) % words.length]).join(' ')).join('\n') + (i === 1777 ? '\nунікальний рядок тут' : ''), String(i))
    )
    indexSongs(many)
    for (const q of ['унікальний рядок', 'любов', 'хвала віра серце', '2499']) {
      const s = performance.now()
      const r = searchSongs(many, q)
      expect(performance.now() - s, q).toBeLessThan(100)
      expect(r.length, q).toBeGreaterThan(0)
    }
    expect(titles(many, 'унікальний рядок')).toEqual(['Пісня 1777'])
  })
})

describe('Біблія', () => {
  it('знаходить фразу в кількох перекладах, вибраний перший', async () => {
    const b = new Bibles('resources/bibles', mkdtempSync(join(tmpdir(), 's-')))
    await b.warm()
    const en = await b.searchAll('kp', 'for god so loved')
    expect(en[0]).toMatchObject({ translation: 'kjv', short: 'KJV', book: 42, chapter: 3, verse: 16 })
    const uk = await b.searchAll('kjv', 'полюбив бог світ')
    expect(uk[0]).toMatchObject({ translation: 'kp', book: 42, chapter: 3, verse: 16 })
    const s = performance.now()
    await b.searchAll('kp', 'світло темряві')
    expect(performance.now() - s).toBeLessThan(100)
  })
})
