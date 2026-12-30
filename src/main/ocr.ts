import type { Worker } from 'tesseract.js'
import { mergeReadings, songFromLines, type OcrLine } from '../shared/ocr'

const IDLE_MS = 60_000
/** Нижче цього текст, імовірно, не український: беремо англійське прочитання цілком. */
const POOR = 75

/** Розпізнає текст на зображенні на цьому комп'ютері: мовні дані лежать у програмі, інтернет не потрібен. */
export class Ocr {
  private workers = new Map<string, Promise<Worker>>()
  private idle: NodeJS.Timeout | undefined

  constructor(private data: string) {}

  private worker(lang: string): Promise<Worker> {
    let w = this.workers.get(lang)
    if (!w) {
      // Завантажується лише тоді, коли справді потрібно.
      w = import('tesseract.js').then((m) => (m.createWorker ?? m.default.createWorker)(lang, 1, { langPath: this.data, cacheMethod: 'none', errorHandler: (e: unknown) => console.error('OCR:', e) }))
      w.catch(() => this.workers.delete(lang))
      this.workers.set(lang, w)
    }
    return w
  }

  private async lines(lang: string, image: Buffer): Promise<{ confidence: number; lines: OcrLine[] }> {
    const { data } = await (await this.worker(lang)).recognize(image, {}, { text: true, blocks: true })
    const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.map((l) => ({ text: l.text, confidence: l.confidence, top: l.bbox.y0, bottom: l.bbox.y1 }))))
    return { confidence: data.confidence, lines }
  }

  async read(image: Uint8Array): Promise<{ title: string; text: string }> {
    clearTimeout(this.idle)
    try {
      const buffer = Buffer.from(image)
      const [uk, en] = await Promise.all([this.lines('ukr', buffer), this.lines('eng', buffer)])
      return songFromLines(uk.confidence < POOR && en.confidence > uk.confidence ? en.lines : mergeReadings(uk.lines, en.lines))
    } finally {
      this.idle = setTimeout(() => void this.close(), IDLE_MS)
    }
  }

  async close(): Promise<void> {
    clearTimeout(this.idle)
    const list = [...this.workers.values()]
    this.workers.clear()
    for (const w of list) await w.then((x) => x.terminate()).catch(() => {})
  }
}
