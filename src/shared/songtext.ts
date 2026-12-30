import { normalize } from './text'

const WORDS: [RegExp, string][] = [
  [/^(?:куплет|купл|вірш|стих|verse|couplet)$/, 'Куплет'],
  [/^(?:приспів|пріспів|прспів|припев|рефрен|хор|chorus|refrain|hook)$/, 'Приспів'],
  [/^(?:перед ?приспів|пере приспів|пре ?приспів|пред ?приспів|пред ?припев|pre ?chorus)$/, 'Передприспів'],
  [/^(?:міст|місток|мост)$/, 'Міст'],
  [/^(?:брідж|бридж|брідх|bridge)$/, 'Брідж'],
  [/^(?:вступ|інтро|интро|вступление|intro)$/, 'Вступ'],
  [/^(?:закінчення|кінцівка|кінець|кода|тег|аутро|концовка|ending|outro|coda|tag)$/, 'Закінчення'],
  [/^(?:програш|пройгриш|інструментал|інтерлюдія|проигрыш|instrumental|interlude|solo)$/, 'Програш']
]

interface Mark {
  name: string
  n: string
  /** Текст після мітки в тому самому рядку: «Приспів: Алилуя» */
  rest: string
}

/** «Куплет 1», «2 куплет:», «[Chorus]», «Приспів (2р.)», «Приспів: Алилуя». null: звичайний рядок. */
function mark(line: string): Mark | null {
  const inner = /^\s*[[(]\s*(.+?)\s*[\])]\s*$/.exec(line)?.[1] ?? line.trim()
  const colon = /^([^:]{3,24}):\s*(.*)$/.exec(inner)
  const head = colon ? colon[1] : inner
  const times = /[\s(]*(?:[xх×]\s*\d|\d\s*(?:[xх×]|р(?:ази?|\.)?))[\s).]*$/iu
  const m = /^(\d{1,2})?\s*([\p{L}\s-]+?)\s*(\d{1,2})?$/u.exec(normalizeHead(head.replace(times, '')))
  if (!m) return null
  const name = WORDS.find(([re]) => re.test(m[2]))?.[1]
  return name ? { name, n: m[1] ?? m[3] ?? '', rest: colon?.[2] ?? '' } : null
}
/** Чи це рядок із самою назвою частини пісні: «Приспів», «[Bridge]», «Куплет 2:» */
export const isPartName = (line: string): boolean => mark(line)?.rest === ''

const KNOWN = ['куплет', 'приспів', 'передприспів', 'брідж', 'бридж', 'припев', 'вступ', 'закінчення', 'програш', 'verse', 'chorus', 'bridge', 'intro', 'outro']

/** Скільки літер треба змінити, вставити або прибрати */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/**
 * Назва частини, прочитана з фото з помилкою: «Прислів», «Куплет1», «ІБріджі|» замість «[Брідж]».
 * Дужки розпізнавач читає як «І», «|», «!» чи «1», тоді дозволяємо дві зайві літери. Звичайні слова лишає як є.
 */
export function fixPartName(line: string): string {
  // «[Куплет 1]» → «(Куплет 11»: остання одиниця насправді дужка
  const open = /^[^\p{L}\d]+(\p{L}+) (\d)1$/u.exec(line.trim())
  if (open && isPartName(open[1])) return `${open[1]} ${open[2]}`
  if (isPartName(line)) return line
  const text = line.trim()
  const m = /^((?:[ІI|l]?[^\p{L}\d]+)?)(\p{L}{4,14})[\s|!.:]*(\d{0,2})[іІ]?([^\p{L}\d]*)$/u.exec(text)
  if (!m) return line
  const bracket = m[1] !== '' || /^[ІIЇl]\p{Lu}|[|!)\]}]$/u.test(text)
  const word = m[2].toLowerCase()
  const best = KNOWN.map((k) => [distance(word, k), k] as const).sort((a, b) => a[0] - b[0])[0]
  // Закінчення іншого відмінка («приспіву») не є опискою.
  if (best[0] > (bracket ? 2 : 1) || (!bracket && best[0] > 0 && word.startsWith(best[1]) && !/[іil]$/.test(word))) return line
  const number = bracket ? m[3].replace(/^(\d)1$/, '$1') : m[3]
  return `${best[1][0].toUpperCase()}${best[1].slice(1)}${number ? ` ${number}` : ''}`
}
const normalizeHead = (s: string): string => s.toLowerCase().replace(/[.()[\]]/g, ' ').replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ').trim()

/** Різниця до 3% літер */
function nearlySame(a: string, b: string): boolean {
  const limit = Math.floor(Math.min(a.length, b.length) * 0.03)
  return limit > 0 && Math.abs(a.length - b.length) <= limit && distance(a, b) <= limit
}

/**
 * Повний текст пісні → формат редактора: [Мітка] і порожній рядок між слайдами.
 * Приспів, що повторюється, лишається тільки міткою без тексту: слайди беруться з першого разу.
 */
export function structureSong(raw: string, fromPhoto = false): string {
  const blocks: { name: string; n: string; lines: string[]; marked: boolean }[] = []
  let current: (typeof blocks)[number] | null = null
  for (const line of raw.replace(/^\uFEFF/, '').replace(/\r\n?|\u2028|\v/g, '\n').split('\n')) {
    const text = line.replace(/[ \t\u00A0]+/g, ' ').trim()
    if (!text) {
      // Порожній рядок одразу після мітки нічого не розділяє.
      if (current && (current.lines.length || !current.marked)) current = null
      continue
    }
    const m = mark(text)
    // «1. Перший рядок» на початку блоку: номер куплета.
    const numbered: RegExpExecArray | null = !m && !current ? /^(\d{1,2})[.)]\s*(.*)$/.exec(text) : null
    if (m || numbered) {
      current = { name: m?.name ?? 'Куплет', n: m?.n ?? numbered![1], lines: [], marked: true }
      blocks.push(current)
      const rest = m ? m.rest : numbered![2]
      if (rest) current.lines.push(rest)
      continue
    }
    if (!current) blocks.push((current = { name: '', n: '', lines: [], marked: false }))
    current.lines.push(text)
  }
  if (!blocks.length) return ''
  const full = (b: (typeof blocks)[number]): string => normalize(b.lines.join(' '))
  // З фото той самий приспів щоразу читається трохи інакше: кілька літер різниці не роблять його новим.
  const bodies: string[] = []
  const body = (b: (typeof blocks)[number]): string => {
    const x = full(b)
    if (!fromPhoto) return x
    const known = bodies.find((y) => y === x || nearlySame(x, y))
    if (known === undefined) bodies.push(x)
    return known ?? x
  }
  // Однаковий блок без мітки, який трапляється кілька разів, це приспів.
  for (const b of blocks) if (!b.name && blocks.filter((x) => body(x) === body(b)).length > 1) b.name = 'Приспів'
  const several = blocks.length > 1
  let verse = 0
  const seen = new Map<string, string>()
  const labels = new Map<string, string>()
  return blocks
    .map((b) => {
      const name = b.name || (several ? 'Куплет' : '')
      if (name === 'Куплет') verse = Number(b.n) || verse + 1
      let label = name === 'Куплет' ? `Куплет ${verse}` : [name, b.n].filter(Boolean).join(' ')
      if (!b.lines.length) return `[${label}]`
      const known = seen.get(body(b))
      if (known) return `[${known}]`
      // Та сама мітка з іншим текстом: «Приспів» і «Приспів 2».
      for (let i = 2; label && labels.has(label); i++) label = `${name} ${i}`
      labels.set(label, body(b))
      seen.set(body(b), label)
      return label ? `[${label}]\n${b.lines.join('\n')}` : b.lines.join('\n')
    })
    .join('\n\n')
}

interface SongBlock {
  mark: string
  text: string
}
/** Блоки тексту в редакторі. Мітка на окремому рядку перед блоком без мітки належить йому. */
function blocksOf(text: string): SongBlock[] {
  const out: SongBlock[] = []
  for (const raw of text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const mark = /^\[(.+)\]$/.exec(lines[0])?.[1].trim() ?? ''
    const body = (mark ? lines.slice(1) : lines).join('\n')
    const last = out.at(-1)
    if (!mark && last?.mark && !last.text) last.text = body
    else out.push({ mark, text: body })
  }
  return out
}
const isChorus = (label: string): boolean => /^(приспів|пріспів|припев|chorus|refrain)/i.test(label)
const isVerse = (label: string): boolean => /^(куплет|вірш|стих|verse|\d)/i.test(label)
const isPreChorus = (label: string): boolean => /^(перед|пред|pre)/i.test(label)

/** Із чого можна вибрати приспів: різні блоки пісні. guess: той, що схожий на приспів. */
export function chorusChoices(text: string): { options: string[]; guess: string } {
  const blocks = blocksOf(text).filter((b) => b.text)
  const options = blocks.map((b) => b.text).filter((x, i, all) => all.findIndex((y) => normalize(y) === normalize(x)) === i)
  return { options, guess: blocks.find((b) => isChorus(b.mark))?.text ?? options[1] ?? '' }
}

/**
 * Ставить приспів після кожного куплета. Текст приспіву записано один раз, далі йде сама мітка.
 * chorus: текст блоку, який співають як приспів. Міст, вступ і закінчення лишаються без нього.
 */
export function chorusAfterVerses(text: string, chorus: string): string {
  const same = (x: string): boolean => normalize(x) === normalize(chorus)
  const blocks = blocksOf(text)
  const at = blocks.findIndex((b) => b.text && same(b.text))
  if (at < 0) return text
  const own = isChorus(blocks[at].mark)
  const taken = new Set(blocks.map((b) => b.mark))
  const free = (name: string, from: number): string => {
    let n = from
    while (taken.has(n ? `${name} ${n}` : name)) n = n ? n + 1 : 2
    const label = n ? `${name} ${n}` : name
    taken.add(label)
    return label
  }
  const label = own ? blocks[at].mark : free('Приспів', 0)
  type Part = { label: string; texts: string[] } | 'chorus'
  const parts: Part[] = []
  const chorusTexts = [blocks[at].text]
  let open: string[] | null = null
  blocks.forEach((b, i) => {
    if (i === at || (b.text && same(b.text)) || (own && b.mark === label && !b.text)) {
      parts.push('chorus')
      // Приспів на кілька слайдів: блоки без мітки після нього належать йому.
      open = i === at && own ? chorusTexts : null
    } else if (!b.mark && open) open.push(b.text)
    else {
      const texts = b.text ? [b.text] : []
      parts.push({ label: b.mark || free('Куплет', 1), texts })
      open = b.mark ? texts : null
    }
  })
  const out: Part[] = []
  parts.forEach((p, i) => {
    out.push(p)
    const next = parts[i + 1]
    if (p === 'chorus' || next === 'chorus') return
    const before = parts[i - 1]
    const ready = isVerse(p.label) ? !(next && isPreChorus(next.label)) : isPreChorus(p.label) && before && before !== 'chorus' && isVerse(before.label)
    if (ready) out.push('chorus')
  })
  let written = false
  return out.map((p) => {
    if (p !== 'chorus') return [`[${p.label}]`, p.texts.join('\n\n')].filter(Boolean).join('\n')
    if (written) return `[${label}]`
    written = true
    return `[${label}]\n${chorusTexts.join('\n\n')}`
  }).join('\n\n')
}

/** Три зірочки після останнього рядка: видно, що пісня закінчилася. Уже наявні не повторює. */
export const markEnd = (text: string): string => (/(?:[*＊✱]\s*){3}$/.test(text) ? text : `${text}\n* * *`)

/** Чи схожий вставлений текст на цілу пісню, яку варто розбити самостійно. */
export const looksLikeSong = (raw: string): boolean => raw.split(/\r?\n/).filter((l) => l.trim()).length > 3 && !/^\s*\[.+\]\s*$/m.test(raw)

/** Чи це слайд потрібної частини: chorus або номер куплета. */
export const isPart = (label: string, part: string): boolean =>
  part === 'chorus' ? /^(приспів|припев|chorus)/i.test(label) : /^(?:куплет|verse) (\d+)/i.exec(label)?.[1] === part
