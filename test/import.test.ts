import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { importPaths } from '../src/main/import'
import { readTxt, readVbm } from '../src/main/import/songs'
import { inCatalog, isWantedBook, spokenTranslation } from '../src/shared/catalog'
import { detectLanguage } from '../src/shared/language'
import { makeVbm } from './vbm'

const tmp = (): string => mkdtempSync(join(tmpdir(), 'svitlo-import-test-'))

const INI = `BibleName = Тестовий переклад
BibleShortName = ТП
Bible = Y
ChapterSign = <h4>
VerseSign = <p>
BookQty = 5
PathName = 1sam.htm
FullName = Перша книга Царств
ShortName = 1Цар. 1Царств
ChapterQty = 31
PathName = 1king.htm
FullName = Третя книга Царств
ShortName = 3Цар.
ChapterQty = 22
PathName = john.htm
FullName = Євангелія від св. Івана
ShortName = Ів. Йоан
ChapterQty = 21
PathName = cor.htm
FullName = Перше послання св. апостола Павла до коринтян
ShortName = 1Корин.
ChapterQty = 16
PathName = tob.htm
FullName = Книга Товита
ShortName = Тов.
ChapterQty = 14
`
const JOHN = `<html><title>x</title><body><h4>Євангелія</h4>
<h4>1</h4><p>1 На початку було Слово<p>2 <i>друге</i>&nbsp;слово<br>далі
<h4>2</h4><p>Підзаголовок<p><sup>1</sup> Третього дня</body></html>`

describe('пісенник VisioBible', () => {
  const songs = [
    { title: 'Перша', author: 'Автор', number: '7', parts: [['Куплет 1', 'рядок\r\nдругий\r\n'], ['Приспів', 'Алилуя\r\n']] as [string, string][] },
    { title: 'Без тексту', author: '', number: '8', parts: [] }
  ]
  it('читає номер, автора й частини', () => {
    expect(readVbm(makeVbm('Псалмоспіви', songs))).toEqual([
      { title: 'Перша', author: 'Автор', number: '7', book: 'Псалмоспіви', text: '[Куплет 1]\nрядок другий\n\n[Приспів]\nАлилуя' }
    ])
  })
  it('відхиляє сторонні та обрізані файли', () => {
    expect(() => readVbm(Buffer.from('що завгодно, але не модуль VisioBible'))).toThrow('не модуль')
    expect(() => readVbm(makeVbm('П', songs).subarray(0, 120))).toThrow()
  })
})

describe('текстові пісні', () => {
  it('збірник ділить за номерами, одну пісню з куплетами лишає цілою', () => {
    const book = Array.from({ length: 15 }, (_, i) => `${i + 1}. Пісня ${i + 1}\nрядок\n\nдругий куплет`).join('\n\n')
    const songs = readTxt(book, 'Збірник')
    expect(songs).toHaveLength(15)
    expect(songs[9]).toMatchObject({ number: '10', title: 'Пісня 10', text: 'рядок\n\nдругий куплет' })
    expect(readTxt('1. Куплет\nа\n\n2. Куплет\nб\n\n3. Куплет\nв', 'Одна')).toHaveLength(1)
  })
})

describe('тека VisioBible', () => {
  it('знаходить усі модулі й пропускає зіпсований', async () => {
    const dir = tmp()
    const mod = join(dir, 'Modules', 'TP')
    mkdirSync(mod, { recursive: true })
    writeFileSync(join(mod, 'BIBLEQT.INI'), INI)
    writeFileSync(join(mod, 'John.htm'), JOHN)
    writeFileSync(join(mod, '1sam.htm'), '<h4>1</h4><p>1 Самуїл')
    writeFileSync(join(mod, '1king.htm'), '<h4>1</h4><p>1 Царі')
    writeFileSync(join(mod, 'cor.htm'), '<h4>1</h4><p>1 Коринт')
    writeFileSync(join(mod, 'tob.htm'), '<h4>1</h4><p>1 Товит')
    writeFileSync(join(dir, 'Modules', 'пісні.vbm'), makeVbm('П', [{ title: 'А', author: '', number: '1', parts: [['', 'а']] }]))
    writeFileSync(join(dir, 'Modules', 'зламаний.vbm'), 'VisioBibleModule')
    writeFileSync(join(dir, 'Modules', 'самотній.vbi'), 'x')
    writeFileSync(join(dir, 'Modules', 'пісні.vbi'), 'x')
    writeFileSync(join(dir, 'readme.txt'), 'не пісня')
    const r = await importPaths([dir])
    expect(r.books.map((b) => [b.file, b.songs.length])).toEqual([['пісні.vbm', 1]])
    expect(r.failed).toEqual([expect.stringContaining('зламаний.vbm'), expect.stringContaining('самотній.vbi')])
    expect(r.bibles).toHaveLength(1)
    const b = r.bibles[0]
    expect(b.name).toBe('Тестовий переклад')
    expect(b.books[42]).toEqual([['На початку було Слово', 'друге слово далі'], ['Третього дня']])
    expect(b.books[8][0]).toEqual(['Самуїл'])
    expect(b.books[10][0]).toEqual(['Царі'])
    expect(b.books[45][0]).toEqual(['Коринт'])
    expect(JSON.stringify(b.books)).not.toContain('Товит')
  })
  it('читає модуль у windows-1251 з архіву', async () => {
    const dir = tmp()
    // «Бог» у windows-1251
    const html = Buffer.concat([Buffer.from('<h4>3</h4><p>16 '), Buffer.from([0xc1, 0xee, 0xe3])])
    const ini = 'BibleName = Old\nChapterSign = <h4>\nVerseSign = <p>\nPathName = j.htm\nFullName = John\nChapterQty = 21\n'
    writeFileSync(join(dir, 'm.zip'), zipSync({ 'a/bibleqt.ini': strToU8(ini), 'a/j.htm': html }))
    const r = await importPaths([join(dir, 'm.zip')])
    expect(r.failed).toEqual([])
    expect(r.bibles[0].books[42][0][15]).toBe('Бог')
  })
  it('читає MyBible', async () => {
    const file = join(tmp(), 'UTT.SQLite3')
    const db = new DatabaseSync(file)
    db.exec(`CREATE TABLE info (name TEXT, value TEXT); CREATE TABLE verses (book_number NUMERIC, chapter NUMERIC, verse NUMERIC, text TEXT);
      INSERT INTO info VALUES ('description','Мій переклад'),('language','uk');
      INSERT INTO verses VALUES (10,1,1,'На початку<S>7225</S> <J>Бог</J><f>[1]</f>'),(730,22,21,'Амінь'),(170,1,1,'Товит')`)
    db.close()
    const r = await importPaths([file])
    expect(r.failed).toEqual([])
    expect(r.bibles[0].name).toBe('Мій переклад')
    expect(r.bibles[0].books[0][0][0]).toBe('На початку Бог')
    expect(r.bibles[0].books[65][21][20]).toBe('Амінь')
  })
})

describe('мова', () => {
  it.each([
    ['uk', 'Отче наш, що єси на небесах! Нехай святиться ім’я Твоє, нехай прийде Царство Твоє'],
    ['ru', 'Отче наш, сущий на небесах! да святится имя Твое; да приидет Царствие Твое, чтобы мы были'],
    ['be', 'Ойча наш, Каторы ёсць у небе, свяціся імя Тваё, прыйдзі Валадарства Тваё, будзь воля Твая, як у небе, і хлеб наш штодзённы дай нам, каб мы жылі ў любові'],
    ['pl', 'Ojcze nasz, któryś jest w niebie, święć się imię Twoje, przyjdź królestwo Twoje, bądź wola Twoja'],
    ['en', 'Our Father who art in heaven, hallowed be thy name and the kingdom of my Lord'],
    ['de', 'Vater unser im Himmel, geheiligt werde dein Name, dein Reich komme, führe uns nicht, erlöse uns von dem Bösen, für Größe']
  ])('%s', (lang, text) => expect(detectLanguage(text)).toBe(lang))
})

describe('відомі переклади', () => {
  it.each([
    ['UA_Ogienko', 'Огієнко', 'licensed'], ['UA_Turkonyak', 'Турконяк', 'licensed'], ['UA_Kulish', 'Куліш', 'ready'], ['UA_Homenko', 'Хоменко', 'licensed'],
    ['UA_Gyzha', 'Гижа', 'licensed'], ["cuv'23", 'Сучасний переклад (CUV)', 'licensed'], ['RU_RST', 'РСТ', 'ready'], ['ubt2020', 'Турконяк 2020 (УБТ)', 'licensed']
  ])('%s', (folder, name, license) => expect(inCatalog(folder, '')).toMatchObject({ uk: name, license }))
  it('невідомий не вгадується', () => expect(inCatalog('XX_New', 'Новий текст')).toBeUndefined())
})

describe('переклад, названий голосом', () => {
  it.each([
    ['у Огієнка читаємо так', 'ohienko'], ['а в Турконяка цей вірш звучить інакше', 'turkoniak'], ['за Хоменком', 'khomenko'], ['в перекладі Куліша', 'kulish'],
    ['у сучасному перекладі', 'cuv'], ['в синодальному перекладі написано', 'synodal']
  ])('%s', (text, key) => expect(spokenTranslation(text)).toBe(key))
  it('прізвище чи слово «сучасний» без прийменника перекладу не змінює', () => {
    for (const x of ['Огієнко був митрополитом', 'сучасний світ', 'у сучасному світі', 'брат Куліш співає']) expect(spokenTranslation(x), x).toBeNull()
  })
})

it('українські збірники вибрано наперед, інші ні', () => {
  for (const f of ['psalm2000.vbm', 'pv3300.vbm', 'p_s_ua.vbm', 'primirenie.vbm', 'sion.vbm', 'pvSovetCerkvei.vbm']) {
    expect(isWantedBook(f, 'Збірник', 'uk'), f).toBe(true)
    expect(isWantedBook(f, 'Сборник', 'ru'), f).toBe(false)
  }
  expect(isWantedBook('glory.vbm', 'Збірник', 'uk')).toBe(false)
})
