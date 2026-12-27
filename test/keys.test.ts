import { describe, expect, it } from 'vitest'
import { ACTIONS, actionFor, assign, comboOf, formatCombo, isReserved, isTyping, keysOf, parseKeyFile, resetAction, unassign } from '../src/shared/keys'

const press = (code: string, m: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => comboOf({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m })

describe('гарячі клавіші', () => {
  it('типові не повторюються і не зарезервовані', () => {
    const all = ACTIONS.flatMap((a) => a.keys as readonly string[])
    expect(new Set(all).size).toBe(all.length)
    expect(all.filter(isReserved)).toEqual([])
  })
  it('Ctrl і ⌘ рівнозначні, модифікатор сам по собі нічого не означає', () => {
    expect(press('KeyK', { ctrlKey: true })).toBe('Mod+KeyK')
    expect(press('KeyK', { metaKey: true })).toBe('Mod+KeyK')
    expect(press('ShiftLeft', { shiftKey: true })).toBeNull()
    expect(actionFor({}, 'Mod+Shift+KeyB')).toBe('blackout')
  })
  it('призначення забирає клавішу в іншої дії', () => {
    const { map, taken } = assign({}, 'clear', 'KeyB')
    expect(taken).toBe('black')
    expect(actionFor(map, 'KeyB')).toBe('clear')
    expect(keysOf(map, 'black')).toEqual([])
    expect(keysOf(map, 'clear')).toEqual(['KeyC', 'F2', 'KeyB'])
    const back = resetAction(map, 'black')
    expect(actionFor(back, 'KeyB')).toBe('black')
    expect(keysOf(back, 'clear')).toEqual(['KeyC', 'F2'])
    expect(actionFor(unassign({}, 'black', 'KeyB'), 'KeyB')).toBeNull()
  })
  it('системні поєднання зайняті, а літери не діють у полях вводу', () => {
    for (const k of ['Escape', 'Enter', 'Tab', 'Mod+KeyC', 'Mod+KeyQ']) expect(isReserved(k), k).toBe(true)
    expect(['KeyB', 'Shift+KeyT', 'Space', 'F2', 'Mod+KeyK'].map(isTyping)).toEqual([true, true, true, false, false])
  })
  it('назви для Mac і Windows', () => {
    expect(formatCombo('Mod+Shift+KeyB', true, 'Пробіл')).toBe('⌘ ⇧ B')
    expect(formatCombo('Mod+Shift+KeyB', false, 'Пробіл')).toBe('Ctrl + Shift + B')
    expect(formatCombo('Space', false, 'Пробіл')).toBe('Пробіл')
  })
  it('клавіша для теми, куплета чи медіа забирається і повертається', () => {
    const { map, taken } = assign({}, 'theme:river', 'KeyB')
    expect(taken).toBe('black')
    expect(actionFor(map, 'KeyB')).toBe('theme:river')
    expect(actionFor(assign(map, 'part:chorus', 'KeyB').map, 'KeyB')).toBe('part:chorus')
  })
  it('клавіша користувача важливіша за типову клавішу нової дії', () => {
    expect(actionFor({}, 'F5')).toBe('show')
    expect(actionFor({ black: ['KeyB', 'F5'] }, 'F5')).toBe('black')
  })
  it('файл клавіш: чужий відхиляється, зайве й повтори пропускаються', () => {
    expect(parseKeyFile({ a: 1 })).toBeNull()
    const map = parseKeyFile({ svitloKeys: { black: ['KeyC', 'Escape', 'KeyC'], 'theme:river': ['F9', 'KeyC'], nope: ['KeyX'], constructor: ['KeyY'] } })!
    expect(map).toEqual({ black: ['KeyC'], 'theme:river': ['F9'], clear: ['F2'] })
    expect(actionFor(map, 'KeyC')).toBe('black')
  })
})
