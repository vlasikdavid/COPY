import { readFileSync } from 'node:fs'
import { extname, posix } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { t } from '../../shared/i18n'

export interface SlideTexts {
  slides: string[]
  /** Сторінки без тексту */
  empty: number
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s: string): string =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITIES[name] ?? all)))

/** Порожні рядки всередині слайда прибираємо: у редакторі пісні вони означають наступний слайд. */
const collect = (pages: string[][]): SlideTexts => {
  const slides = pages.map((lines) => lines.map((l) => l.replace(/[ \t\u00A0]+/g, ' ').trim()).filter(Boolean).join('\n'))
  return { slides: slides.filter(Boolean), empty: slides.filter((s) => !s).length }
}

/** Текст слайда PowerPoint: абзац стає рядком, розрив рядка теж. Номер слайда й дату пропускаємо. */
function slideLines(xml: string): string[] {
  const shapes = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '').split(/(?=<p:sp>|<p:sp |<p:graphicFrame)/)
  return shapes
    .filter((s) => !/<p:ph\b[^>]*type="(?:sldNum|dt|ftr)"/.test(s))
    .flatMap((s) => [...s.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p [^>]*?[^/]>([\s\S]*?)<\/a:p>/g)])
    .flatMap((m) =>
      [...(m[1] ?? m[2]).matchAll(/<a:t(?: [^>]*)?>([^<]*)<\/a:t>|<a:br\b/g)].map((x) => (x[1] === undefined ? '\n' : decode(x[1]))).join('').split(/[\n\v]/)
    )
}

export function readPptx(data: Uint8Array): SlideTexts {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(data, { filter: (f) => /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/slide\d+\.xml)$/.test(f.name) && f.originalSize < 50_000_000 })
  } catch {
    throw new Error(t('app.theFileIsDamaged'))
  }
  const main = files['ppt/presentation.xml']
  const rels = files['ppt/_rels/presentation.xml.rels']
  if (!main || !rels) throw new Error(t('pres.notPptx'))
  // Порядок показу задає presentation.xml, а не номери файлів.
  const target = new Map<string, string>()
  for (const m of strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
    const to = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && to) target.set(id, to.startsWith('/') ? to.slice(1) : posix.normalize(`ppt/${to}`))
  }
  const pages = [...strFromU8(main).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].flatMap((m) => {
    const file = files[target.get(m[1]) ?? '']
    return file ? [slideLines(strFromU8(file))] : []
  })
  return collect(pages)
}

export async function readPdf(data: Uint8Array): Promise<SlideTexts> {
  // pdf.js під час завантаження створює DOMMatrix, якого в Node немає. Для тексту самі матриці не потрібні.
  const g = globalThis as Record<string, unknown>
  g.DOMMatrix ??= class {}
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs' as string)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(data), useSystemFonts: false, disableFontFace: true, isEvalSupported: false, verbosity: 0 } as Parameters<typeof getDocument>[0])
  let doc
  try {
    doc = await task.promise
  } catch (e) {
    throw new Error(e instanceof Error && e.name === 'PasswordException' ? t('pres.password') : t('app.theFileIsDamaged'), { cause: e })
  }
  try {
    const pages: string[][] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent()
      const lines: string[] = []
      let y: number | null = null
      let end = 0
      for (const i of items) {
        if (!('str' in i)) continue
        const [, , , h, x, at] = i.transform as number[]
        const size = Math.abs(h) || i.height || 1
        if (y === null || Math.abs(at - y) > size * 0.5) lines.push(i.str)
        else lines[lines.length - 1] += (x - end > size * 0.15 && !/\s$/.test(lines[lines.length - 1]) && !/^\s/.test(i.str) ? ' ' : '') + i.str
        if (i.str) {
          y = at
          end = x + i.width
        }
      }
      pages.push(lines)
    }
    return collect(pages)
  } finally {
    await task.destroy()
  }
}

export async function readPresentation(path: string): Promise<SlideTexts> {
  const ext = extname(path).toLowerCase()
  const data = readFileSync(path)
  if (ext === '.pptx') return readPptx(data)
  if (ext === '.pdf') return readPdf(data)
  throw new Error(t('app.unsupportedFormat', { p0: ext }))
}
