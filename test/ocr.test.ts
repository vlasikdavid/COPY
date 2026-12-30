import { describe, expect, it } from 'vitest'
import { isChords, mergeReadings, songFromLines } from '../src/shared/ocr'
import { fixPartName, structureSong } from '../src/shared/songtext'

const line = (text: string, y: number, confidence = 95) => ({ text, confidence, top: y, bottom: y + 20 })

describe('рядки з фото → пісня', () => {
  it('великий проміжок ділить куплети, самотній рядок угорі це назва, сміття відкидається', () => {
    expect(songFromLines([line('21:27 LTE', 0, 90), line('Назва,', 40), line('а а а', 100), line('б б б\n', 130), line('в в в', 160), line('ґ ґ ґ', 230), line('д д д', 260), line('|~', 290), line('щссь', 300, 20)])).toEqual({ title: 'Назва', text: 'а а а\nб б б\nв в в\n\nґ ґ ґ\nд д д' })
  })
  it('порожнє фото', () => expect(songFromLines([])).toEqual({ title: '', text: '' }))
  it('один куплет без назви', () => expect(songFromLines([line('аа', 0), line('бб', 30)])).toEqual({ title: '', text: 'аа\nбб' }))
})

describe('частини пісні на фото', () => {
  it('назва частини починає новий блок і не стає назвою пісні, акорди й написи сайту відкидаються', () => {
    const { title, text } = songFromLines([
      line('holychords.com/song/5512', 0), line('Текст пісні - Акорди - Поділитися', 30), line('Куплет 1', 100), line('Am F C G', 125), line('а а а', 150), line('C G/H', 175), line('б б б', 200),
      line('Приспів', 230), line('в в в', 260), line('БРІДЖ', 290, 40), line('г г г', 320), line('Додати в обране', 400)
    ])
    expect(title).toBe('')
    expect(structureSong(text, true)).toBe('[Куплет 1]\nа а а\nб б б\n\n[Приспів]\nв в в\n\n[Брідж]\nг г г')
  })
  it('виправляє назви частин, прочитані з помилкою, а звичайні рядки не чіпає', () => {
    expect(['ІБріджі|', 'І(Бріджі|', '(Приспів!)', 'КУПЛЕТІ1', 'Куплет1і', '(Куплет 11', 'Прислів:'].map(fixPartName)).toEqual(['Брідж', 'Брідж', 'Приспів', 'Куплет 1', 'Куплет 1', 'Куплет 1', 'Приспів'])
    for (const x of ['Приспіву не буде', 'Осанна', 'Алилуя!', 'Слава', 'Вступаю']) expect(fixPartName(x)).toBe(x)
  })
  it('акорди, навіть злиті, але не слова', () => {
    expect(['Am F C G', 'AmFCG', 'C G/IH Am7', 'Dm', 'F#m7 | Bsus4'].map(isChords)).toEqual([true, true, true, true, true])
    expect(['A', 'God', 'Боже', 'Emmanuel', 'Amen'].map(isChords)).toEqual([false, false, false, false, false])
  })
  it('з двох прочитань бере англійські назви й рядки, українські лишає', () => {
    const got = mergeReadings([line('Мегзе 2', 0, 60), line('Ти моя скеля', 30, 90), line('Ат Е (в (Є', 60, 40), line('Атагіпе вгасе', 90, 40)], [line('Verse 2', 0, 95), line('Tu mos ckens', 30, 95), line('Am F C G', 60, 90), line('Amazing grace', 90, 96)])
    expect(got.map((l) => l.text)).toEqual(['Verse 2', 'Ти моя скеля', 'Amazing grace'])
  })
  it('окремі «Ї», «|» та «I» це «І»', () => expect(songFromLines([line('Ї кожна сльоза', 0), line('| буде день', 30)]).text).toBe('І кожна сльоза\nІ буде день'))
  it('той самий приспів, прочитаний трохи інакше, не дублюється; інший лишається', () => {
    const chorus = 'Алилуя, співає серце моє,\nАлилуя, мій Цар живий назавжди'
    const again = chorus.replace('живий', 'живнй')
    expect(structureSong(`Приспів\n${chorus}\n\nПриспів\n${again}`, true)).toBe(`[Приспів]\n${chorus}\n\n[Приспів]`)
    expect(structureSong(`Приспів\n${chorus}\n\nПриспів\n${chorus.replace('живий', 'святий')}`, true)).toContain('[Приспів 2]')
  })
})
