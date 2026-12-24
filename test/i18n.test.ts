import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { formatRef } from '../src/shared/bible'
import { onLangChange, setLang, t } from '../src/shared/i18n'
import { en } from '../src/shared/i18n/en'
import { uk } from '../src/shared/i18n/uk'

afterEach(() => setLang('uk'))
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const params = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort()

describe('словники', () => {
  it('мають однакові ключі, підстановки й не порожні', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(uk).sort())
    for (const k of Object.keys(uk) as (keyof typeof uk)[]) {
      expect(params(en[k]), k).toEqual(params(uk[k]))
      expect(en[k].trim() && uk[k].trim(), k).toBeTruthy()
      if (!/Світло|“Наступний слайд”/.test(en[k])) expect(en[k], k).not.toMatch(/\p{Script=Cyrillic}/u)
    }
  })
  it('перемикання змінює рядки, назви книг і сповіщає інтерфейс', () => {
    let calls = 0
    const off = onLangChange(() => calls++)
    expect(t('main.songs')).toBe('Пісні')
    expect(formatRef(42, 3, 16)).toBe('Івана 3:16')
    setLang('en')
    expect(t('main.songs')).toBe('Songs')
    expect(formatRef(42, 3, 16)).toBe('John 3:16')
    expect(formatRef(42, 3, 16, 16, 'uk')).toBe('Івана 3:16')
    expect(t('dialogs.textSize', { p0: 9 })).toBe('Text size: 9%')
    setLang('en')
    expect(calls).toBe(1)
    off()
  })
  it('в інтерфейсі не лишилося неперекладених рядків', () => {
    const left: string[] = []
    for (const f of walk('src/renderer/src').filter((x) => /\.tsx?$/.test(x))) {
      const code = readFileSync(f, 'utf8').replace(/\r/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*/g, '')
      for (const m of code.matchAll(/[^\n]*\p{Script=Cyrillic}[^\n]*/gu)) {
        if (!/^(\s*<span className="brand">Світло<\/span>|.*'Аа'.*|.*'Українська'.*)$/.test(m[0])) left.push(`${f}: ${m[0].trim()}`)
      }
    }
    expect(left).toEqual([])
  })
})
