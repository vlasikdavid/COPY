import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Bibles } from '../src/main/bibles'
import { migrate } from '../src/main/migrate'
import { Store } from '../src/main/store'
import { mergeSongs, nextNumber } from '../src/shared/songs'
import type { Song } from '../src/shared/types'

const root = (): string => mkdtempSync(join(tmpdir(), 'svitlo-m-'))
const song = (title: string, number?: string, text = 'рядок'): any => ({ id: title + number, title, author: '', text, themeId: null, number })
const write = (p: string, d: unknown): void => writeFileSync(p, JSON.stringify(d))

const oldFolder = (parent: string, name = 'PresentFlow'): string => {
  const dir = join(parent, name)
  mkdirSync(join(dir, 'bibles'), { recursive: true })
  mkdirSync(join(dir, 'media'))
  writeFileSync(join(dir, 'media', 'a.png'), 'x')
  write(join(dir, 'bibles', 'own-1.json'), { id: 'own-1', name: 'Старий', short: 'С', lang: 'uk', books: Array.from({ length: 66 }, () => [['текст']]) })
  write(join(dir, 'songs.json'), { songs: [song('Перша', '1'), song('Друга', '2')] })
  write(join(dir, 'library.json'), { plan: [{ id: 'p', kind: 'text', title: 'т', text: 'т' }], settings: { safeMode: true } })
  return dir
}

describe('міграція зі старої теки', () => {
  it('порожня нова тека отримує все, стара лишається', async () => {
    const parent = root()
    const old = oldFolder(parent)
    const dir = join(parent, 'svitlo')
    expect(migrate(dir)).toMatchObject({ bibles: 1, songs: 2, library: true, errors: [] })
    const s = new Store(dir)
    expect(s.data.songs.map((x) => x.title)).toEqual(['Перша', 'Друга'])
    expect(s.data.plan).toHaveLength(1)
    expect(s.data.settings.safeMode).toBe(true)
    expect(existsSync(join(dir, 'media', 'a.png'))).toBe(true)
    expect((await new Bibles('resources/bibles', join(dir, 'bibles')).list()).map((t) => t.name)).toContain('Старий')
    expect(JSON.parse(readFileSync(join(old, 'songs.json'), 'utf8')).songs).toHaveLength(2)
    expect(readFileSync(join(dir, 'migration.log'), 'utf8')).toContain('PresentFlow')
    expect(migrate(dir), 'лише один раз').toBeNull()
  })
  it('не перезаписує нові дані, а додає бракуючі пісні', () => {
    const parent = root()
    oldFolder(parent)
    const dir = join(parent, 'svitlo')
    mkdirSync(dir)
    write(join(dir, 'songs.json'), { songs: [song('Перша', '1', 'мій варіант')] })
    write(join(dir, 'library.json'), { plan: [] })
    expect(migrate(dir)).toMatchObject({ songs: 1, library: false })
    const s = new Store(dir)
    expect(s.data.songs.map((x) => x.text)).toEqual(['мій варіант', 'рядок'])
    expect(s.data.plan).toEqual([])
  })
  it('ігнорує чужу програму з іншою будовою файлів', () => {
    const parent = root()
    mkdirSync(join(parent, 'PresentFlow'))
    write(join(parent, 'PresentFlow', 'library.json'), { version: 3, rows: [] })
    expect(migrate(join(parent, 'svitlo'))).toBeNull()
    expect(existsSync(join(parent, 'svitlo', 'library.json'))).toBe(false)
  })
})

describe('оновлення з 0.1', () => {
  it('пісні не губляться, коли змінюється лише план чи історія', async () => {
    const dir = root()
    write(join(dir, 'library.json'), { songs: [song('Моя')], plan: [] })
    const s = new Store(dir)
    await s.save({ history: [] })
    await s.save({ history: [] })
    expect(new Store(dir).data.songs.map((x) => x.title)).toEqual(['Моя'])
  })
  it('повертає пісні з копії, якщо їх уже стерла версія 0.2', async () => {
    const dir = root()
    write(join(dir, 'library.json'), { plan: [] })
    write(join(dir, 'library.json.bak'), { songs: [song('Моя')], plan: [] })
    const s = new Store(dir)
    expect(s.recovered).toBe(1)
    await s.settle()
    await s.save({ plan: [] })
    await s.save({ plan: [] })
    expect(new Store(dir).data.songs.map((x) => x.title)).toEqual(['Моя'])
  })
  it('невдалий запис повертає помилку', async () => {
    const dir = root()
    const s = new Store(dir)
    mkdirSync(join(dir, 'songs.json.tmp'))
    await expect(s.save({ songs: [] })).rejects.toThrow()
  })
})

it('злиття пісень без дублів за номером і назвою', () => {
  let n = 0
  const have = [song('О, як радісно', '100'), song('Моя без номера', undefined, 'Перший рядок')]
  const r = mergeSongs(have, [
    song('О як радісно!', '100'), song('О, як радісно', '101'), song('Інша', '100'), song('Моя без номера', '55', '[Куплет 1]\nПерший рядок'),
    song('Моя без номера', '56', 'Зовсім інша пісня'), song('Інша', '100')
  ], () => String(n++))
  expect(r.added.map((s) => [s.title, s.number])).toEqual([['О, як радісно', '101'], ['Інша', '100'], ['Моя без номера', '56']])
  expect(r.duplicates).toBe(3)
})

it('наступний номер у пісеннику', () => {
  const inBook = (id: string, book?: string, number?: string): Song => ({ id, title: id, author: '', text: 'а', themeId: null, book, number })
  const songs = [inBook('a', 'П', '9'), inBook('b', 'П', '10'), inBook('c', 'П', '12а'), inBook('d', 'Інший', '50'), inBook('e', 'П')]
  expect([nextNumber(songs, 'П'), nextNumber(songs, 'Інший'), nextNumber(songs, 'Новий'), nextNumber(songs, undefined), nextNumber(songs, 'П', 'c')]).toEqual(['13', '51', '1', undefined, '11'])
})
