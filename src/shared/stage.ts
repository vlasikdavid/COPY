export const STAGE_BLOCKS = ['now', 'next', 'title', 'clock', 'timer', 'message'] as const
export type StageBlockId = (typeof STAGE_BLOCKS)[number]

/** Прямокутник на екрані ведучих. Розміри у відсотках екрана. */
export interface StageBlock {
  on: boolean
  x: number
  y: number
  w: number
  h: number
  color: string
  /** Підкладка або порожній рядок */
  fill: string
  /** Висота шрифту, % екрана. 0: найбільший, що вміщається */
  size: number
  bold: boolean
  align: 'left' | 'center' | 'right'
}

/** Скільки тексту наступного слайда показувати */
export const NEXT_UNITS = ['all', 'lines', 'words', 'letters'] as const
export type NextUnit = (typeof NEXT_UNITS)[number]
/** Межі й типове значення для кожної міри */
export const NEXT_COUNT: Record<Exclude<NextUnit, 'all'>, { min: number; max: number; step: number; usual: number }> = {
  lines: { min: 1, max: 6, step: 1, usual: 1 },
  words: { min: 1, max: 30, step: 1, usual: 8 },
  letters: { min: 10, max: 200, step: 5, usual: 40 }
}

/** Початок тексту. Слово посередині не ріжеться, обрізане закінчується трьома крапками. */
export function startOf(text: string, unit: NextUnit, count: number): string {
  const full = text.trim()
  if (unit === 'all') return full
  let part: string
  if (unit === 'lines') part = full.split('\n').filter((l) => l.trim()).slice(0, count).join('\n')
  else if (unit === 'words') part = new RegExp(`^(?:\\s*\\S+){1,${count}}`).exec(full)?.[0] ?? ''
  else {
    const chars = [...full]
    if (chars.length <= count) return full
    part = chars.slice(0, count).join('')
    if (/\S/.test(chars[count])) part = part.replace(/(\s)\S*$/, '$1')
  }
  part = part.trimEnd()
  return part.replace(/\s+/g, '') === full.replace(/\s+/g, '') ? full : `${part.replace(/[\s.,:;!?…–—-]+$/u, '')}…`
}

export interface StageOptions {
  background: string
  font: string
  uppercase: boolean
  /** Секунди на годиннику */
  seconds: boolean
  nextUnit: NextUnit
  nextCount: number
  blocks: Record<StageBlockId, StageBlock>
}

type Box = [x: number, y: number, w: number, h: number]
const block = ([x, y, w, h]: Box, p: Partial<StageBlock> = {}): StageBlock => ({ on: true, x, y, w, h, color: '#ffffff', fill: '', size: 0, bold: true, align: 'left', ...p })
const AMBER = '#f2b84b'
const message = (box: Box): StageBlock => block(box, { fill: '#b3261e', align: 'center' })
const make = (blocks: StageOptions['blocks']): StageOptions => ({ background: '#000000', font: 'sans', uppercase: false, seconds: false, nextUnit: 'words', nextCount: NEXT_COUNT.words.usual, blocks })

export type StagePreset = 'standard' | 'side' | 'big' | 'timer'

/** Готові розкладки. Далі кожен блок можна змінити окремо. */
export const stagePreset = (id: StagePreset): StageOptions => {
  switch (id) {
    case 'standard':
      return make({
        now: block([3, 14, 94, 54]), next: block([3, 72, 94, 24], { color: AMBER, bold: false, size: 6 }), title: block([30, 3, 40, 8], { on: false, color: '#aaa5b8', align: 'center', bold: false }),
        clock: block([3, 3, 25, 8]), timer: block([72, 3, 25, 8], { align: 'right' }), message: message([0, 86, 100, 14])
      })
    case 'side':
      return make({
        now: block([3, 14, 58, 82]), next: block([65, 14, 32, 82], { color: AMBER, bold: false, size: 6 }), title: block([30, 3, 40, 8], { color: '#aaa5b8', align: 'center', bold: false }),
        clock: block([3, 3, 25, 8]), timer: block([72, 3, 25, 8], { align: 'right' }), message: message([0, 86, 100, 14])
      })
    case 'big':
      return make({
        now: block([2, 3, 96, 94], { align: 'center' }), next: block([3, 80, 94, 17], { on: false, color: AMBER, bold: false }), title: block([30, 2, 40, 7], { on: false, color: '#aaa5b8', align: 'center', bold: false }),
        clock: block([2, 2, 20, 7], { on: false }), timer: block([78, 2, 20, 7], { on: false, align: 'right' }), message: message([0, 86, 100, 14])
      })
    case 'timer':
      return make({
        now: block([3, 52, 94, 30]), next: block([3, 84, 94, 13], { color: AMBER, bold: false }), title: block([3, 3, 60, 8], { color: '#aaa5b8', bold: false }),
        clock: block([72, 3, 25, 8], { align: 'right' }), timer: block([10, 12, 80, 38], { align: 'center' }), message: message([0, 86, 100, 14])
      })
  }
}

const clamp = (v: unknown, lo: number, hi: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback)
const color = (v: unknown, fallback: string): string => (typeof v === 'string' && /^#[\da-f]{6}$/i.test(v) ? v : fallback)

/** Блок лишається на екрані й не меншим за 5%. */
export const fitBox = (b: StageBlock): StageBlock => {
  const w = clamp(b.w, 5, 100, 50)
  const h = clamp(b.h, 5, 100, 20)
  return { ...b, w, h, x: clamp(b.x, 0, 100 - w, 0), y: clamp(b.y, 0, 100 - h, 0) }
}

/** Збережене раніше, з іншої версії чи з резервної копії. До 0.6 були лише прапорці clock, timer, next. */
export function stageOf(raw: unknown): StageOptions {
  const base = stagePreset('standard')
  const s = (raw ?? {}) as Partial<StageOptions> & { clock?: boolean; timer?: boolean; next?: boolean }
  if (!s.blocks) {
    for (const id of ['clock', 'timer', 'next'] as const) if (s[id] === false) base.blocks[id].on = false
    return base
  }
  const blocks = Object.fromEntries(
    STAGE_BLOCKS.map((id) => {
      const d = base.blocks[id]
      const b = { ...d, ...s.blocks![id] }
      return [id, fitBox({ ...b, color: color(b.color, d.color), fill: b.fill === '' ? '' : color(b.fill, d.fill), size: clamp(b.size, 0, 60, d.size) })]
    })
  ) as StageOptions['blocks']
  const nextUnit = NEXT_UNITS.find((u) => u === s.nextUnit) ?? base.nextUnit
  const limit = nextUnit === 'all' ? NEXT_COUNT.words : NEXT_COUNT[nextUnit]
  const nextCount = Math.round(clamp(s.nextCount, limit.min, limit.max, limit.usual))
  return { background: color(s.background, base.background), font: s.font || base.font, uppercase: !!s.uppercase, seconds: !!s.seconds, nextUnit, nextCount, blocks }
}
