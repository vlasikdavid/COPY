import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Ai, validPlaces, validSong } from '../src/main/ai'
import { Bibles } from '../src/main/bibles'
import { HeardSongs } from '../src/main/heard-songs'
import { costOf, lostWords, songText } from '../src/shared/ai'
import type { Song } from '../src/shared/types'

const place = (book: number, chapter: number, from: number, to = from) => ({ book, chapter, from, to, sure: true })

describe('відповідь ШІ', () => {
  it('пісня стає текстом редактора, неможливе відкидається', () => {
    const song = validSong({ title: ' Скеля ', parts: [{ kind: 'verse', number: 1, lines: ['а', '[б]', ' '] }, { kind: 'chorus', number: null, lines: ['в\nг'] }, { kind: 'x', lines: ['д'] }, null, { kind: 'chorus', number: 0, lines: [] }], unsure: ['а', 5] })
    expect(song).toMatchObject({ title: 'Скеля', author: '', unsure: ['а'] })
    expect(songText(song)).toBe('[Куплет 1]\nа\nб\n\n[Приспів]\nв\nг\n\n[Приспів]')
    expect(songText(validSong({ parts: [{ kind: 'verse', number: 1, lines: ['а'] }] }))).toBe('а')
    expect(songText(validSong('сміття'))).toBe('')
  })
  it('місця: лише справжні номери, не довші за десять віршів', () => {
    expect(validPlaces([place(43, 3, 16), place(67, 1, 1), place(1, 0, 1), { book: '1' }, null, place(1, 1, 5, 2), place(19, 119, 1, 176)])).toEqual([place(42, 3, 16), place(0, 1, 5), place(18, 119, 1, 10)])
    expect(validPlaces('x')).toEqual([])
  })
  it('загублені слова, без назв частин і регістру', () => {
    expect(lostWords('[Приспів]\nСлава Тобі, дивний Боже', 'слава тобі')).toEqual(['дивний', 'боже'])
  })
  it('вартість за мільйон токенів', () => expect([costOf('best', 1e6, 1e6), costOf('cheap', 1e6, 1e6)]).toEqual([24, 0.6]))
  it('без ключа пояснює, що робити, і не радить повторювати', async () => {
    const ai = new Ai(() => null, join(mkdtempSync(join(tmpdir(), 'svitlo-')), 'spent.json'))
    await expect(ai.find('пастух')).rejects.toMatchObject({ retry: false, message: expect.stringMatching(/ключ Claude/) })
    expect(ai.spent()).toBe(0)
  })
})

describe('підказки ШІ на комп’ютері', () => {
  const bibles = new Bibles('resources/bibles', mkdtempSync(join(tmpdir(), 'svitlo-')))
  it('місце за нумерацією KJV показує текст вибраного перекладу', async () => {
    const kjv = await bibles.placed('kjv', { book: 18, chapter: 23, from: 1, to: 2 }, 0.9)
    expect(kjv).toMatchObject({ chapter: 23, from: 1, to: 2, text: expect.stringMatching(/shepherd/) })
    const kp = (await bibles.placed('kp', { book: 18, chapter: 23, from: 1, to: 1 }, 0.9))!
    expect(kp.text).toBe((await bibles.chapter('kp', 18, kp.chapter))[kp.from - 1])
    expect(kp.text).toMatch(/паст/i)
    expect(await bibles.placed('kp', { book: 42, chapter: 99, from: 1, to: 1 }, 0.9)).toBeNull()
  })
  it('у неповному перекладі немає книги: береться інший', async () => {
    const own = new Bibles('resources/bibles', mkdtempSync(join(tmpdir(), 'svitlo-')))
    const { id } = await own.add({ name: 'Лише Буття', short: 'ЛБ', lang: 'uk', books: [[['На початку']]] })
    expect((await own.placed(id, { book: 0, chapter: 1, from: 1, to: 1 }, 0.9))?.translation).toBe(id)
    expect((await own.placed(id, { book: 41, chapter: 15, from: 20, to: 20 }, 0.9))?.translation).not.toBe(id)
  })
  it('схожі пісні знаходяться і з помилками розпізнавання', async () => {
    const song = (id: string, text: string): Song => ({ id, title: id, author: '', text, themeId: null })
    const songs = [song('a', 'Боже великий єдиний\nНам Україну храни'), song('b', 'Тиха ніч свята ніч'), song('c', 'Ти моя скеля')]
    expect((await new HeardSongs().near(songs, 'може великий день нам україну хоронив', 5)).map((x) => x.song.id)).toEqual(['a'])
  })
})
