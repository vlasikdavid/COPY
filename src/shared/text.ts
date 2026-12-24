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
