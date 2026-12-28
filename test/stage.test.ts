import { describe, expect, it } from 'vitest'
import { STAGE_BLOCKS, stageOf, stagePreset } from '../src/shared/stage'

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
  it('зіпсовані значення не виводять блок за екран', () => {
    const s = stageOf({ background: 'url(x)', blocks: { now: { x: 500, y: -9, w: 200, h: 1, color: 'red', size: NaN } } })
    expect(s.background).toBe('#000000')
    expect(s.blocks.now).toMatchObject({ x: 0, y: 0, w: 100, h: 5, color: '#ffffff', size: 0 })
    expect(s.blocks.clock).toEqual(stagePreset('standard').blocks.clock)
  })
})
