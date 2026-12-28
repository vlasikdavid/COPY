import type { Key } from './i18n'

/** Дії, яким можна призначити клавіші. Порядок такий самий, як у налаштуваннях. */
export const ACTIONS = [
  { id: 'show', group: 'show', label: 'keys.showSelected', keys: ['F5'] },
  { id: 'next', group: 'show', label: 'keys.next', keys: ['ArrowRight', 'Space', 'PageDown'] },
  { id: 'prev', group: 'show', label: 'keys.prev', keys: ['ArrowLeft', 'PageUp'] },
  { id: 'selectNext', group: 'show', label: 'keys.selectNext', keys: ['ArrowDown'] },
  { id: 'selectPrev', group: 'show', label: 'keys.selectPrev', keys: ['ArrowUp'] },
  { id: 'planNext', group: 'show', label: 'keys.planNext', keys: ['Shift+ArrowRight'] },
  { id: 'planPrev', group: 'show', label: 'keys.planPrev', keys: ['Shift+ArrowLeft'] },
  { id: 'first', group: 'show', label: 'keys.first', keys: ['Home'] },
  { id: 'last', group: 'show', label: 'keys.last', keys: ['End'] },
  { id: 'clear', group: 'show', label: 'keys.clear', keys: ['KeyC', 'F2'] },
  { id: 'clearAll', group: 'show', label: 'keys.clearAll', keys: ['F1'] },
  { id: 'black', group: 'show', label: 'keys.black', keys: ['KeyB'] },
  { id: 'blackout', group: 'show', label: 'keys.blackout', keys: ['Mod+Shift+KeyB'] },
  { id: 'search', group: 'open', label: 'keys.search', keys: ['F3', 'Mod+KeyK'] },
  { id: 'findBible', group: 'open', label: 'keys.findBible', keys: ['F4'] },
  { id: 'findSong', group: 'open', label: 'keys.findSong', keys: ['F6'] },
  { id: 'findLine', group: 'open', label: 'keys.findLine', keys: ['F7'] },
  { id: 'plan', group: 'open', label: 'main.plan', keys: ['Mod+Digit1'] },
  { id: 'songs', group: 'open', label: 'main.songs', keys: ['Mod+Digit2'] },
  { id: 'bible', group: 'open', label: 'main.bible', keys: ['Mod+Digit3'] },
  { id: 'decks', group: 'open', label: 'main.slides', keys: ['Mod+Digit4'] },
  { id: 'media', group: 'open', label: 'main.media', keys: ['Mod+Digit5'] },
  { id: 'themes', group: 'open', label: 'main.themes', keys: ['Mod+Digit6'] },
  { id: 'timer', group: 'open', label: 'main.timer', keys: ['Mod+Digit7'] },
  { id: 'outputs', group: 'open', label: 'main.screens', keys: ['Mod+Digit8'] },
  { id: 'lines', group: 'open', label: 'keys.lines', keys: ['KeyV'] },
  { id: 'addToPlan', group: 'open', label: 'main.addToPlan', keys: ['KeyP'] },
  { id: 'settings', group: 'open', label: 'main.settings', keys: ['Mod+Comma'] },
  { id: 'listen', group: 'live', label: 'keys.listen', keys: ['KeyL'] },
  { id: 'record', group: 'live', label: 'keys.record', keys: ['Shift+KeyR'] },
  { id: 'showHeard', group: 'live', label: 'keys.showHeard', keys: ['KeyH'] },
  { id: 'timerToggle', group: 'live', label: 'keys.timerToggle', keys: ['KeyT'] },
  { id: 'timerShow', group: 'live', label: 'keys.timerShow', keys: ['Shift+KeyT'] },
  { id: 'alert', group: 'live', label: 'keys.alert', keys: ['KeyM'] },
  { id: 'alertClear', group: 'live', label: 'keys.alertClear', keys: ['Shift+KeyM'] }
] as const satisfies readonly { id: string; group: 'show' | 'open' | 'live'; label: Key; keys: readonly string[] }[]

export type ActionId = (typeof ACTIONS)[number]['id']
/**
 * Дії оператора і власні цілі: «theme:id», «song:id», «plan:id», «deck:id», «media:id», «alert:текст»,
 * «timer:хвилини», «part:chorus», «part:2». Власні цілі живуть лише тут, без типових клавіш.
 */
export type KeyMap = Record<string, string[] | undefined>
export const TARGETS = ['theme', 'part', 'plan', 'song', 'deck', 'media', 'timer', 'alert'] as const
export type TargetKind = (typeof TARGETS)[number]

const defaults = (id: string): readonly string[] => ACTIONS.find((a) => a.id === id)?.keys ?? []
const ids = (custom: KeyMap): string[] => [...ACTIONS.map((a) => a.id), ...customTargets(custom)]
export const isTarget = (id: string): boolean => TARGETS.some((k) => id.startsWith(`${k}:`))
export const customTargets = (custom: KeyMap): string[] => Object.keys(custom).filter(isTarget)
export const keysOf = (custom: KeyMap, id: string): readonly string[] => custom[id] ?? defaults(id)

/** Призначене користувачем важливіше: нова версія могла додати дію з такою самою типовою клавішею. */
export const actionFor = (custom: KeyMap, combo: string): string | null => {
  const all = ids(custom).filter((id) => keysOf(custom, id).includes(combo))
  return all.find((id) => custom[id]) ?? all[0] ?? null
}

/** Перевіряє файл із клавішами: невідомі дії та неможливі поєднання пропускаються. null: це не файл клавіш. */
export function parseKeyFile(raw: unknown): KeyMap | null {
  const keys = (raw as { svitloKeys?: unknown })?.svitloKeys
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) return null
  const known = new Set<string>(ACTIONS.map((a) => a.id))
  const used = new Set<string>()
  const out: KeyMap = {}
  for (const [id, list] of Object.entries(keys)) {
    if ((!known.has(id) && !isTarget(id)) || !Array.isArray(list)) continue
    out[id] = list.filter((c): c is string => typeof c === 'string' && /^(?:(?:Mod|Alt|Shift)\+)*[A-Za-z0-9]+$/.test(c) && !isReserved(c) && !used.has(c) && !!used.add(c))
  }
  // Типова клавіша дії, якої у файлі немає, могла дістатися іншій дії.
  for (const id of known) if (!out[id] && defaults(id).some((c) => used.has(c))) out[id] = defaults(id).filter((c) => !used.has(c))
  return out
}

interface KeyLike {
  code: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** Поєднання за фізичною клавішею: не залежить від української чи англійської розкладки. null: натиснуто лише модифікатор. */
export function comboOf(e: KeyLike): string | null {
  if (!e.code || /^(Control|Meta|Alt|Shift|CapsLock|Fn)/.test(e.code)) return null
  return [(e.ctrlKey || e.metaKey) && 'Mod', e.altKey && 'Alt', e.shiftKey && 'Shift', e.code].filter(Boolean).join('+')
}

/** Без Ctrl/⌘/Alt клавіша друкує символ: у полях вводу такі скорочення мовчать. */
export const isTyping = (combo: string): boolean => !/^(Mod|Alt)\+|^(Shift\+)?F\d+$/.test(combo)

/** Потрібні самій системі або діалогам: призначити їх не можна. */
export const isReserved = (combo: string): boolean =>
  /(^|\+)(Tab|Enter|NumpadEnter|Escape)$/.test(combo) || /^Mod\+Key[ACVXZQWR]$/.test(combo) || /^Alt\+Arrow(Up|Down)$/.test(combo) || combo === 'Alt+F4'

/** Призначає поєднання дії та забирає його в іншої. Повертає нову карту і дію, яка його втратила. */
export function assign(custom: KeyMap, id: string, combo: string): { map: KeyMap; taken: string | null } {
  const owner = actionFor(custom, combo)
  if (owner === id) return { map: custom, taken: null }
  const map: KeyMap = { ...custom, [id]: [...keysOf(custom, id), combo] }
  if (owner) map[owner] = keysOf(custom, owner).filter((k) => k !== combo)
  return { map, taken: owner }
}

export function unassign(custom: KeyMap, id: string, combo: string): KeyMap {
  return { ...custom, [id]: keysOf(custom, id).filter((k) => k !== combo) }
}

/** Повертає типові клавіші однієї дії, забираючи їх в інших. */
export function resetAction(custom: KeyMap, id: ActionId): KeyMap {
  let map: KeyMap = { ...custom, [id]: [] }
  for (const k of defaults(id)) map = assign(map, id, k).map
  return map
}

const NAMES: Record<string, string> = {
  ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', PageDown: 'PgDn', PageUp: 'PgUp', Comma: ',', Period: '.', Slash: '/',
  Backslash: '\\', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`', Delete: 'Del'
}
export function formatCombo(combo: string, mac: boolean, space: string): string {
  const parts = combo.split('+').map((p) => {
    if (p === 'Mod') return mac ? '⌘' : 'Ctrl'
    if (p === 'Alt') return mac ? '⌥' : 'Alt'
    if (p === 'Shift') return mac ? '⇧' : 'Shift'
    if (p === 'Space') return space
    return NAMES[p] ?? p.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')
  })
  return parts.join(mac ? ' ' : ' + ')
}
