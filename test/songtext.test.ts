import { describe, expect, it } from 'vitest'
import { structureSong } from '../src/shared/songtext'
import { parseSong } from '../src/shared/text'

const labels = (s: string): string[] => parseSong(s).map((x) => x.label)

describe('пісня з повного тексту', () => {
  it('мітки українською та англійською, приспів не дублюється', () => {
    const out = structureSong('Куплет 1\nПерший рядок\nДругий рядок\n\nПриспів:\nАлилуя, алилуя\n\nКуплет 2\nТретій рядок\n\nПриспів\n\n[Chorus]\nАлилуя,  алилуя!')
    expect(out).toBe('[Куплет 1]\nПерший рядок\nДругий рядок\n\n[Приспів]\nАлилуя, алилуя\n\n[Куплет 2]\nТретій рядок\n\n[Приспів]\n\n[Приспів]')
    expect(labels(out)).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Приспів', 'Приспів'])
    expect(parseSong(out)[3].text).toBe('Алилуя, алилуя')
  })
  it('без міток: порожні рядки ділять, повторений блок стає приспівом', () => {
    expect(labels(structureSong('а а\nб б\n\nслава\nслава\n\nв в\n\nслава\nслава'))).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Приспів'])
  })
  it('без порожніх рядків, але з мітками', () => {
    expect(labels(structureSong('Verse 1\nline a\nChorus (x2)\nline b\nVerse 2\nline c\nBridge\nline d'))).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Міст'])
  })
  it('номери на початку куплетів і текст після мітки', () => {
    expect(structureSong('1. О, як радісно\nжити\n\nПриспів: Слава Йому\n\n2. Другий куплет')).toBe('[Куплет 1]\nО, як радісно\nжити\n\n[Приспів]\nСлава Йому\n\n[Куплет 2]\nДругий куплет')
  })
  it('рядок із двокрапкою або словом «вірш» усередині не є міткою', () => {
    expect(labels(structureSong('Він сказав: ідіть\nЦей вірш для Тебе\n\nдалі'))).toEqual(['Куплет 1', 'Куплет 2'])
    expect(structureSong('')).toBe('')
  })
  it('мітка перед блоком без мітки належить йому, як і раніше', () => {
    expect(parseSong('[Приспів]\n\nтекст')).toEqual([{ label: 'Приспів', text: 'текст' }])
  })
  it('готовий результат не змінюється повторно', () => {
    const once = structureSong('Куплет\nа\n\nПриспів\nб\n\nКуплет\nв\n\nПриспів\nб')
    expect(structureSong(once)).toBe(once)
  })
})
