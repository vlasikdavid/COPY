import { fixPartName, isPartName } from './songtext'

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
/** Адреси сайтів і написи на кнопках навколо тексту пісні */
const LINK = /(?:https?:|www\.|\b[\w-]+\.(?:com|ua|org|net|ru|info|me|app)\b)/i
const BUTTON = /^(?:текст(?: пісні| песни)?|слова(?: пісні)?|акорди|аккорды|chords|lyrics|поділитися|поделиться|share|додати в (?:обране|плейліст)|в обране|зберегти|редагувати|копіювати|copy|завантажити|download|слухати|відтворити|підписатися|subscribe|переглядів|коментарі|показати більше|тональність|транспонувати|автопрокрутка)$/i
/** Кілька акордів, пробіли між якими розпізнавач часто губить: «AmFCG» */
const CHORDS = /^(?:[A-H][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M)?\d{0,2}(?:(?:sus|add|maj)\d{1,2})?(?:\/[I|l1]?[A-H][#b♯♭]?)?)+$/

export const isChords = (line: string): boolean => {
  const s = line.replace(/[\s|(),.–-]+/g, '')
  return CHORDS.test(s) && (s.length > 3 || /\s|[#\dm]/.test(line.trim()))
}
const isButtons = (line: string): boolean => {
  const parts = line.split(/\s*[-·•|—–]\s*/).filter(Boolean)
  return parts.length > 0 && parts.every((p) => BUTTON.test(p.trim()))
}

/** Описки розпізнавача, які не бувають правильними: окреме «Ї», латинські I, l та риска замість «І». */
function tidy(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim()
  if ((s.match(/[а-яіїєґ]/gi)?.length ?? 0) < 2) return s
  return s.replace(/(^|[\s«"(])[ЇI|l](?=\s)/g, '$1І').replace(/(^|[\s«"(])ї(?=\s)/g, '$1і')
}

/**
 * Два прочитання того самого фото, українською й англійською, → один список рядків.
 * Англійське потрібне для акордів, міток «Verse», «Bridge» і рядків англійською.
 */
export function mergeReadings(uk: OcrLine[], en: OcrLine[]): OcrLine[] {
  const out: OcrLine[] = []
  for (const l of uk) {
    const middle = (l.top + l.bottom) / 2
    const other = en.find((x) => x.top <= middle && x.bottom >= middle)
    if (other && isChords(other.text)) continue
    const native = isPartName(fixPartName(l.text))
    const better = other && !native && (isPartName(other.text) || (l.confidence < 75 && other.confidence > l.confidence + 8 && other.confidence > 80))
    out.push(better ? { ...l, text: other.text, confidence: Math.max(l.confidence, other.confidence) } : l)
  }
  return out
}

/**
 * Рядки з фото → текст пісні. Розпізнавач ділить абзаци ненадійно, тому порожні рядки
 * ставимо самі: там, де відстань помітно більша за звичайну, і перед назвою частини.
 */
export function songFromLines(lines: OcrLine[]): { title: string; text: string } {
  const list = lines
    .map((l) => ({ ...l, text: tidy(l.text) }))
    .map((l) => ({ ...l, text: fixPartName(l.text), part: isPartName(fixPartName(l.text)) }))
    .filter((l) => (l.part || l.confidence >= MIN_CONFIDENCE) && (l.text.match(/\p{L}/gu)?.length ?? 0) >= 2 && !STATUS.test(l.text) && !LINK.test(l.text) && !isButtons(l.text) && !isChords(l.text))
    .sort((a, b) => a.top - b.top)
  const middle = (l: OcrLine): number => (l.top + l.bottom) / 2
  const steps = list.slice(1).map((l, i) => middle(l) - middle(list[i]))
  // Відступи біля назв частин інші, тож звичайним вважаємо крок між рядками тексту.
  const plain = steps.filter((_, i) => !list[i].part && !list[i + 1].part)
  const sorted = (plain.length ? plain : [...steps]).sort((a, b) => a - b)
  const usual = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0
  const blocks: string[][] = []
  list.forEach((l, i) => {
    // Відступ між назвою частини та її першим рядком нічого не ділить.
    if (i === 0 || l.part || (!list[i - 1].part && steps[i - 1] > usual * 1.35)) blocks.push([l.text])
    else blocks[blocks.length - 1].push(l.text)
  })
  // Один рядок окремо вгорі сторінки: назва.
  const title = blocks.length > 1 && blocks[0].length === 1 && !list[0].part ? blocks.shift()![0] : ''
  return { title: title.replace(/[\s,;:–—-]+$/, ''), text: blocks.map((b) => b.join('\n')).join('\n\n') }
}
