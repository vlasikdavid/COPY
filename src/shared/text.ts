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
}

/**
 * Мітка без тексту повторює слайди з такою самою міткою: приспів не треба писати двічі.
 * Якщо після неї йде блок без мітки, мітка належить йому.
 */
export function parseSong(text: string): SongSection[] {
  const out: SongSection[] = []
  let label = ''
  /** Слайди кожної мітки, як їх уперше записано */
  const written = new Map<string, SongSection[]>()
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((block) => block.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length)
    .map((lines) => ({ mark: /^\[(.+)\]$/.exec(lines[0])?.[1].trim(), lines }))
  for (const [i, { mark, lines }] of blocks.entries()) {
    if (mark !== undefined) {
      label = mark
      lines.shift()
      if (!lines.length) {
        const next = blocks[i + 1]
        if (!next || next.mark !== undefined) out.push(...(written.get(mark) ?? []))
        continue
      }
    }
    const section = { label, text: lines.join('\n') }
    out.push(section)
    if (label) written.set(label, [...(written.get(label) ?? []), section])
    // Блок без власної мітки після позначеного продовжує той самий куплет.
  }
  return out
}
