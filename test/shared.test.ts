import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Bibles } from '../src/main/bibles'
import { serve } from '../src/main/media'
import { Store } from '../src/main/store'
import { BOOKS, findBook, formatRef, slideRef, parseBibleFile, parseRef } from '../src/shared/bible'
import { normalize, parseSong, reflow } from '../src/shared/text'
import { defaultTimer, formatTimer, nextOccurrence, pauseTimer, startTimer, timerValue } from '../src/shared/timer'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'svitlo-'))
const name = (q: string): string => BOOKS[findBook(q)]?.name

describe('пісні', () => {
  it('ділить на слайди та переносить мітку на продовження', () => {
    expect(parseSong('[Куплет 1]\r\nа\r\nб\r\n\r\nв\n\n\n[Приспів]\nг\n')).toEqual([
      { label: 'Куплет 1', text: 'а\nб' },
      { label: 'Куплет 1', text: 'в' },
      { label: 'Приспів', text: 'г' }
    ])
    expect(parseSong(' \n\n ')).toEqual([])
  })
})

describe('відновлення рядків', () => {
  it('з’єднує обрізані рядки й не чіпає справжні', () => {
    expect(reflow('Отче небесний, Боже\nМогутній, Ти\nУтішитель, Дух\nПравди Ти, Всюди\nприсутній і\nВсевидючий, Будь тут\nіз нами, нас просвіти!'))
      .toBe('Отче небесний, Боже Могутній,\nТи Утішитель, Дух Правди Ти,\nВсюди присутній і Всевидючий,\nБудь тут із нами, нас просвіти!')
    expect(reflow('Боже великий, єдиний,\nНам Україну храни')).toBe('Боже великий, єдиний,\nНам Україну храни')
  })
})

describe('посилання на Біблію', () => {
  it('містить 66 книг і знаходить кожну за назвою та скороченням', () => {
    expect(BOOKS).toHaveLength(66)
    BOOKS.forEach((b, i) => {
      expect(findBook(b.name), b.name).toBe(i)
      expect(findBook(b.short), b.short).toBe(i)
    })
  })
  it('розуміє поширені скорочення', () => {
    expect(name('Ів')).toBe('Івана')
    expect(name('1ів')).toBe('1 Івана')
    expect(name('john')).toBe('Івана')
    expect(name('1 John')).toBe('1 Івана')
    expect(name('Мат')).toBe('Матвія')
    expect(name('филип’ян')).toBe("Филип'ян")
    expect(name('Плач')).toBe('Плач Єремії')
    expect(name('Іс')).toBe('Ісая')
    expect(name('Ісуса Навина')).toBe('Ісус Навин')
    expect(name('хтозна')).toBeUndefined()
  })
  it('розбирає розділ, вірш і діапазон', () => {
    expect(parseRef('Ів 3:16-18')).toEqual({ book: 42, chapter: 3, from: 16, to: 18 })
    expect(parseRef('1 Кор. 13')).toEqual({ book: 45, chapter: 13, from: null, to: null })
    expect(parseRef('Пс 23 1')).toEqual({ book: 18, chapter: 23, from: 1, to: 1 })
    for (const q of ['Мт 5:12-13', 'Мт 5:12,13', 'Мт 5 12 13', 'Матвія 5 розділ 12-13 вірші', 'Матвія 5 розділ, вірші 12 і 13', 'Мт 5:12-13,']) expect(parseRef(q), q).toEqual({ book: 39, chapter: 5, from: 12, to: 13 })
    expect(parseRef('Мт 5:12,15')).toMatchObject({ from: 12, to: 12 })
    expect(parseRef('Матвія 5 розділ')).toMatchObject({ chapter: 5, from: null })
    expect(parseRef('благодать')).toBeNull()
    expect(formatRef(42, 3, 16, 18)).toBe('Івана 3:16–18')
    expect((['full', 'short', 'verse'] as const).map((f) => slideRef(f, 42, 3, 16, 18, 'uk'))).toEqual(['Івана 3:16–18', 'Ів 3:16–18', '16–18'])
    expect([slideRef('short', 42, 3, 16, 16, 'en'), slideRef('verse', 42, 3, 16, 16), slideRef('short', 42, 3, 16, 16, 'ru')]).toEqual(['John 3:16', '16', 'Иоанна 3:16'])
  })
})

describe('тексти Біблії', () => {
  const bibles = new Bibles('resources/bibles', tmp())
  it('повні та читаються', async () => {
    expect((await bibles.list()).map((t) => t.id)).toEqual(['kp', 'kjv'])
    expect((await bibles.chapter('kjv', 42, 3))[15]).toMatch(/^For God so loved the world/)
    expect((await bibles.chapter('kp', 42, 3))[15]).toMatch(/Бог/)
    expect(await bibles.chapter('kp', 42, 99)).toEqual([])
  })
  it('шукає за словами попри старий правопис', async () => {
    expect((await bibles.search('kjv', 'god so loved the world'))[0]).toMatchObject({ book: 42, chapter: 3, verse: 16 })
    expect((await bibles.search('kp', 'світло темряві')).length).toBeGreaterThan(0)
  })
  it('узгоджує два переклади', async () => {
    const p = await bibles.parallel('kjv', 'kp', 42, 3)
    expect(p[15]).toMatchObject({ chapter: 3, verse: 16 })
    expect(p[15].text).toMatch(/Бог/)
  })
  it('імпортує інший переклад і відхиляє неповний', async () => {
    const dir = tmp()
    const file = join(dir, 'мій.json')
    writeFileSync(file, JSON.stringify({ books: BOOKS.map(() => ({ chapters: [{ chapter: 1, verses: [{ verse: 2, text: 'б' }] }] })) }))
    const b = new Bibles('resources/bibles', join(dir, 'own'))
    const t = await b.add(parseBibleFile(JSON.parse(readFileSync(file, 'utf8')), 'мій'))
    expect(t.name).toBe('мій')
    expect(await b.chapter(t.id, 0, 1)).toEqual(['', 'б'])
    expect(() => parseBibleFile({ books: [] }, 'x')).toThrow()
  })
  it('нормалізує апострофи й літери', () => expect(normalize('Об’явлення, Їжа!')).toBe('обявлення іжа'))
})

describe('таймер', () => {
  it('рахує, стає на паузу та йде в мінус', () => {
    let t = startTimer({ ...defaultTimer, durationMs: 10_000 }, 1000)
    expect(timerValue(t, 5000)).toBe(6000)
    t = pauseTimer(t, 5000)
    expect(timerValue(t, 99_000)).toBe(6000)
    t = startTimer(t, 100_000)
    expect(timerValue(t, 108_000)).toBe(-2000)
    expect(timerValue({ ...t, overrun: false }, 108_000)).toBe(0)
  })
  it('форматує', () => {
    expect(formatTimer(300_000, 'countdown')).toBe('5:00')
    expect(formatTimer(3_661_000, 'elapsed')).toBe('1:01:01')
    expect(formatTimer(-2000, 'countdown')).toBe('−0:02')
  })
  it('«до часу» переходить на завтра', () => {
    const now = new Date(2026, 0, 1, 12, 0).getTime()
    expect(nextOccurrence('10:00', now)).toBe(new Date(2026, 0, 2, 10, 0).getTime())
  })
})

describe('збереження', () => {
  it('переживає пошкоджений файл завдяки копії', async () => {
    const dir = tmp()
    const p = join(dir, 'library.json')
    const s = new Store(dir)
    await s.save({ plan: [{ id: '1', kind: 'text', title: 'а', text: 'б' }] })
    await s.save({ history: [] })
    writeFileSync(p, '{зламано')
    expect(new Store(dir).data.plan).toHaveLength(1)
  })
  it('пісні лежать окремо і переходять зі старої версії', async () => {
    const dir = tmp()
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ songs: [{ id: 'x', title: 'Стара', author: '', text: 'а', themeId: null }], plan: [] }))
    const s = new Store(dir)
    expect(s.data.songs.map((x) => x.title)).toEqual(['Стара'])
    expect(s.data.settings.maxLines).toBe(8)
    await s.save({ songs: s.data.songs })
    await s.save({ plan: [] })
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).songs).toBeUndefined()
    expect(new Store(dir).data.songs).toHaveLength(1)
  })
})

describe('медіа', () => {
  it('віддає частину файлу і не виходить за межі папки', async () => {
    const dir = tmp()
    writeFileSync(join(dir, 'a.mp4'), '0123456789')
    const get = (u: string, range?: string): Promise<Response> =>
      serve(dir, new Request(`http://m/${u}`, range ? { headers: { range } } : {}))
    const r = await get('a.mp4', 'bytes=2-4')
    expect([r.status, await r.text(), r.headers.get('content-range')]).toEqual([206, '234', 'bytes 2-4/10'])
    expect(await (await get('a.mp4')).text()).toBe('0123456789')
    expect((await get('a.mp4', 'bytes=50-')).status).toBe(416)
    expect((await get('..%2F..%2Fetc%2Fpasswd')).status).toBe(404)
  })
})
