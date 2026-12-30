import { describe, expect, it } from 'vitest'
import { chorusAfterVerses, chorusChoices, structureSong } from '../src/shared/songtext'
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
    expect(labels(structureSong('Verse 1\nline a\nChorus (x2)\nline b\nVerse 2\nline c\nBridge\nline d'))).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Брідж'])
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

describe('приспів після кожного куплета', () => {
  const add = (text: string): string => chorusAfterVerses(text, chorusChoices(text).guess)
  it('приспів, записаний один раз, стає після кожного куплета', () => {
    const out = add('[Куплет 1]\nа\n\n[Приспів]\nслава\n\n[Куплет 2]\nб\n\n[Куплет 3]\nв')
    expect(out).toBe('[Куплет 1]\nа\n\n[Приспів]\nслава\n\n[Куплет 2]\nб\n\n[Приспів]\n\n[Куплет 3]\nв\n\n[Приспів]')
    expect(parseSong(out).map((x) => x.text)).toEqual(['а', 'слава', 'б', 'слава', 'в', 'слава'])
    expect(add(out)).toBe(out)
  })
  it('приспів у кінці переходить після першого куплета', () => {
    expect(labels(add('[Куплет 1]\nа\n\n[Куплет 2]\nб\n\n[Приспів]\nслава'))).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Приспів'])
  })
  it('без міток: приспів вибирає оператор', () => {
    const text = 'а\n\nслава\n\nб\n\nв'
    expect(chorusChoices(text)).toEqual({ options: ['а', 'слава', 'б', 'в'], guess: 'слава' })
    expect(labels(add(text))).toEqual(['Куплет 1', 'Приспів', 'Куплет 2', 'Приспів', 'Куплет 3', 'Приспів'])
    expect(parseSong(chorusAfterVerses(text, 'в')).map((x) => x.text)).toEqual(['а', 'в', 'слава', 'в', 'б', 'в'])
  })
  it('міст і закінчення без приспіву, передприспів перед ним, довгі частини цілі', () => {
    const text = '[Куплет 1]\nа\n\nа2\n\n[Передприспів]\nп\n\n[Приспів]\nс\n\nс2\n\n[Куплет 2]\nб\n\n[Передприспів]\n\n[Міст]\nм\n\n[Закінчення]\nк'
    expect(parseSong(add(text)).map((x) => x.text)).toEqual(['а', 'а2', 'п', 'с', 'с2', 'б', 'п', 'с', 'с2', 'м', 'к'])
  })
})
