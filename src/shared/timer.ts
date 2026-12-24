import type { Timer } from './types'

export const defaultTimer: Timer = {
  kind: 'countdown',
  durationMs: 5 * 60_000,
  until: '10:00',
  overrun: true,
  onScreen: false,
  running: false,
  accumulatedMs: 0,
  startedAt: 0,
  targetAt: 0
}

/** Найближчий майбутній момент із часом ГГ:ХХ. */
export function nextOccurrence(hhmm: string, now: number): number {
  const [h, m] = hhmm.split(':').map(Number)
  const d = new Date(now)
  d.setHours(h || 0, m || 0, 0, 0)
  if (d.getTime() <= now) d.setDate(d.getDate() + 1)
  return d.getTime()
}

/** Значення таймера в мс. Від'ємне: час вийшов, іде перевищення. */
export function timerValue(t: Timer, now: number): number {
  if (t.kind === 'until') {
    const v = (t.running ? t.targetAt : nextOccurrence(t.until, now)) - now
    return t.overrun ? v : Math.max(0, v)
  }
  const elapsed = t.accumulatedMs + (t.running ? now - t.startedAt : 0)
  if (t.kind === 'elapsed') return elapsed
  const v = t.durationMs - elapsed
  return t.overrun ? v : Math.max(0, v)
}

export function startTimer(t: Timer, now: number): Timer {
  if (t.running) return t
  return { ...t, running: true, startedAt: now, targetAt: nextOccurrence(t.until, now) }
}

export function pauseTimer(t: Timer, now: number): Timer {
  if (!t.running) return t
  return { ...t, running: false, accumulatedMs: t.accumulatedMs + (now - t.startedAt) }
}

export function resetTimer(t: Timer): Timer {
  return { ...t, running: false, accumulatedMs: 0 }
}

export function formatTimer(ms: number, kind: Timer['kind']): string {
  const negative = ms < 0
  const total = kind === 'elapsed' || negative ? Math.floor(Math.abs(ms) / 1000) : Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
  return negative && total > 0 ? `−${body}` : body
}
