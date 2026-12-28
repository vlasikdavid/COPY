import { describe, expect, it } from 'vitest'
import { ACTIONS, actionFor, assign, bindings, comboOf, formatCombo, isReserved, isTyping, resetAction, unassign } from '../src/shared/keys'

const press = (code: string, m: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => comboOf({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m })

describe('гарячі клавіші', () => {
  it('типові не повторюються і не зарезервовані', () => {
    const all = ACTIONS.flatMap((a) => a.keys as readonly string[])
    expect(new Set(all).size).toBe(all.length)
    expect(all.filter((k) => k !== 'Escape' && isReserved(k))).toEqual([])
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
    expect(bindings(map).black).toEqual([])
    expect(bindings(map).clear).toEqual(['KeyC', 'F2', 'Escape', 'KeyB'])
    const back = resetAction(map, 'black')
    expect(actionFor(back, 'KeyB')).toBe('black')
    expect(bindings(back).clear).toEqual(['KeyC', 'F2', 'Escape'])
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
})
