import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { Bibles } from '../src/main/bibles'
import { DetectionBoard } from '../src/shared/detections'
import type { QuoteMatch } from '../src/shared/types'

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
  it('шум і короткі фрази нічого не дають', async () => {
    for (const t of ['і', 'бог', 'так', 'і бог так', 'and he said', 'і сказав він їм', 'and he said unto them', 'good morning everyone and welcome to our service today please sit down', 'ми дуже раді бачити вас сьогодні в нашій церкві разом із родинами']) {
      expect(await find(t), t).toEqual([])
    }
  })
  it('у названому розділі, потім у книзі, потім всюди', async () => {
    const at = async (text: string, place?: { book: number; chapter: number | null }) => (await b.findQuotes('kp', text, undefined, place)).map((m) => `${m.book + 1}:${m.chapter}:${m.from}`)
    // Молитва «Отче наш» є в Матвія 6 і Луки 11
    const text = 'Give us this day our daily bread. And forgive us our debts, as we forgive our debtors'
    expect((await at(text, { book: 39, chapter: 6 }))[0]).toBe('40:6:11')
    expect((await at(text, { book: 39, chapter: null }))[0]).toBe('40:6:11')
    expect((await at('For God so loved the world that he gave', { book: 39, chapter: 6 }))[0]).toBe('43:3:16')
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
  it('книга без розділу поступається точнішому місцю, інший переклад це окрема пропозиція', () => {
    const b = new DetectionBoard()
    b.addReference({ book: 42, chapter: 1, from: null, to: null, confidence: 0.5, bookOnly: true }, info, 0)
    b.addReference(ref(16), info, 1000)
    expect(show(b)).toEqual(['r16'])
    expect(b.addReference(ref(16), { ...info, short: 'Огієнко', translation: 'og' }, 2000)).toMatchObject({ status: 'new', item: { translation: 'og', found: ['Огієнко'] } })
  })
  it('зникає через заданий час і може з’явитися знову', () => {
    const b = new DetectionBoard()
    b.addReference(ref(16), info, 0)
    b.addQuotes([quote(20)], 20_000)
    expect(b.expire(29_999, 30_000)).toBe(false)
    expect(b.expire(30_000, 30_000)).toBe(true)
    expect(show(b)).toEqual(['q20'])
    expect(b.addReference(ref(16), info, 31_000).status).toBe('new')
  })
})
