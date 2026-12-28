import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readPptx } from '../src/main/presentation'
import { ACTIONS, actionFor, bindTarget, keySetText, ownerOf, parseKeySet, type KeyTarget } from '../src/shared/keys'
import { parseSong, structureSong } from '../src/shared/text'

describe('пісня з повного тексту', () => {
  it('позначки українською та англійською', () => {
    expect(structureSong('Куплет 1:\nа\nб\n\nПриспів\nв\nг\n\n2 куплет\nд\n\nПриспів:\n\nBridge\nе')).toBe('[Куплет 1]\nа\nб\n\n[Приспів]\nв\nг\n\n[Куплет 2]\nд\n\n[Приспів]\n\n[Міст]\nе')
    expect(structureSong('Verse 1\na\nChorus\nb\nVerse 2\nc\nChorus\nb')).toBe('[Куплет 1]\na\n\n[Приспів]\nb\n\n[Куплет 2]\nc\n\n[Приспів]')
    expect(structureSong('1.\nперший\n\n2.\nдругий')).toBe('[Куплет 1]\nперший\n\n[Куплет 2]\nдругий')
  })
  it('без позначок: порожні рядки ділять, повторене стає приспівом', () => {
    expect(structureSong('рядок один\nрядок два\n\nАлилуя, слава!\n\nрядок три\n\nАлилуя слава')).toBe('[Куплет 1]\nрядок один\nрядок два\n\n[Приспів]\nАлилуя, слава!\n\n[Куплет 2]\nрядок три\n\n[Приспів]')
  })
  it('слова пісні не стають позначками, повторний запуск нічого не змінює', () => {
    const t = 'Вірш мій лунає\nв серці моїм\nПриспіву чекаю'
    expect(structureSong(t)).toBe(`[Куплет 1]\n${t}`)
    const once = structureSong('Verse 1\na\n\nChorus\nb\n\nChorus')
    expect(structureSong(once)).toBe(once)
  })
  it('мітка без тексту повторює частину', () => {
    expect(parseSong('[Куплет 1]\nа\n\n[Приспів]\nб\n\nв\n\n[Куплет 2]\nг\n\n[Приспів]')).toEqual([
      { label: 'Куплет 1', text: 'а' }, { label: 'Приспів', text: 'б' }, { label: 'Приспів', text: 'в' }, { label: 'Куплет 2', text: 'г' },
      { label: 'Приспів', text: 'б', repeat: true }, { label: 'Приспів', text: 'в', repeat: true }
    ])
  })
})

it('PPTX: три текстові слайди в порядку показу', () => {
  const slide = (...p: string[]): Uint8Array =>
    strToU8(`<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody>${p.map((x) => `<a:p><a:r><a:t>${x}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:fld><a:t>7</a:t></a:fld></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
  const file = zipSync({
    'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId id="1" r:id="r3"/><p:sldId id="2" r:id="r1"/><p:sldId id="3" r:id="r2"/><p:sldId id="4" r:id="r4"/></p:sldIdLst></p:presentation>'),
    'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/><Relationship Id="r3" Target="slides/slide3.xml"/><Relationship Target="/ppt/slides/slide4.xml" Id="r4"/></Relationships>'),
    'ppt/slides/slide1.xml': slide('Другий &amp; слайд'), 'ppt/slides/slide2.xml': slide('Третій'), 'ppt/slides/slide3.xml': slide('Перший', 'рядок два'), 'ppt/slides/slide4.xml': slide()
  })
  expect(readPptx(file)).toEqual(['Перший\nрядок два', 'Другий & слайд', 'Третій'])
})

it('власні клавіші: забирають зайняту, зберігаються у файл і повертаються', () => {
  const theme: KeyTarget = { combo: 'KeyB', label: 'Тема', type: 'theme', themeId: 'dawn' }
  const r = bindTarget({}, [], theme)
  expect(actionFor(r.keys, 'KeyB')).toBeNull()
  expect(ownerOf(r.keys, r.targets, 'KeyB')).toEqual({ target: theme })
  expect(parseKeySet(keySetText(r.keys, r.targets))).toEqual(r)
  expect(parseKeySet('{"keys":{}}')).toBeNull()
  expect(parseKeySet('сміття')).toBeNull()
  expect(new Set(ACTIONS.flatMap((a) => a.keys as readonly string[])).size).toBe(ACTIONS.flatMap((a) => a.keys as readonly string[]).length)
})
