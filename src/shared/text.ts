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

export function parseSong(text: string): SongSection[] {
  const out: SongSection[] = []
  let label = ''
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const m = /^\[(.+)\]$/.exec(lines[0])
    if (m) {
      label = m[1].trim()
      lines.shift()
      if (!lines.length) continue
    }
    out.push({ label, text: lines.join('\n') })
    // Блок без власної мітки після позначеного продовжує той самий куплет.
  }
  return out
}
