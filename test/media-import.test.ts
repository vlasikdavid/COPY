import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { HeardSongs } from '../src/main/heard-songs'
import { readPdf, readPptx, readPresentation } from '../src/main/import/presentation'
import { unpackModel } from '../src/main/offline'
import { Recorder } from '../src/main/recorder'
import { parseSong } from '../src/shared/text'
import type { Song } from '../src/shared/types'

vi.mock('electron', () => ({ utilityProcess: {} }))

const temp = (): string => mkdtempSync(join(tmpdir(), 'svitlo-m-'))
const p = (...runs: string[]): string => `<a:p>${runs.map((r) => (r === '\n' ? '<a:br/>' : `<a:r><a:rPr lang="uk"/><a:t>${r}</a:t></a:r>`)).join('')}</a:p>`
const slide = (...shapes: string[]): string => `<p:sld><p:cSld><p:spTree>${shapes.map((s) => `<p:sp>${s}</p:sp>`).join('')}</p:spTree></p:cSld></p:sld>`

/** Порядок показу навмисно не збігається з номерами файлів. */
export function pptx(slides: string[], order = slides.map((_, i) => i + 1)): Uint8Array {
  return zipSync({
    'ppt/presentation.xml': strToU8(`<p:presentation><p:sldIdLst>${order.map((n) => `<p:sldId id="${255 + n}" r:id="rId${n}"/>`).join('')}</p:sldIdLst></p:presentation>`),
    'ppt/_rels/presentation.xml.rels': strToU8(`<Relationships>${slides.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`),
    ...Object.fromEntries(slides.map((s, i) => [`ppt/slides/slide${i + 1}.xml`, strToU8(s)]))
  })
}

describe('презентація → слайди пісні', () => {
  it('три текстові слайди дають три слайди в порядку показу', () => {
    const r = readPptx(pptx([slide(p('Другий'), p('рядок &amp; ще')), slide(p('Пер', 'ший', '\n', 'далі'), p(), p('абзац')), slide(p('Третій'))], [2, 1, 3]))
    expect(r).toEqual({ slides: ['Перший\nдалі\nабзац', 'Другий\nрядок & ще', 'Третій'], empty: 0 })
    expect(parseSong(r.slides.join('\n\n'))).toHaveLength(3)
  })
  it('номер слайда пропускається, слайд без тексту рахується окремо', () => {
    expect(readPptx(pptx([slide(`<p:nvPr><p:ph type="sldNum" idx="4"/></p:nvPr>${p('7')}`, p('Текст')), slide()]))).toEqual({ slides: ['Текст'], empty: 1 })
  })
  it('не PPTX', () => {
    expect(() => readPptx(strToU8('x'))).toThrow()
    expect(() => readPptx(zipSync({ a: strToU8('x') }))).toThrow(/PowerPoint/)
  })
  it('PDF: сторінка стає слайдом, рядки зберігаються', async () => {
    const r = await readPdf(pdf(['BT /F 40 Tf 50 700 Td (Amazing) Tj ( grace) Tj 0 -50 Td (how sweet) Tj ET', '', 'BT /F 40 Tf 50 700 Td (Third) Tj ET']))
    expect(r).toEqual({ slides: ['Amazing grace\nhow sweet', 'Third'], empty: 1 })
    await expect(readPdf(strToU8('не pdf'))).rejects.toThrow()
  }, 30_000) // перше завантаження pdf.js на повільній машині триває довше за типові 5 с
})

function pdf(pages: string[]): Uint8Array {
  const n = pages.length
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${n}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...pages.flatMap((s, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 800 800]/Contents ${5 + i * 2} 0 R/Resources<</Font<</F 3 0 R>>>>>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`])
  ]
  let out = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const pos = out.length
    out += `${i + 1} 0 obj${o}endobj\n`
    return pos
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return strToU8(out)
}

describe('запис WAV', () => {
  it('правильна тривалість і заголовок, наявний файл не затирається', () => {
    const dir = temp()
    const now = new Date(2026, 11, 27, 10, 0, 0)
    const r = new Recorder()
    const first = r.start(dir, 48000, 2, now)
    for (let i = 0; i < 20; i++) r.write(new Uint8Array(19200).fill(i))
    expect(r.stop()).toEqual({ path: first, seconds: 2 })
    const b = readFileSync(first)
    expect([b.toString('latin1', 0, 4), b.readUInt32LE(4), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt32LE(40), b.length]).toEqual(['RIFF', 384036, 2, 48000, 384000, 384044])
    const second = r.start(dir, 48000, 2, now)
    expect(second).not.toBe(first)
    r.stop()
    expect(readFileSync(first)).toHaveLength(384044)
    expect(r.stop()).toBeNull()
  })
  it('довгий запис ділиться на файли без втрат', () => {
    const dir = temp()
    const r = new Recorder(1000)
    r.start(dir, 1000, 1)
    for (let i = 0; i < 6; i++) r.write(new Uint8Array(400))
    expect(r.stop()!.seconds).toBe(1.2)
    expect(readdirSync(dir).map((f) => readFileSync(join(dir, f)).length - 44)).toEqual([800, 800, 800])
  })
})

describe('пісні за почутими словами', () => {
  it('знаходить пісню і рядок, звичайна мова нічого не дає', async () => {
    const song = (id: string, text: string): Song => ({ id, title: id, author: '', text, themeId: null })
    const filler = Array.from({ length: 60 }, (_, i) => song(`f${i}`, `Слово${i} рядок${i} пісня${i} голос${i}\nінший${i} текст${i}`))
    const songs = [...filler, song('nebo', '[Куплет 1]\nБоже великий, єдиний,\nНам Україну храни\n\n[Куплет 2]\nСвітлом науки і знання\nНас, дітей, просвіти')]
    const h = new HeardSongs()
    expect(await h.find(songs, 'а зараз світлом науки і знання нас дітей просвіти')).toMatchObject([{ songId: 'nebo', line: 'Світлом науки і знання' }])
    expect(await h.find(songs, 'доброго ранку дорогі брати і сестри вітаємо вас')).toEqual([])
  })
})

describe('встановлення моделі', () => {
  async function* chunks(data: Uint8Array): AsyncGenerator<Uint8Array> {
    for (let i = 0; i < data.length; i += 700) yield data.subarray(i, i + 700)
  }
  it('розпаковує архів частинами, відкидаючи верхню теку', async () => {
    const target = join(temp(), 'uk')
    const big = new Uint8Array(300_000).map((_, i) => (i * 7919) % 251)
    await unpackModel(chunks(zipSync({ 'm/am/final.mdl': big, 'm/conf/model.conf': strToU8('x') })), target)
    expect(readFileSync(join(`${target}.tmp`, 'am', 'final.mdl')).equals(Buffer.from(big))).toBe(true)
  })
  it('чужий або обірваний архів відхиляється і нічого не лишає', async () => {
    const target = join(temp(), 'uk')
    const good = zipSync({ 'm/am/final.mdl': new Uint8Array(5000).map((_, i) => i % 251), 'm/conf/model.conf': strToU8('x') }, { level: 0 })
    for (const data of [zipSync({ 'm/readme.txt': strToU8('x') }), good.subarray(0, 3000), zipSync({ 'm/../../evil': strToU8('x') })]) {
      await expect(unpackModel(chunks(data), target)).rejects.toThrow()
      expect(existsSync(`${target}.tmp`)).toBe(false)
    }
  })
})

describe('файли зі справжніх програм', () => {
  it('PPTX і PDF із кирилицею', async () => {
    expect(await readPresentation('e2e/fixtures/slides.pptx')).toEqual({ slides: ['Приспів\nСлава Йому\nАлилуя', 'Куплет\nЇжак і ґанок', 'Третій'], empty: 0 })
    expect(await readPresentation('e2e/fixtures/slides.pdf')).toEqual({ slides: ['Боже великий, єдиний,\nНам Україну храни', 'Світлом науки і знання'], empty: 0 })
  }, 30_000)
})
