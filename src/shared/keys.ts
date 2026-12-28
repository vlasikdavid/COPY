import type { Key } from './i18n'

/** Дії, яким можна призначити клавіші. Порядок такий самий, як у налаштуваннях. */
export const ACTIONS = [
  { id: 'next', group: 'show', label: 'keys.next', keys: ['ArrowRight', 'Space', 'PageDown'] },
  { id: 'prev', group: 'show', label: 'keys.prev', keys: ['ArrowLeft', 'PageUp'] },
  { id: 'showCursor', group: 'show', label: 'keys.showCursor', keys: ['F5'] },
  { id: 'up', group: 'show', label: 'keys.up', keys: ['ArrowUp'] },
  { id: 'down', group: 'show', label: 'keys.down', keys: ['ArrowDown'] },
  { id: 'first', group: 'show', label: 'keys.first', keys: ['Home'] },
  { id: 'last', group: 'show', label: 'keys.last', keys: ['End'] },
  { id: 'clear', group: 'show', label: 'keys.clear', keys: ['KeyC', 'F2', 'Escape'] },
  { id: 'clearAll', group: 'show', label: 'keys.clearAll', keys: ['F1'] },
  { id: 'black', group: 'show', label: 'keys.black', keys: ['KeyB'] },
  { id: 'blackout', group: 'show', label: 'keys.blackout', keys: ['Mod+Shift+KeyB'] },
  { id: 'search', group: 'open', label: 'keys.search', keys: ['Mod+KeyK'] },
  { id: 'plan', group: 'open', label: 'main.plan', keys: ['Mod+Digit1'] },
  { id: 'songs', group: 'open', label: 'main.songs', keys: ['Mod+Digit2'] },
  { id: 'bible', group: 'open', label: 'main.bible', keys: ['Mod+Digit3'] },
  { id: 'decks', group: 'open', label: 'main.slides', keys: ['Mod+Digit4'] },
  { id: 'media', group: 'open', label: 'main.media', keys: ['Mod+Digit5'] },
  { id: 'rows', group: 'open', label: 'keys.rows', keys: ['KeyR'] },
  { id: 'themes', group: 'open', label: 'keys.themes', keys: ['Mod+Digit6'] },
  { id: 'timer', group: 'open', label: 'keys.timer', keys: ['Mod+Digit7'] },
  { id: 'outputs', group: 'open', label: 'keys.outputs', keys: ['Mod+Digit8'] },
  { id: 'addToPlan', group: 'open', label: 'main.addToPlan', keys: ['KeyP'] },
  { id: 'settings', group: 'open', label: 'main.settings', keys: ['Mod+Comma'] },
  { id: 'listen', group: 'live', label: 'keys.listen', keys: ['KeyL'] },
  { id: 'showHeard', group: 'live', label: 'keys.showHeard', keys: ['KeyH'] },
  { id: 'record', group: 'live', label: 'keys.record', keys: ['Mod+Shift+KeyR'] },
  { id: 'timerToggle', group: 'live', label: 'keys.timerToggle', keys: ['KeyT'] },
  { id: 'timerShow', group: 'live', label: 'keys.timerShow', keys: ['Shift+KeyT'] },
  { id: 'alert', group: 'live', label: 'keys.alert', keys: ['KeyM'] },
  { id: 'alertClear', group: 'live', label: 'keys.alertClear', keys: ['Shift+KeyM'] }
] as const satisfies readonly { id: string; group: 'show' | 'open' | 'live'; label: Key; keys: readonly string[] }[]

export type ActionId = (typeof ACTIONS)[number]['id']
/** Що відкриває або показує власна клавіша. open: те саме, що Open у пульті */
export type KeyTarget = { combo: string; label: string } & (
  | { type: 'theme'; themeId: string }
  | { type: 'alert'; alert: unknown }
  | { type: 'timer'; minutes: number }
  | { type: 'open'; open: unknown; /** Ключ слайда; без нього лише відкриває */ slide?: string }
)
export type KeyMap = Partial<Record<ActionId, string[]>>

export const bindings = (custom: KeyMap): Record<ActionId, readonly string[]> =>
  Object.fromEntries(ACTIONS.map((a) => [a.id, custom[a.id] ?? a.keys])) as unknown as Record<ActionId, readonly string[]>

export const actionFor = (custom: KeyMap, combo: string): ActionId | null =>
  ACTIONS.find((a) => (custom[a.id] ?? (a.keys as readonly string[])).includes(combo))?.id ?? null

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
export function assign(custom: KeyMap, id: ActionId, combo: string): { map: KeyMap; taken: ActionId | null } {
  const owner = actionFor(custom, combo)
  if (owner === id) return { map: custom, taken: null }
  const all = bindings(custom)
  const map: KeyMap = { ...custom, [id]: [...all[id], combo] }
  if (owner) map[owner] = all[owner].filter((k) => k !== combo)
  return { map, taken: owner }
}

export function unassign(custom: KeyMap, id: ActionId, combo: string): KeyMap {
  return { ...custom, [id]: bindings(custom)[id].filter((k) => k !== combo) }
}

/** Повертає типові клавіші однієї дії, забираючи їх в інших. */
export function resetAction(custom: KeyMap, id: ActionId): KeyMap {
  const defaults = ACTIONS.find((a) => a.id === id)!.keys as readonly string[]
  let map: KeyMap = { ...custom, [id]: [] }
  for (const k of defaults) map = assign(map, id, k).map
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

/** Хто зараз займає клавішу: дія або власна ціль. */
export const ownerOf = (keys: KeyMap, targets: KeyTarget[], combo: string): { action: ActionId } | { target: KeyTarget } | null => {
  const action = actionFor(keys, combo)
  if (action) return { action }
  const target = targets.find((x) => x.combo === combo)
  return target ? { target } : null
}

/** Прив'язує ціль до клавіші, забираючи її в дії чи іншої цілі. */
export function bindTarget(keys: KeyMap, targets: KeyTarget[], target: KeyTarget): { keys: KeyMap; targets: KeyTarget[] } {
  const action = actionFor(keys, target.combo)
  return { keys: action ? unassign(keys, action, target.combo) : keys, targets: [...targets.filter((x) => x.combo !== target.combo), target] }
}

/** Набір клавіш із файлу: беремо лише відомі дії та правильні записи. null: це не набір. */
export function parseKeySet(text: string): { keys: KeyMap; targets: KeyTarget[] } | null {
  try {
    const d = JSON.parse(text)
    if (d?.format !== 'svitlo-keys' || typeof d.keys !== 'object') return null
    const keys: KeyMap = {}
    for (const a of ACTIONS) if (Array.isArray(d.keys[a.id])) keys[a.id] = d.keys[a.id].filter((k: unknown) => typeof k === 'string')
    const targets = (Array.isArray(d.targets) ? d.targets : []).filter(
      (x: any) => typeof x?.combo === 'string' && typeof x.label === 'string' && ['theme', 'alert', 'timer', 'open'].includes(x.type)
    )
    return { keys, targets }
  } catch {
    return null
  }
}
export const keySetText = (keys: KeyMap, targets: KeyTarget[]): string => JSON.stringify({ format: 'svitlo-keys', version: 1, keys, targets }, null, 2)
