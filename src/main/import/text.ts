const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
  ldquo: '“', rdquo: '”', bdquo: '„', lsquo: '‘', rsquo: '’', shy: ''
}

/** HTML або розмітка модуля → чистий текст в один рядок. */
export function plain(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|title|f|n|s)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(br|p|pb|t|div)\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-z!][^>]*>/gi, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code)
      return ENTITIES[String(name).toLowerCase()] ?? all
    })
    .replace(/\u00AD/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Старі модулі бувають у windows-1251, нові в UTF-8 або UTF-16. */
export function decode(data: Uint8Array, declared?: string): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    try {
      return new TextDecoder(declared && !/^utf-?8$/i.test(declared) ? declared : 'windows-1251').decode(data)
    } catch {
      return new TextDecoder('windows-1251').decode(data)
    }
  }
}
