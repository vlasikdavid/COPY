import { normalize } from './text'

export type AiPart = 'verse' | 'chorus' | 'prechorus' | 'bridge' | 'intro' | 'interlude' | 'ending'

export interface AiSong {
  title: string
  author: string
  parts: { kind: AiPart; number: number | null; lines: string[] }[]
  /** Слова, у яких ШІ не певен: оператор звіряє саме їх */
  unsure: string[]
}

export interface SongDraft {
  title: string
  author: string
  text: string
  unsure: string[]
}

/** Стан ШІ для налаштувань і вікон. Самого ключа інтерфейс не бачить. */
export interface AiState {
  hasKey: boolean
  /** Витрачено цього місяця, долари США. Рахунок цього комп'ютера, приблизний */
  spent: number
}

export const AI_MODELS = { best: 'claude-opus-5-6', cheap: 'claude-haiku-5-5' } as const
export type AiQuality = keyof typeof AI_MODELS

/** Долари за мільйон токенів: [запит, відповідь] */
const PRICES: Record<AiQuality, [number, number]> = { best: [4, 20], cheap: [0.1, 0.5] }
export const costOf = (quality: AiQuality, input: number, output: number): number => (input * PRICES[quality][0] + output * PRICES[quality][1]) / 1e6

const NAMES: Record<AiPart, string> = { verse: 'Куплет', chorus: 'Приспів', prechorus: 'Передприспів', bridge: 'Брідж', intro: 'Вступ', interlude: 'Програш', ending: 'Закінчення' }

/** Відповідь ШІ → текст редактора: [Мітка], рядки, порожній рядок між частинами. */
export function songText(song: AiSong): string {
  const several = song.parts.length > 1
  return song.parts
    .map((p) => {
      // Квадратні дужки в тексті стали б міткою слайда.
      const lines = p.lines.flatMap((l) => l.split('\n')).map((l) => l.replace(/^\[(.*)\]$/, '$1').trim()).filter(Boolean)
      if (!several && p.kind === 'verse') return lines.join('\n')
      return [`[${NAMES[p.kind]}${p.number ? ` ${p.number}` : ''}]`, ...lines].join('\n')
    })
    .filter((x) => x.trim())
    .join('\n\n')
}

/** Скільки слів було в тексті, а після впорядкування ШІ немає ніде. Назви частин не рахуються. */
export function lostWords(before: string, after: string): string[] {
  const words = (s: string): string[] => normalize(s.replace(/^\s*\[.+\]\s*$/gm, '')).split(' ').filter((w) => w.length > 2)
  const left = new Set(words(after))
  return [...new Set(words(before))].filter((w) => !left.has(w))
}

/** Чи варто питати ШІ про почуте: досить нових слів і минуло досить часу. */
export const AI_LISTEN = { everyMs: 12_000, minWords: 6, contextWords: 90, pauseMs: 60_000 } as const
