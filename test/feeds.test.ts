import { describe, expect, it } from 'vitest'
import { emptyLive } from '../src/shared/defaults'
import { patchFor, viewFor } from '../src/shared/feeds'
import type { LiveState, Slide } from '../src/shared/types'

const slide = (text: string): Slide => ({ type: 'text', text, footer: '' }) as Slide
const apply = (live: LiveState, target: Parameters<typeof viewFor>[1], patch: Partial<LiveState>, ids = [7, 8]): LiveState => ({ ...live, ...patchFor(live, target, patch, ids) })

describe('різне на різних екранах', () => {
  const hall = apply(emptyLive, null, { key: 'song:1', slide: slide('пісня') })
  it('окремий екран не змінює залу, а зала окремий екран', () => {
    const both = apply(hall, 7, { key: 'bible:1', slide: slide('вірш') })
    expect([viewFor(both, null).key, viewFor(both, 7).key, viewFor(both, 8).key]).toEqual(['song:1', 'bible:1', null])
    const next = apply(both, null, { key: 'song:2', black: true })
    expect([viewFor(next, 7).key, viewFor(next, 7).black, viewFor(next, null).black]).toEqual(['bible:1', false, true])
  })
  it('«усі разом» змінює і залу, і кожен окремий екран', () => {
    const all = apply(hall, 'all', { key: 'media:1', slide: slide('фото') })
    expect([null, 7, 8].map((t) => viewFor(all, t).key)).toEqual(['media:1', 'media:1', 'media:1'])
  })
  it('повідомлення й «погасити всі» спільні', () => {
    const x = apply(hall, 7, { blackout: true, alert: { text: 'а' } as LiveState['alert'] })
    expect(x.feeds).toEqual({})
    expect([viewFor(x, 7).blackout, viewFor(x, null).alert?.text]).toEqual([true, 'а'])
  })
  it('таймер видно лише там, куди його показали', () => {
    const x = apply(hall, 7, { key: 'timer:1', slide: null, timer: { ...hall.timer, onScreen: true, running: true } })
    expect([viewFor(x, null).timer.onScreen, viewFor(x, 7).timer.onScreen, viewFor(x, 8).timer.onScreen]).toEqual([false, true, false])
    expect(x.timer.running).toBe(true)
  })
})
