import { readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { t } from '../shared/i18n'

const unescape = (s: string): string =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_all, dec, hex, name) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[String(name).toLowerCase()]!
  )

/** Текст одного слайда: абзаци стають рядками. Номери сторінок і дати пропускаються. */
function slideText(xml: string): string {
  const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp [\s\S]*?<\/p:sp>|<a:tbl>[\s\S]*?<\/a:tbl>/g) ?? []
  return shapes
    .filter((s) => !/<p:ph[^>]*type="(sldNum|dt|ftr)"/.test(s))
    .flatMap((s) => s.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) ?? [])
    .map((p) => [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\s*\/?>|<a:br>/g)].map((m) => (m[1] === undefined ? '\n' : unescape(m[1]))).join(''))
    .flatMap((l) => l.split(/[\n\v]/))
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/** Слайди в порядку показу, приховані й порожні пропускаються. */
export function readPptx(data: Uint8Array): string[] {
  const files = unzipSync(data, { filter: (f) => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/.test(f.name) && f.originalSize < 50_000_000 })
  const text = (n: string): string => (files[n] ? strFromU8(files[n]) : '')
  const rels = new Map([...text('ppt/_rels/presentation.xml.rels').matchAll(/<Relationship\s[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="\/?(?:ppt\/)?([^"]+)"/.exec(m[0])?.[1]]))
  const order = [...text('ppt/presentation.xml').matchAll(/<p:sldId\s[^>]*r:id="([^"]+)"/g)].map((m) => `ppt/${rels.get(m[1])}`)
  const names = order.length ? order : Object.keys(files).filter((n) => n.includes('/slides/')).sort((a, b) => Number(/\d+/.exec(a)) - Number(/\d+/.exec(b)))
  return names.map(text).filter((x) => x && !/<p:sld[^>]*show="0"/.test(x)).map(slideText).filter(Boolean)
}

export function readPresentation(path: string): string[] {
  try {
    return readPptx(readFileSync(path))
  } catch (e) {
    throw new Error(t('pres.damaged', { p0: basename(path, extname(path)) }), { cause: e })
  }
}
