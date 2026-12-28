export interface OcrLine {
  text: string
  /** 0..100 */
  confidence: number
  top: number
  bottom: number
}

const MIN_CONFIDENCE = 60
/** Рядок стану телефона: «21:27 LTE 84%» */
const STATUS = /^\d{1,2}[:.]\d{2}\b/

/**
 * Рядки з фото → текст пісні. Розпізнавач ділить абзаци ненадійно, тому порожні рядки
 * ставимо самі: там, де відстань помітно більша за звичайну.
 */
export function songFromLines(lines: OcrLine[]): { title: string; text: string } {
  const list = lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.confidence >= MIN_CONFIDENCE && (l.text.match(/\p{L}/gu)?.length ?? 0) >= 2 && !STATUS.test(l.text))
    .sort((a, b) => a.top - b.top)
  const middle = (l: OcrLine): number => (l.top + l.bottom) / 2
  const steps = list.slice(1).map((l, i) => middle(l) - middle(list[i]))
  const usual = [...steps].sort((a, b) => a - b)[Math.floor((steps.length - 1) / 2)] ?? 0
  const blocks: string[][] = []
  list.forEach((l, i) => {
    if (i === 0 || steps[i - 1] > usual * 1.35) blocks.push([l.text])
    else blocks[blocks.length - 1].push(l.text)
  })
  // Один рядок окремо вгорі сторінки: назва.
  const title = blocks.length > 1 && blocks[0].length === 1 ? blocks.shift()![0] : ''
  return { title: title.replace(/[\s,;:–—-]+$/, ''), text: blocks.map((b) => b.join('\n')).join('\n\n') }
}
