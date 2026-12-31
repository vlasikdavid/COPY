import type { Feed, LiveState } from './types'

/** Куди показує оператор: null це зала, число це номер окремого екрана, all це зала й усі окремі разом */
export type Target = number | 'all' | null

const EMPTY: Feed = { key: null, title: undefined, slide: null, backdrop: null, next: null, black: false }
const KEYS = Object.keys(EMPTY) as (keyof Feed)[]

/**
 * Що видно на окремому екрані. Своє: слайд, фон і чорний екран. Спільне з залою: повідомлення, «погасити всі», перехід і поля.
 * Таймер відлічує один, а на окремому екрані його видно, лише якщо туди показали таймер.
 */
export function viewFor(live: LiveState, target: Target): LiveState {
  if (typeof target !== 'number') return live
  const feed = live.feeds[target] ?? EMPTY
  return { ...live, ...feed, timer: { ...live.timer, onScreen: !!feed.key?.startsWith('timer:') } }
}

/** Розкладає зміну: своє йде на вибраний екран, спільне лишається спільним. ids: увімкнені окремі екрани. */
export function patchFor(live: LiveState, target: Target, patch: Partial<LiveState>, ids: number[]): Partial<LiveState> {
  if (target === null) return patch
  const own: Partial<Feed> = {}
  const shared: Partial<LiveState> = { ...patch }
  for (const k of KEYS) {
    if (!(k in patch)) continue
    Object.assign(own, { [k]: patch[k] })
    if (target !== 'all') delete shared[k]
  }
  // Таймер на окремому екрані не має з'являтися в кутку зали; що вже було в залі, лишається.
  if (target !== 'all' && shared.timer) shared.timer = { ...shared.timer, onScreen: live.timer.onScreen }
  if (!Object.keys(own).length) return shared
  const feeds = { ...live.feeds }
  for (const id of target === 'all' ? ids : [target]) feeds[id] = { ...EMPTY, ...feeds[id], ...own }
  return { ...shared, feeds }
}
