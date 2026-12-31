import { REPEAT_MS } from './detect'
import type { Heard } from './spoken'
import type { QuoteMatch } from './types'

export interface Detection {
  id: string
  /** reference: місце назвали («точно»); quote: прочитали текст («ймовірно») */
  kind: 'reference' | 'quote'
  book: number
  chapter: number
  from: number | null
  to: number | null
  confidence: number
  bookOnly?: boolean
  /** Яким перекладом показати. Для названого місця: лише якщо переклад теж назвали, інакше діє основний */
  translation?: string
  short: string
  /** Переклади, де знайдено цитату */
  found: string[]
  text: string
  at: number
  /** З проміжного тексту: ще може змінитися */
  provisional: boolean
  /** Підказав ШІ за змістом */
  ai?: boolean
}

const MAX = 12
const refKey = (d: Pick<Heard, 'book' | 'chapter' | 'from' | 'to'>, translation = ''): string => `${translation}:${d.book}:${d.chapter}:${d.from}:${d.to}`

/** Список пропозицій: без повторів протягом REPEAT_MS, з уточненням місць і об'єднанням віршів поспіль. */
export class DetectionBoard {
  items: Detection[] = []
  private refs = new Map<string, number>()
  private verses = new Map<string, number>()
  private n = 0

  private fresh(map: Map<string, number>, key: string, now: number): boolean {
    return now - (map.get(key) ?? -Infinity) >= REPEAT_MS
  }
  private mark(d: Pick<Detection, 'book' | 'chapter' | 'from' | 'to'>, now: number): void {
    if (d.from === null) return
    for (let v = d.from; v <= (d.to ?? d.from); v++) this.verses.set(`${d.book}:${d.chapter}:${v}`, now)
  }
  private put(d: Detection): void {
    this.items = [d, ...this.items.filter((x) => x.id !== d.id)].slice(0, MAX)
  }

  /** new: з'явилося; confirmed: остаточний текст підтвердив проміжну пропозицію; repeat: уже було */
  addReference(h: Heard, info: { text: string; short: string; translation?: string }, now: number, provisional = false): { status: 'new' | 'confirmed' | 'repeat'; item: Detection | null } {
    const key = refKey(h, info.translation)
    if (!this.fresh(this.refs, key, now)) {
      const same = this.items.find((x) => x.kind === 'reference' && x.provisional && refKey(x, x.translation) === key)
      if (!same || provisional) return { status: 'repeat', item: null }
      const item = { ...same, provisional: false, confidence: Math.max(same.confidence, h.confidence) }
      this.items = this.items.map((x) => (x === same ? item : x))
      return { status: 'confirmed', item }
    }
    this.refs.set(key, now)
    this.mark(h, now)
    // «Івана 3» → «Івана 3:16»: уточнення замінює попередню картку. Так само назване місце замінює здогад за цитатою.
    // Сама назва книги замінюється будь-яким точнішим місцем у ній.
    this.items = this.items.filter((x) => !(x.bookOnly && x.book === h.book) && !(x.book === h.book && x.chapter === h.chapter && (x.from === null || (x.from === h.from && (x.kind === 'quote' || x.to! <= h.to!)))))
    const item: Detection = { id: String(++this.n), kind: 'reference', ...h, ...info, found: info.short ? [info.short] : [], at: now, provisional }
    this.put(item)
    return { status: 'new', item }
  }

  /** Повертає true, якщо список змінився. */
  addQuotes(list: QuoteMatch[], now: number): boolean {
    let changed = false
    for (const q of list) {
      const all = Array.from({ length: q.to - q.from + 1 }, (_, i) => `${q.book}:${q.chapter}:${q.from + i}`)
      if (all.every((k) => !this.fresh(this.verses, k, now))) continue
      // Читають далі: наступний вірш продовжує картку, а не стає окремою.
      const near = this.items.find(
        (x) => x.kind === 'quote' && x.translation === q.translation && x.book === q.book && x.chapter === q.chapter && now - x.at < REPEAT_MS && q.from <= x.to! + 1 && q.to >= x.from! - 1
      )
      const item: Detection = near
        ? { ...near, from: Math.min(near.from!, q.from), to: Math.max(near.to!, q.to), found: [...new Set([...near.found, ...q.found])], confidence: Math.max(near.confidence, q.score), at: now, text: '' }
        : { id: String(++this.n), kind: 'quote', book: q.book, chapter: q.chapter, from: q.from, to: q.to, confidence: q.score, translation: q.translation, short: q.short, found: q.found, text: q.text, at: now, provisional: false, ai: q.ai }
      this.mark(item, now)
      this.put(item)
      changed = true
    }
    return changed
  }

  /** Остаточний текст не підтвердив проміжних пропозицій: прибираємо їх і дозволяємо з'явитися знову. */
  dropProvisional(): void {
    for (const x of this.items) if (x.provisional) this.refs.delete(refKey(x, x.translation))
    this.items = this.items.filter((x) => !x.provisional)
  }

  /** Прибирає те, що з'явилося давніше за ms. Назване знову потім з'явиться знову. */
  expire(now: number, ms: number): boolean {
    const old = this.items.filter((x) => now - x.at >= ms)
    for (const x of old) {
      this.refs.delete(refKey(x, x.translation))
      if (x.from !== null) for (let v = x.from; v <= (x.to ?? x.from); v++) this.verses.delete(`${x.book}:${x.chapter}:${v}`)
    }
    if (old.length) this.items = this.items.filter((x) => !old.includes(x))
    return old.length > 0
  }

  setText(id: string, text: string): void {
    this.items = this.items.map((x) => (x.id === id ? { ...x, text } : x))
  }

  /** Відхилене не повертається, доки не мине REPEAT_MS. */
  dismiss(id: string): void {
    this.items = this.items.filter((x) => x.id !== id)
  }
}
