/** Ділить текст на n приблизно рівних частин, за можливості після розділового знака. */
export function splitInto(text: string, n: number): string[] {
  const out: string[] = []
  let rest = text.trim()
  for (let left = n; left > 1 && rest; left--) {
    const target = rest.length / left
    let best = -1
    let cost = Infinity
    for (const m of rest.matchAll(/([,;:.!?…]["»”)]?)?\s+/g)) {
      const at = m.index + m[0].length
      // Розрив посеред фрази «коштує» як зсув на третину сторінки.
      const c = Math.abs(at - target) + (m[1] ? (/[.!?…;]/.test(m[1]) ? 0 : target * 0.08) : target * 0.35)
      if (c < cost) [cost, best] = [c, at]
    }
    if (best < 0) break
    out.push(rest.slice(0, best).trim())
    rest = rest.slice(best).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** Довгий куплет → кілька слайдів майже однакової висоти. max 0: не ділити. */
export function splitLines(text: string, max: number): string[] {
  const lines = text.split('\n')
  if (!max || lines.length <= max) return [text]
  const pages = Math.ceil(lines.length / max)
  const size = Math.ceil(lines.length / pages)
  return Array.from({ length: pages }, (_, i) => lines.slice(i * size, (i + 1) * size).join('\n')).filter(Boolean)
}

export interface VersePart {
  verse: number
  text: string
  second: string
  /** Номер у другому перекладі, коли там інша нумерація */
  secondVerse?: number
}

/** Де в тексті стоїть номер вірша: початок і кінець */
export type NumberSpan = [start: number, end: number]

export interface VersePage {
  from: number
  to: number
  text: string
  second: string
  numbers: NumberSpan[]
  secondNumbers: NumberSpan[]
}

const span = (start: number, n: number): NumberSpan => [start, start + String(n).length]

/** Вірші → сторінки. together: сусідні вірші складаються разом, доки вміщаються. */
export function versePages(verses: VersePart[], maxChars: number, together: boolean, numbers = true, single = false): VersePage[] {
  const pages: VersePage[] = []
  let joined = 0
  for (const v of verses) {
    const total = v.text.length + v.second.length
    const n = Math.max(1, Math.ceil(total / maxChars))
    const last = pages[pages.length - 1]
    if (together && last && n === 1 && joined && joined + total <= maxChars) {
      last.to = v.verse
      if (numbers) last.numbers.push(span(last.text.length + 1, v.verse))
      last.text += numbers ? ` ${v.verse} ${v.text}` : ` ${v.text}`
      if (v.second) {
        const n = v.secondVerse ?? v.verse
        if (numbers) last.secondNumbers.push(span(last.second.length + 1, n))
        last.second += numbers ? ` ${n} ${v.second}` : ` ${v.second}`
      }
      joined += total
      continue
    }
    const a = splitInto(v.text, n)
    const b = v.second ? splitInto(v.second, a.length) : []
    a.forEach((text, i) => {
      const marked = (together || single) && numbers && i === 0
      const mark = (n: number): string => (marked ? `${n} ` : '')
      const other = v.secondVerse ?? v.verse
      pages.push({
        from: v.verse, to: v.verse, text: mark(v.verse) + text, second: b[i] ? mark(other) + b[i] : '',
        numbers: marked ? [span(0, v.verse)] : [], secondNumbers: marked && b[i] ? [span(0, other)] : []
      })
    })
    // Якщо другий переклад не поділився на стільки ж частин, залишок іде на останню.
    if (b.length > a.length) pages[pages.length - 1].second += ` ${b.slice(a.length).join(' ')}`
    joined = n === 1 ? total : 0
  }
  return pages
}
