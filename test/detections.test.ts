import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Bibles } from '../src/main/bibles'
import { similar, SongQuotes } from '../src/main/quotes'
import { DetectionBoard } from '../src/shared/detections'
import type { QuoteMatch, Song } from '../src/shared/types'

describe('цитати без посилання', () => {
  let b: Bibles
  beforeAll(async () => {
    b = new Bibles('resources/bibles', mkdtempSync(join(tmpdir(), 'svitlo-q-')))
    await b.warmQuotes()
  })
  const find = async (text: string, fresh?: number): Promise<string[]> => (await b.findQuotes('kp', text, fresh)).map((m) => `${m.short} ${m.book + 1}:${m.chapter}:${m.from}${m.to > m.from ? `-${m.to}` : ''}`)

  it('KJV та український переклад', async () => {
    expect(await find('For God so loved the world')).toEqual(['KJV 43:3:16'])
    expect((await find('Так бо полюбив Бог світ, що Сина свого єдинородного дав'))[0]).toBe('Куліш 43:3:16')
  })
  it('вірш починається посеред фрази', async () => {
    expect(await find('and today my friends we will read together for God so loved the world that he gave his only begotten Son')).toEqual(['KJV 43:3:16'])
    // Вірш прозвучав у середині довгої фрази, а після нього вже інші слова
    expect(await find('dear church remember for God so loved the world that he gave his only begotten Son and now let us stand and sing one more song together', 26)).toEqual(['KJV 43:3:16'])
  })
  it('кілька віршів поспіль стають одним уривком', async () => {
    const text = 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life. For God sent not his Son into the world to condemn the world; but that the world through him might be saved. He that believeth on him is not condemned'
    expect((await find(text))[0]).toBe('KJV 43:3:16-18')
  })
  it('одна відмінна літера не заважає', async () => {
    expect(similar('полюб', 'полуб')).toBeGreaterThan(0)
    expect(similar('бог', 'бік')).toBe(0)
    expect(await find('for God so loved the worlt that he gawe his only begotten son')).toEqual(['KJV 43:3:16'])
  })
  it('у названому розділі досить слабшого збігу, інакше шукає скрізь', async () => {
    const weak = 'the wind goes where it wants and you hear a sound but cannot tell from where'
    expect(await find(weak)).toEqual([])
    const near = await b.findQuotes('kjv', weak, undefined, { book: 42, chapter: 3 })
    expect([near[0].book, near[0].chapter, near[0].from]).toEqual([42, 3, 8])
    const far = await b.findQuotes('kjv', 'For God so loved the world', undefined, { book: 0, chapter: 1 })
    expect([far[0].book, far[0].chapter, far[0].from]).toEqual([42, 3, 16])
    // Слабкий збіг у названій книзі не ховає точного в іншій
    const exact = await b.findQuotes('kjv', 'for he that eateth and drinketh unworthily eateth and drinketh damnation to himself', undefined, { book: 42, chapter: 3 })
    expect([exact[0].book, exact[0].chapter, exact[0].from]).toEqual([45, 11, 29])
  })
  it('визначає, з якого перекладу читають назване місце', async () => {
    expect(await b.closest('kp', 42, 3, 16, 16, 'for God so loved the world that he gave')).toBe('kjv')
    expect(await b.closest('kjv', 42, 3, 16, 16, 'for God so loved the world that he gave')).toBeNull()
    expect(await b.closest('kp', 42, 3, 16, 16, 'дорогі друзі подумаймо про це сьогодні')).toBeNull()
  })
  it('пісня за словами куплета', async () => {
    const song = (id: string, title: string, text: string): Song => ({ id, title, author: '', text, themeId: null })
    const songs = [song('a', 'Боже великий', '[Куплет 1]\nБоже великий, єдиний,\nНам Україну храни,\nВолі і світу промінням\nТи її осіни.\n\n[Куплет 2]\nСвітлом науки і знання\nНас, дітей, просвіти'), song('b', 'Інша', 'Хвала Тобі за небо і землю, за море і гори')]
    for (let i = 0; i < 60; i++) songs.push(song(`f${i}`, `Пісня ${i}`, `Рядок номер ${i} про радість та надію\nслово${i} друге${i} третє${i}`))
    const q = new SongQuotes(() => songs)
    expect(await q.find('світлом науки і знання нас дітей просвіти', 99)).toMatchObject([{ songId: 'a', section: 1 }])
    expect(await q.find('добрий день дорогі друзі як ваші справи сьогодні', 99)).toEqual([])
  })
  it('шум і короткі фрази нічого не дають', async () => {
    for (const t of ['і', 'бог', 'так', 'і бог так', 'and he said', 'і сказав він їм', 'and he said unto them', 'good morning everyone and welcome to our service today please sit down', 'ми дуже раді бачити вас сьогодні в нашій церкві разом із родинами']) {
      expect(await find(t), t).toEqual([])
    }
  })
})

describe('панель пропозицій', () => {
  const ref = (from: number | null, to = from, confidence = 0.97) => ({ book: 42, chapter: 3, from, to, confidence })
  const info = { text: 'т', short: '' }
  const quote = (from: number, to = from, translation = 'kjv'): QuoteMatch => ({ translation, short: translation, book: 42, chapter: 3, from, to, text: 'т', found: [translation], score: 0.9 })
  const show = (b: DetectionBoard): string[] => b.items.map((x) => `${x.kind[0]}${x.from ?? ''}${x.to !== x.from ? `-${x.to}` : ''}`)

  it('60 секунд без повторів, навіть після відхилення', () => {
    const b = new DetectionBoard()
    expect(b.addReference(ref(16), info, 0).status).toBe('new')
    expect(b.addReference(ref(16), info, 59_000).status).toBe('repeat')
    b.dismiss(b.items[0].id)
    expect(b.addQuotes([quote(16)], 59_000)).toBe(false)
    expect(b.addReference(ref(16), info, 60_000).status).toBe('new')
  })
  it('уточнення замінює розділ, а назване місце замінює здогад', () => {
    const b = new DetectionBoard()
    b.addReference(ref(null), info, 0)
    b.addReference(ref(16), info, 1000)
    expect(show(b)).toEqual(['r16'])
    const c = new DetectionBoard()
    c.addQuotes([quote(16)], 0)
    c.addReference(ref(16), info, 1000)
    expect(show(c)).toEqual(['r16'])
  })
  it('читання далі продовжує картку', () => {
    const b = new DetectionBoard()
    b.addQuotes([quote(16)], 0)
    b.addQuotes([quote(17)], 5000)
    b.addQuotes([quote(17, 18)], 9000)
    expect(show(b)).toEqual(['q16-18'])
  })
  it('проміжна пропозиція підтверджується або зникає', () => {
    const b = new DetectionBoard()
    b.addReference(ref(20), info, 0, true)
    b.addReference(ref(28), info, 500)
    b.dropProvisional()
    expect(show(b)).toEqual(['r28'])
    b.addReference(ref(5), info, 1000, true)
    expect(b.addReference(ref(5), info, 1500)).toMatchObject({ status: 'confirmed', item: { provisional: false } })
    b.dropProvisional()
    expect(show(b)).toEqual(['r5', 'r28'])
  })
})
