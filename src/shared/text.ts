/** Зводить рядок до форми для пошуку: регістр, апострофи, розділові знаки, правопис Куліша. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’ʼ`"«»„“”]/g, '')
    .replace(/ї/g, 'і')
    .replace(/ґ/g, 'г')
    .replace(/([зсц])ь(?=[вмнлпбт])/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Пісенники часто зберігають рядки, обрізані по ширині екрана: «Отче небесний, Боже / Могутній, Ти».
 * Відновлює рядки вірша: слова й порядок не змінюються, лише місця розривів.
 */
export function reflow(text: string): string {
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && l !== '>')
  if (!lines.slice(1).some((l) => /^\p{Ll}/u.test(l))) return lines.join('\n')
  const parts = lines.join(' ').split(/(?<=[,;:.!?…–—-]["»”)]?) (?=["«„(]?\p{Lu})/u)
  const out: string[] = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last !== undefined && (last.length < 15 || p.length < 8) && last.length + p.length < 40) out[out.length - 1] = `${last} ${p}`
    else out.push(p)
  }
  return out.join('\n')
}

export interface SongSection {
  label: string
  text: string
  /** Повтор раніше записаної частини: «[Приспів]» без тексту */
  repeat?: boolean
}

export function parseSong(text: string): SongSection[] {
  const out: SongSection[] = []
  const known = new Map<string, string[]>()
  let label = ''
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const m = /^\[(.+)\]$/.exec(lines[0])
    if (m) {
      label = m[1].trim()
      lines.shift()
      if (!lines.length) {
        for (const t of known.get(label.toLowerCase()) ?? []) out.push({ label, text: t, repeat: true })
        continue
      }
      known.set(label.toLowerCase(), [])
    }
    // Блок без власної мітки після позначеного продовжує той самий куплет.
    const body = lines.join('\n')
    out.push({ label, text: body })
    if (label) known.get(label.toLowerCase())?.push(body)
  }
  return out
}

const KINDS: [RegExp, string][] = [
  [/^(куплет|вірш|verse|v)$/, 'Куплет'], [/^(приспів|chorus|refrain|рефрен|пр|c)$/, 'Приспів'], [/^(заспів|pre ?chorus)$/, 'Заспів'],
  [/^(міст|брідж|bridge|b)$/, 'Міст'], [/^(вступ|intro)$/, 'Вступ'], [/^(кінцівка|закінчення|outro|ending|tag)$/, 'Кінцівка']
]

/** Рядок-позначка: «Куплет 1», «Приспів:», «[Chorus]», «Verse 2.», «2 куплет», «1.» */
function songLabel(line: string): string | null {
  const l = line.trim().replace(/^\[|\]$/g, '').replace(/[:.\s)]+$/, '').toLowerCase()
  if (/^\d{1,2}$/.test(l)) return `Куплет ${l}`
  const m = /^(?:(\d{1,2})[ .-]*(?:й|ий)? *)?([\p{L} ]+?)(?:[ .#№-]*(\d{1,2}))?(?: *[x×х] *\d+)?$/u.exec(l)
  const kind = m && KINDS.find(([re]) => re.test(m[2].trim()))?.[1]
  if (!kind) return null
  // Одна літера без номера («в») це слово, а не позначка.
  const n = m[1] ?? m[3]
  if (m[2].trim().length < 2 && !n) return null
  return n ? `${kind} ${n}` : kind
}

/**
 * Суцільний текст пісні → частини з мітками. Порожні рядки й позначки ділять текст,
 * однакові частини записуються один раз, а далі стоїть лише мітка.
 */
export function structureSong(raw: string): string {
  const parts: { label: string; lines: string[] }[] = [{ label: '', lines: [] }]
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const label = line.trim() ? songLabel(line) : null
    const last = parts[parts.length - 1]
    if (label) parts.push({ label, lines: [] })
    else if (line.trim()) last.lines.push(line.replace(/\s+/g, ' ').trim())
    else if (last.lines.length) parts.push({ label: '', lines: [] })
  }
  const blocks = parts.filter((p) => p.label || p.lines.length).map((p) => ({ label: p.label, text: p.lines.join('\n') }))
  // Непозначена частина, яка повторюється, це приспів.
  const times = new Map<string, number>()
  for (const b of blocks) if (b.text) times.set(normalize(b.text), (times.get(normalize(b.text)) ?? 0) + 1)
  const seen = new Map<string, string>()
  const hasLabels = blocks.some((b) => b.label)
  let verse = 0
  const out: string[] = []
  let current = ''
  for (const b of blocks) {
    const key = normalize(b.text)
    if (b.text && seen.has(key)) {
      out.push(`[${seen.get(key)}]`)
      current = ''
      continue
    }
    let label = b.label
    if (!label && b.text) {
      if (times.get(key)! > 1) label = [...seen.values()].includes('Приспів') ? `Приспів ${seen.size}` : 'Приспів'
      // Усередині позначеного куплета порожній рядок лише починає новий слайд.
      else if (hasLabels && current) label = ''
      else label = `Куплет ${++verse}`
    }
    if (label) current = label
    if (b.text && label) seen.set(key, label)
    out.push([label && `[${label}]`, b.text].filter(Boolean).join('\n'))
  }
  return out.filter(Boolean).join('\n\n')
}
