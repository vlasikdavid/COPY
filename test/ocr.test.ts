import { describe, expect, it } from 'vitest'
import { songFromLines } from '../src/shared/ocr'

const line = (text: string, y: number, confidence = 95) => ({ text, confidence, top: y, bottom: y + 20 })

describe('рядки з фото → пісня', () => {
  it('великий проміжок ділить куплети, самотній рядок угорі це назва, сміття відкидається', () => {
    expect(songFromLines([line('21:27 LTE', 0, 90), line('Назва,', 40), line('а а а', 100), line('б б б\n', 130), line('в в в', 160), line('ґ ґ ґ', 230), line('д д д', 260), line('|~', 290), line('щссь', 300, 20)])).toEqual({ title: 'Назва', text: 'а а а\nб б б\nв в в\n\nґ ґ ґ\nд д д' })
  })
  it('порожнє фото', () => expect(songFromLines([])).toEqual({ title: '', text: '' }))
  it('один куплет без назви', () => expect(songFromLines([line('аа', 0), line('бб', 30)])).toEqual({ title: '', text: 'аа\nбб' }))
})
