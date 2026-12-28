import { describe, expect, it } from 'vitest'
import { STAGE_BLOCKS, stageOf, stagePreset, startOf } from '../src/shared/stage'

describe('екран для ведучих', () => {
  it('прапорці старих версій переходять у нові блоки', () => {
    const s = stageOf({ clock: false, timer: true, next: false })
    expect([s.blocks.clock.on, s.blocks.timer.on, s.blocks.next.on, s.blocks.now.on]).toEqual([false, true, false, true])
    expect(stageOf(undefined)).toEqual(stagePreset('standard'))
  })
  it('готові розкладки вміщаються на екрані й не змінюються після читання', () => {
    for (const id of ['standard', 'side', 'big', 'timer'] as const) {
      const s = stagePreset(id)
      expect(stageOf(JSON.parse(JSON.stringify(s)))).toEqual(s)
      for (const b of STAGE_BLOCKS) expect(s.blocks[b].x + s.blocks[b].w <= 100 && s.blocks[b].y + s.blocks[b].h <= 100, `${id} ${b}`).toBe(true)
    }
  })
  it('початок наступного слайда: рядки, слова, букви', () => {
    const text = 'Господь мій пастир,\nне буду в нестатку\nніколи'
    expect(startOf(text, 'all', 1)).toBe(text)
    expect(startOf(text, 'lines', 1)).toBe('Господь мій пастир…')
    expect(startOf(text, 'lines', 3)).toBe(text)
    expect(startOf(text, 'words', 5)).toBe('Господь мій пастир,\nне буду…')
    expect(startOf(text, 'words', 30)).toBe(text)
    expect(startOf(text, 'letters', 14)).toBe('Господь мій…')
    expect(startOf(text, 'letters', 11)).toBe('Господь мій…')
    expect(startOf('Надзвичайнодовгеслово', 'letters', 10)).toBe('Надзвичайн…')
    expect(startOf('', 'words', 3)).toBe('')
  })
  it('скільки показувати: старі налаштування і зіпсовані числа', () => {
    expect(stageOf({ blocks: {} })).toMatchObject({ nextUnit: 'words', nextCount: 8 })
    expect(stageOf({ blocks: {}, nextUnit: 'lines', nextCount: 99 })).toMatchObject({ nextUnit: 'lines', nextCount: 6 })
    expect(stageOf({ blocks: {}, nextUnit: 'x', nextCount: 'y' })).toMatchObject({ nextUnit: 'words', nextCount: 8 })
  })
  it('зіпсовані значення не виводять блок за екран', () => {
    const s = stageOf({ background: 'url(x)', blocks: { now: { x: 500, y: -9, w: 200, h: 1, color: 'red', size: NaN } } })
    expect(s.background).toBe('#000000')
    expect(s.blocks.now).toMatchObject({ x: 0, y: 0, w: 100, h: 5, color: '#ffffff', size: 0 })
    expect(s.blocks.clock).toEqual(stagePreset('standard').blocks.clock)
  })
})
