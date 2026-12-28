import { t } from '../../shared/i18n'

interface PdfText {
  str?: string
  hasEOL?: boolean
}
interface PdfLib {
  getDocument(o: { data: Uint8Array }): { promise: Promise<{ numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: PdfText[] }> }> }> }
}

/** Текст кожної сторінки PDF; порожні сторінки пропускаються. */
export async function pdfPages(data: Uint8Array, name: string): Promise<string[]> {
  try {
    const vendor = (file: string): string => new URL(`./vendor/${file}`, location.href).href
    // PDF.js бере обробник звідси. Окремий потік зі сторінки file:// створити не можна, а для тексту він і не потрібен.
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= await import(/* @vite-ignore */ vendor('pdf.worker.min.mjs'))
    const lib = (await import(/* @vite-ignore */ vendor('pdf.min.mjs'))) as PdfLib
    const doc = await lib.getDocument({ data }).promise
    const pages: string[] = []
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent()
      const text = items.map((x) => (x.str ?? '') + (x.hasEOL ? '\n' : '')).join('')
      const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
      if (lines.length) pages.push(lines.join('\n'))
    }
    return pages
  } catch (e) {
    console.warn(e)
    throw new Error(t('pres.damaged', { p0: name }), { cause: e })
  }
}
