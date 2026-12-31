import { bookName } from './bible'
import { normalize } from './text'

/** Місце з Біблії, почуте в живому мовленні. */
export interface Heard {
  book: number
  chapter: number
  from: number | null
  to: number | null
  /** 0..1 */
  confidence: number
  /** Назвали лише книгу, розділ ще невідомий */
  bookOnly?: boolean
}

const CHAPTERS = [
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 151, 31, 12, 8, 66, 52, 5, 48, 14, 14, 4, 9, 1, 4, 7, 3, 3, 3,
  2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22
]

const UNITS: [RegExp, number][] = [
  [/^(один|одна|одне|одного|одному|перш\p{L}*)$/u, 1],
  [/^(два|дві|двох|двом|друг(ий|а|е|ого|ому|ім|у|оі|ій))$/u, 2],
  [/^(три|трьох|трет\p{L}*)$/u, 3],
  [/^(чотири|чотирьох|четверт\p{L}*)$/u, 4],
  [/^пят(ь|и|ий|ого|ому|а|оі|ій|ім|у|е)$/u, 5],
  [/^(шість|шести|шост\p{L}*)$/u, 6],
  [/^(сім|семи|сьом\p{L}*)$/u, 7],
  [/^(вісім|восм\p{L}*)$/u, 8],
  [/^девят(ь|и|ий|ого|ому|а|оі|ій|ім|у|е)$/u, 9]
]
const TEENS: [RegExp, number][] = [
  [/^десят(ь|и|ий|ого|ому|а|оі|ій|ім|у|е)$/u, 10],
  [/^одинадцят\p{L}*$/u, 11],
  [/^дванадцят\p{L}*$/u, 12],
  [/^тринадцят\p{L}*$/u, 13],
  [/^чотирнадцят\p{L}*$/u, 14],
  [/^пятнадцят\p{L}*$/u, 15],
  [/^шіс(т|ь)?надцят\p{L}*$/u, 16],
  [/^сімнадцят\p{L}*$/u, 17],
  [/^вісімнадцят\p{L}*$/u, 18],
  [/^девятнадцят\p{L}*$/u, 19]
]
const TENS: [RegExp, number][] = [
  [/^двадцят\p{L}*$/u, 20],
  [/^тридцят\p{L}*$/u, 30],
  [/^сорок\p{L}*$/u, 40],
  [/^пятдесят\p{L}*$/u, 50],
  [/^шіс(т|ь)?десят\p{L}*$/u, 60],
  [/^сімдесят\p{L}*$/u, 70],
  [/^вісімдесят\p{L}*$/u, 80],
  [/^девяност\p{L}*$/u, 90]
]
const HUNDRED = /^(сто|ста|сот(ий|ого|ому|а|оі|ім))$/u
const find = (list: [RegExp, number][], w: string | undefined): number => (w && list.find(([re]) => re.test(w))?.[1]) || 0

/** «двадцять третій розділ» → «#23 розділ». Число завжди стає окремим словом із «#». */
export function numerals(text: string): string {
  // «3:16–18»: тире між числами означає діапазон, а normalize його викинув би.
  const words = normalize(text.replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1 по ')).split(' ').filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (/^\d+$/.test(w)) {
      out.push(`#${Number(w)}`)
      // «3-й», «16-го»
      if (/^(й|го|му|ій|ий|ого|ому|оі|м|ма|та|те|е|я|а|тя|ша|ше|га|ге)$/u.test(words[i + 1] ?? '') && (words[i + 1] ?? '').length < 4) i++
      continue
    }
    let n = 0
    let j = i
    if (HUNDRED.test(words[j])) {
      n = 100
      j++
    }
    const ten = find(TENS, words[j])
    const teen = find(TEENS, words[j])
    if (ten) {
      n += ten
      j++
      const unit = find(UNITS, words[j])
      if (unit) {
        n += unit
        j++
      }
    } else if (teen) {
      n += teen
      j++
    } else {
      const unit = find(UNITS, words[j])
      if (unit) {
        n += unit
        j++
      }
    }
    if (n) {
      out.push(`#${n}`)
      i = j - 1
    } else out.push(w)
  }
  return joinVerses(out.join(' '))
}

/**
 * «розділ 5, вірші 12, 13 і 14» → «#12 по #14»: вірші поспіль це одне місце, а не кілька.
 * «5 6» без інших слів не чіпаємо: це може бути розділ і вірш.
 */
function joinVerses(text: string): string {
  const joined = text.replace(/#(\d+) вірш\p{L}* (?:і|й|та) #(\d+)(?!\d| (?:розділ|глав|псал))/gu, (m, a, b) => (Number(b) === Number(a) + 1 ? `#${a} по #${b}` : m))
  return joined.replace(/(?<=^| )#\d+(?: (?:(?:і|й|та) )?#\d+)+(?!\d)(?! (?:розділ|глав|псал|послання))/gu, (run, at: number) => {
    const n = [...run.matchAll(/\d+/g)].map((x) => Number(x[0]))
    // Скільки останніх чисел ідуть поспіль
    let first = n.length - 1
    while (first > 0 && n[first] === n[first - 1] + 1) first--
    const verses = /(?:#\d+ (?:розділ|глав)\p{L}*|вірш\p{L}*|стих\p{L}*|#\d+ псал\p{L}*)(?: (?:з|із|від|у|в|і|й|та|читаємо|читаєм))*\s*$/u.test(joined.slice(0, at))
    if (!first && !verses) first = 1
    if (n.length - first < 2) return run
    return [...n.slice(0, first).map((x) => `#${x}`), `#${n[first]} по #${n[n.length - 1]}`].join(' ')
  })
}

/** Основи назв у відмінках. Другий елемент: слово часто вживають не як назву книги. */
const NAMES: [number, string, boolean?][] = [
  [0, 'буття'],
  [1, 'вих(?:ід|оду|оді)', true],
  [2, 'левит\\p{L}*'],
  [3, 'чис(?:ла|ел|лах)', true],
  [4, '(?:повторення закону|повторенні закону|второзаконн\\p{L}*)'],
  [5, '(?:ісус\\p{L}* )?навин\\p{L}*'],
  [6, 'судд(?:і|ів|ях)', true],
  [7, 'рут', true],
  [14, 'ездр\\p{L}*'],
  [15, 'неемі\\p{L}*'],
  [16, '(?:естер|есфір)\\p{L}*'],
  [17, '(?:йов|іов)(?:а|у|і)?', true],
  [18, 'псал(?:ом|ма|мі|му|ми|мів|мах|мом|тир\\p{L}*)'],
  [19, '(?:приповіст|приповідк|притч)\\p{L}*', true],
  [20, '(?:ек+лез\\p{L}*|проповідника)'],
  [21, 'пісн\\p{L}* (?:над )?пісн\\p{L}*'],
  [24, 'плач(?:і|у)? єремі\\p{L}*'],
  [22, 'іса(?:я|і|ю|єю)'],
  [23, 'єремі\\p{L}*'],
  [25, '(?:єзекі|ієзекі)\\p{L}*'],
  [26, 'дани(?:і|і)?л\\p{L}*', true],
  [27, 'осі(?:я|і|ю)'],
  [28, '(?:йоі|іоі)л\\p{L}*'],
  [29, 'амос\\p{L}*'],
  [30, '(?:овді|авді)\\p{L}*'],
  [31, '(?:йон|іон)(?:а|и|і|у)', true],
  [32, 'михе(?:й|я|ю|і)'],
  [33, 'наум\\p{L}*', true],
  [34, '(?:авакум|аввакум)\\p{L}*'],
  [35, 'софоні\\p{L}*'],
  [36, '(?:огі(?:й|я|ю)|агге\\p{L}*)'],
  [37, 'захарі\\p{L}*', true],
  [38, 'малахі\\p{L}*'],
  [39, '(?:матві|матфе|матте|мате)\\p{L}*', true],
  [40, 'марк(?:а|о|у|ові)', true],
  [41, 'лук(?:а|и|у|ою)', true],
  [42, '(?:(?:іван|йоан|іоан+)(?:а|у|і|ом)?|джон(?:а|у|і)?)', true],
  [43, 'ді(?:і|я|ях|янь|яння|яннях)(?: (?:святих )?апостол\\p{L}*)?', true],
  [44, 'римлян\\p{L}*'],
  [47, 'галат\\p{L}*'],
  [48, '(?:ефес|єфес)\\p{L}*'],
  [49, 'филип(?:ян|іян|пян)\\p{L}*'],
  [50, 'колос\\p{L}*'],
  [55, 'тит(?:а|у)', true],
  [56, 'филимон\\p{L}*', true],
  [57, 'євреі?в'],
  [57, 'євреям'],
  [58, 'яков(?:а|у)', true],
  [64, 'юди', true],
  [65, '(?:обявленн|одкровенн|апокаліпсис)\\p{L}*']
]
const NUMBERED: [number, string][] = [
  [8, 'самуіл\\p{L}*'],
  [10, 'цар(?:ів|ств|ства)'],
  [12, '(?:хронік|хроніки|параліпоменон\\p{L}*|літопис\\p{L}*)'],
  [45, 'кор(?:и|і)н(?:т|ф)\\p{L}*'],
  [51, '(?:солун|фесалон)\\p{L}*'],
  [53, 'тимофі\\p{L}*'],
  [59, 'петр\\p{L}*'],
  [61, '(?:іван|йоан|іоан+)(?:а|у)?']
]

const FILL = '(?:книг\\p{L}*|послання|посланні|євангелі\\p{L}*|апостола|святого|пророка|павла|соборн\\p{L}*|від|до|в|у|з|із|де|там|і|й|та|це|читаємо|читаєм|написано|сказано)'
const CH = '(?:розділ\\p{L}*|глав\\p{L}*|chapter)'
const VS = '(?:вірш\\p{L}*|стих\\p{L}*|verses?)'
const RANGE = '(?: (?:по|до|та|і|й|вірш\\p{L}* по|вірш\\p{L}* до) #(\\d+)(?!\\d| (?:#|розділ|глав|псал|послання)))?'

const LEAD = '(?:євангелі\\p{L}*|послання|посланні|книг[аиуі]|відкри(?:ймо|ваймо|йте|вайте|ваємо|ємо)|прочита(?:ймо|ємо))'

type Build = (m: RegExpExecArray) => { chapter: number; from: number | null; to: number | null; sure: boolean } | null
const num = (s: string | undefined): number | null => (s ? Number(s) : null)

/** Що може стояти після назви книги. */
const AFTER: [string, Build][] = [
  [
    `(?: ${FILL}){0,3} (?:${CH} #(\\d+)|#(\\d+)( ${CH})?)(?: ${FILL}){0,3}(?: (${VS})(?: ${FILL}){0,2})? #(\\d+)${RANGE}( ${VS})?`,
    (m) => ({ chapter: Number(m[1] ?? m[2]), from: num(m[5]), to: num(m[6]) ?? num(m[5]), sure: !!(m[1] || m[3] || m[4] || m[7]) })
  ],
  [
    `(?: ${FILL}){0,3} (?:${CH} #(\\d+)|#(\\d+)( ${CH})?)(?! ${VS})`,
    (m) => ({ chapter: Number(m[1] ?? m[2]), from: null, to: null, sure: !!(m[1] || m[3]) })
  ]
]

interface Rule {
  /** Дешева перевірка: чи є в тексті назва книги. Складні вирази рушій компілює довго, тому лише за потреби. */
  gate?: RegExp
  /** Поступається будь-якому точнішому збігу */
  weak?: boolean
  re: RegExp
  build: (m: RegExpExecArray, last: Heard | null) => Heard | null
}

const flags = 'gu'
const B = '(?<![\\p{L}#\\d])'
const E = '(?![\\p{L}\\d])'

const RULES: Rule[] = []
const addBook = (pattern: string, book: (m: RegExpExecArray) => number, groups: number, vague: boolean, penalty = 0): void => {
  const gate = new RegExp(` ${pattern.replace(/^#\(\[1-3\]\).*\{0,6\} /, '')}`, 'u')
  for (const [after, build] of AFTER) {
    RULES.push({
      gate,
      re: new RegExp(`${B}${pattern}${after}${E}`, flags),
      build: (m) => {
        const r = build(m.slice(groups) as unknown as RegExpExecArray)
        if (!r) return null
        const verse = r.from !== null
        // «Іван три рази…»: ім'я з одним числом без слова «розділ» не є посиланням.
        if (vague && !verse && !r.sure) return null
        const confidence = (r.sure ? 0.97 : verse ? 0.85 : 0.6) - penalty
        return { book: book(m), chapter: r.chapter, from: r.from, to: r.to, confidence }
      }
    })
  }
  // Сама назва книги: лише після слова, яке показує, що йдеться про книгу, а не про людину.
  RULES.push({
    gate,
    weak: true,
    re: new RegExp(`${B}${LEAD}(?: ${FILL}){0,3} ${pattern}${E}`, flags),
    build: (m) => ({ book: book(m.slice(0) as unknown as RegExpExecArray), chapter: 1, from: null, to: null, confidence: 0.5, bookOnly: true })
  })
  // «шістнадцятий вірш третього розділу Євангелія від Івана»
  RULES.push({
    gate,
    re: new RegExp(`${B}#(\\d+)${RANGE} ${VS}(?: ${FILL}){0,2} #(\\d+) ${CH}(?: ${FILL}){0,4} ${pattern}${E}`, flags),
    build: (m) => ({
      book: book(m.slice(3) as unknown as RegExpExecArray), chapter: Number(m[3]), from: Number(m[1]), to: Number(m[2] ?? m[1]), confidence: 0.95 - penalty
    })
  })
}
for (const [book, stem] of NUMBERED) {
  addBook(`#([1-3])(?: ${FILL}){0,6} ${stem}`, (m) => book + Number(m[1]) - 1, 1, false)
}
for (const [book, stem, vague] of NAMES) addBook(stem, () => book, 0, !!vague)
// Англійські назви латиницею: сервіс інколи так записує цитату англійською.
for (let i = 0; i < 66; i++) {
  const m = /^(?:(\d) )?(.+)$/.exec(normalize(bookName(i, 'en')))!
  addBook(m[1] ? `#${m[1]} ${m[2]}` : m[2], () => i, 0, true)
}
// «до коринтян тринадцятий розділ» без номера послання: можливе перше.
for (const [book, stem] of NUMBERED.filter(([b]) => [45, 51, 53, 59].includes(b))) addBook(`(?:до|послання|послання апостола) ${stem}`, () => book, 0, false, 0.4)

// «двадцять третій псалом, перший вірш»
RULES.push({
  re: new RegExp(`${B}#(\\d+) псал(?:ом|ма|мі|му)(?:(?: ${FILL}){0,3}(?: ${VS}(?: ${FILL}){0,2})? #(\\d+)${RANGE}(?: ${VS})?)?${E}`, flags),
  build: (m) => ({ book: 18, chapter: Number(m[1]), from: num(m[2]), to: num(m[3]) ?? num(m[2]), confidence: 0.95 })
})
// Без назви книги: продовження попереднього місця.
RULES.push({
  re: new RegExp(`${B}(?:${CH} #(\\d+)|#(\\d+) ${CH})(?:(?: ${FILL}){0,3}(?: ${VS}(?: ${FILL}){0,2})? #(\\d+)${RANGE}(?: ${VS})?)?${E}`, flags),
  build: (m, last) =>
    last && { book: last.book, chapter: Number(m[1] ?? m[2]), from: num(m[3]), to: num(m[4]) ?? num(m[3]), confidence: 0.85 }
})
RULES.push({
  re: new RegExp(`${B}(?:${VS}(?: ${FILL}){0,2} #(\\d+)${RANGE}|(?:${FILL} )?#(\\d+)${RANGE} ${VS})${E}`, flags),
  build: (m, last) => !last || last.bookOnly ? null : { ...last, from: Number(m[1] ?? m[3]), to: Number(m[2] ?? m[4] ?? m[1] ?? m[3]), confidence: 0.85 }
})
RULES.push({
  re: new RegExp(`${B}(наступн|попередн)\\p{L}* ${VS}${E}`, flags),
  build: (m, last) => {
    if (!last?.from) return null
    const v = m[1] === 'наступн' ? (last.to ?? last.from) + 1 : last.from - 1
    return v < 1 ? null : { ...last, from: v, to: v, confidence: 0.85 }
  }
})

const WORTH = new RegExp(`наступн|попередн|${B}${LEAD}${E}`, 'u')

/** «16 і 18» це два окремі вірші, «16 і 17» та «16 по 18»: діапазон. «З 16 по 5» обмежуємо першим віршем. */
function places(h: Heard, matched: string): Heard[] {
  if (h.from === null || h.to === null || h.to === h.from) return [h]
  if (h.to < h.from) return [{ ...h, to: h.from }]
  if (h.to > h.from + 1 && new RegExp(` (?:та|і|й) #${h.to}(?!\\d)`, 'u').test(matched)) return [{ ...h, to: h.from }, { ...h, from: h.to }]
  return [h]
}

const valid = (h: Heard): boolean =>
  h.chapter >= 1 && h.chapter <= CHAPTERS[h.book] && (h.from === null || (h.from >= 1 && h.from <= 176 && h.to! >= 1 && h.to! <= 176))

/** Слухає послідовні фрази й повертає нові місця. Пам'ятає контекст: «Івана, третій розділ» … «шістнадцятий вірш». */
export class ReferenceListener {
  private tail: string[] = []
  private last: Heard | null = null

  /** Місце, яке оператор відкрив сам: «сімнадцятий вірш» далі рахуватиметься від нього. */
  setContext(book: number, chapter: number, verse: number | null): void {
    this.last = { book, chapter, from: verse, to: verse, confidence: 1 }
  }

  reset(): void {
    this.tail = []
  }

  /** Де зараз читають: назване місце або відкритий оператором розділ. */
  place(): { book: number; chapter: number | null } | undefined {
    return this.last ? { book: this.last.book, chapter: this.last.bookOnly ? null : this.last.chapter } : undefined
  }

  push(phrase: string): Heard[] {
    const fresh = phrase.trim()
    if (!fresh) return []
    // Рахуємо числівники разом із хвостом: «двадцять» і «третій» могли прийти окремо.
    const before = numerals(this.tail.join(' '))
    const text = numerals([...this.tail, fresh].join(' '))
    this.tail = [...this.tail, ...fresh.split(/\s+/)].slice(-18)
    let common = 0
    while (common < before.length && before[common] === text[common]) common++

    const found: Heard[] = []
    let last = this.last
    // Довші правила стоять раніше: перекриті ними збіги відкидаємо.
    const taken: [number, number][] = []
    if (!text.includes('#') && !WORTH.test(text)) return []
    const padded = ` ${text}`
    const matches = RULES.filter((r) => !r.gate || r.gate.test(padded)).flatMap((r, rule) => [...text.matchAll(r.re)].map((m) => ({ m: m as RegExpExecArray, r, rule })))
      .map((x) => ({ ...x, start: x.m.index, end: x.m.index + x.m[0].length }))
      .sort((a, b) => Number(!!a.r.weak) - Number(!!b.r.weak) || b.end - b.start - (a.end - a.start) || a.rule - b.rule)
    const chosen: typeof matches = []
    for (const x of matches) {
      if (taken.some(([s, e]) => x.start < e && x.end > s)) continue
      // Правила без назви книги перевіримо пізніше, коли відомий контекст.
      const trial = x.r.build(x.m, last ?? { book: 0, chapter: 1, from: 1, to: 1, confidence: 0 })
      if (!trial || !valid(trial)) continue
      taken.push([x.start, x.end])
      chosen.push(x)
    }
    for (const x of chosen.sort((a, b) => a.start - b.start)) {
      const isNew = x.end > common
      if (!isNew) continue
      const heard = x.r.build(x.m, last)
      if (!heard || !valid(heard)) continue
      const list = places(heard, x.m[0])
      last = list[list.length - 1]
      found.push(...list)
    }
    this.last = last
    return found
  }

  /** Розбирає проміжний текст, не запам'ятовуючи його: він ще може змінитися. */
  peek(phrase: string): Heard[] {
    const { tail, last } = this
    const found = this.push(phrase)
    this.tail = tail
    this.last = last
    return found
  }
}

/** Як переклади називають у проповіді: «у Огієнка», «в перекладі Турконяка». Ключі з каталогу. */
const SPOKEN_NAMES: [RegExp, string[]][] = [
  [/(?:^| )огі[єе]нк(?:а|о|ом|ові|у)(?= |$)/u, ['ohienko']],
  [/(?:^| )т[уо]рк[оа]ня[кц]\p{L}*(?= |$)/u, ['turkoniak2022', 'turkoniak2020', 'turkoniak']],
  [/(?:^| )куліш(?:а|ем|еві|у)?(?= |$)/u, ['kulish']],
  [/(?:^| )хоменк(?:а|о|ом|ові|у)(?= |$)/u, ['khomenko']],
  [/(?:^| )г[иі]ж(?:а|и|і|у|ою)(?= |$)/u, ['hyzha']],
  [/(?:^| )деркач(?:а|ем|еві|у)?(?= |$)/u, ['derkach']],
  [/(?:^| )син[оа]дальн\p{L}*(?= |$)/u, ['synodal', 'rst']],
  [/(?:^| )сучасн\p{L}* переклад\p{L}*(?= |$)/u, ['cuv', 'modern']],
  [/(?:^| )(?:король якова|короля якова|кінг джеймс\p{L}*|king james)(?= |$)/u, ['kjv']]
]

/** Переклад, який назвав проповідник, серед установлених. null: не назвав або такого немає. */
export function namedTranslation(phrase: string, installed: { id: string; key?: string }[]): string | null {
  const p = normalize(phrase)
  let best: { at: number; id: string } | null = null
  for (const [re, keys] of SPOKEN_NAMES) {
    const m = re.exec(p)
    if (!m || (best && best.at > m.index)) continue
    const id = keys.flatMap((k) => installed.find((x) => x.key === k)?.id ?? [])[0]
    if (id) best = { at: m.index, id }
  }
  return best?.id ?? null
}

export type VoiceCommand = 'next' | 'prev' | 'black' | 'clear' | 'clearAll'

/** Лише окрема коротка фраза: «наступний слайд» посеред речення проповіді не є командою. */
export function voiceCommand(phrase: string): VoiceCommand | null {
  const p = normalize(phrase)
  if (/^(наступн(ий|а) (слайд|куплет|вірш)|next (slide|verse))$/.test(p)) return 'next'
  if (/^(попередн(ій|я) (слайд|куплет|вірш)|previous (slide|verse))$/.test(p)) return 'prev'
  if (/^(чорний екран|show blank)$/.test(p)) return 'black'
  if (/^(прибери|прибрати|очисти) (текст|екран)$/.test(p)) return 'clear'
  if (/^(прибери|прибрати|очисти) все|^kill live$/.test(p)) return 'clearAll'
  return null
}
