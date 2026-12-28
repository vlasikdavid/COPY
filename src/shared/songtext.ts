import { normalize } from './text'

const WORDS: [RegExp, string][] = [
  [/^(?:куплет|вірш|стих|verse|couplet)$/, 'Куплет'],
  [/^(?:приспів|пріспів|припев|рефрен|chorus|refrain)$/, 'Приспів'],
  [/^(?:перед ?приспів|передприспів|предприпев|pre ?chorus)$/, 'Передприспів'],
  [/^(?:міст|місток|бридж|bridge)$/, 'Міст'],
  [/^(?:вступ|intro)$/, 'Вступ'],
  [/^(?:закінчення|кінцівка|кода|ending|outro|coda|tag)$/, 'Закінчення']
]

interface Mark {
  name: string
  n: string
  /** Текст після мітки в тому самому рядку: «Приспів: Алилуя» */
  rest: string
}

/** «Куплет 1», «2 куплет:», «[Chorus]», «Приспів (2р.)», «Приспів: Алилуя». null: звичайний рядок. */
function mark(line: string): Mark | null {
  const inner = /^\s*[[(]\s*(.+?)\s*[\])]\s*$/.exec(line)?.[1] ?? line.trim()
  const colon = /^([^:]{3,24}):\s*(.*)$/.exec(inner)
  const head = colon ? colon[1] : inner
  const times = /[\s(]*(?:[xх×]\s*\d|\d\s*(?:[xх×]|р(?:ази?|\.)?))[\s).]*$/iu
  const m = /^(\d{1,2})?\s*([\p{L}\s-]+?)\s*(\d{1,2})?$/u.exec(normalizeHead(head.replace(times, '')))
  if (!m) return null
  const name = WORDS.find(([re]) => re.test(m[2]))?.[1]
  return name ? { name, n: m[1] ?? m[3] ?? '', rest: colon?.[2] ?? '' } : null
}
const normalizeHead = (s: string): string => s.toLowerCase().replace(/[.()[\]]/g, ' ').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Повний текст пісні → формат редактора: [Мітка] і порожній рядок між слайдами.
 * Приспів, що повторюється, лишається тільки міткою без тексту: слайди беруться з першого разу.
 */
export function structureSong(raw: string): string {
  const blocks: { name: string; n: string; lines: string[]; marked: boolean }[] = []
  let current: (typeof blocks)[number] | null = null
  for (const line of raw.replace(/^\uFEFF/, '').replace(/\r\n?|\u2028|\v/g, '\n').split('\n')) {
    const text = line.replace(/[ \t\u00A0]+/g, ' ').trim()
    if (!text) {
      // Порожній рядок одразу після мітки нічого не розділяє.
      if (current && (current.lines.length || !current.marked)) current = null
      continue
    }
    const m = mark(text)
    // «1. Перший рядок» на початку блоку: номер куплета.
    const numbered: RegExpExecArray | null = !m && !current ? /^(\d{1,2})[.)]\s*(.*)$/.exec(text) : null
    if (m || numbered) {
      current = { name: m?.name ?? 'Куплет', n: m?.n ?? numbered![1], lines: [], marked: true }
      blocks.push(current)
      const rest = m ? m.rest : numbered![2]
      if (rest) current.lines.push(rest)
      continue
    }
    if (!current) blocks.push((current = { name: '', n: '', lines: [], marked: false }))
    current.lines.push(text)
  }
  if (!blocks.length) return ''
  const body = (b: (typeof blocks)[number]): string => normalize(b.lines.join(' '))
  // Однаковий блок без мітки, який трапляється кілька разів, це приспів.
  for (const b of blocks) if (!b.name && blocks.filter((x) => body(x) === body(b)).length > 1) b.name = 'Приспів'
  const several = blocks.length > 1
  let verse = 0
  const seen = new Map<string, string>()
  const labels = new Map<string, string>()
  return blocks
    .map((b) => {
      const name = b.name || (several ? 'Куплет' : '')
      if (name === 'Куплет') verse = Number(b.n) || verse + 1
      let label = name === 'Куплет' ? `Куплет ${verse}` : [name, b.n].filter(Boolean).join(' ')
      if (!b.lines.length) return `[${label}]`
      const known = seen.get(body(b))
      if (known) return `[${known}]`
      // Та сама мітка з іншим текстом: «Приспів» і «Приспів 2».
      for (let i = 2; label && labels.has(label); i++) label = `${name} ${i}`
      labels.set(label, body(b))
      seen.set(body(b), label)
      return label ? `[${label}]\n${b.lines.join('\n')}` : b.lines.join('\n')
    })
    .join('\n\n')
}

/** Три зірочки після останнього рядка: видно, що пісня закінчилася. Уже наявні не повторює. */
export const markEnd = (text: string): string => (/(?:[*＊✱]\s*){3}$/.test(text) ? text : `${text}\n* * *`)

/** Чи схожий вставлений текст на цілу пісню, яку варто розбити самостійно. */
export const looksLikeSong = (raw: string): boolean => raw.split(/\r?\n/).filter((l) => l.trim()).length > 3 && !/^\s*\[.+\]\s*$/m.test(raw)

/** Чи це слайд потрібної частини: chorus або номер куплета. */
export const isPart = (label: string, part: string): boolean =>
  part === 'chorus' ? /^(приспів|припев|chorus)/i.test(label) : /^(?:куплет|verse) (\d+)/i.exec(label)?.[1] === part
