// План служіння, пісні з тексту й презентацій, клавіші, запис звуку, офлайн-розпізнавання.
// VOSK_MODEL (zip моделі) і VOSK_WAV (запис «двадцять третій псалом, перший вірш») вмикають перевірку без інтернету.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { strToU8, zipSync } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'svitlo-service-'))
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const { VOSK_MODEL, VOSK_WAV, APP } = process.env
const problems = []
const args = [...(APP ? [] : ['.']), `--user-data-dir=${join(dir, 'data')}`, '--use-fake-device-for-media-stream']
if (VOSK_WAV) args.push(`--use-file-for-fake-audio-capture=${VOSK_WAV}`)
if (process.platform === 'linux') args.push('--no-sandbox')
const app = await _electron.launch({ args, executablePath: APP })
app.context().setDefaultTimeout(8000)
const page = await app.firstWindow()
page.on('pageerror', (e) => problems.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') problems.push(m.text())
  if (m.type() === 'warning' && !/Electron|SQLite|fake worker/.test(m.text())) console.warn(m.text())
})
await app.evaluate(({ dialog }) => {
  dialog.showMessageBox = async () => ({ response: 0 })
})
const shot = async (name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (e) {
    await shot('failure-service').catch(() => {})
    console.error(`✗ ${name}`)
    throw e
  }
  console.log(`✓ ${name}`)
}
const pick = (...files) => app.evaluate(({ dialog }, filePaths) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
}, files)
const live = page.locator('.monitor [data-live-body]')
const tab = (name) => page.getByRole('tab', { name, exact: true }).click()
const settings = async (name) => {
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  await page.locator('.settings nav').getByRole('button', { name, exact: true }).click()
}
await page.getByRole('button', { name: 'Пізніше' }).click()

await step('пісня з повного тексту: куплети й повторний приспів', async () => {
  await tab('Пісні')
  await page.getByRole('button', { name: 'Нова пісня' }).click()
  await page.getByLabel('Назва').fill('Повна пісня')
  await page.locator('dialog textarea').fill('Куплет 1\nПерший куплет тут\n\nПриспів:\nСлава Тобі\n\nКуплет 2\nДругий куплет тут\n\nПриспів:\nСлава Тобі')
  await page.getByRole('button', { name: 'Розбити на слайди' }).click()
  assert.equal(await page.locator('dialog textarea').inputValue(), '[Куплет 1]\nПерший куплет тут\n\n[Приспів]\nСлава Тобі\n\n[Куплет 2]\nДругий куплет тут\n\n[Приспів]')
  await shot('song-split')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  assert.equal(await page.locator('.slide').count(), 4)
  await page.getByText('Приспів (повтор)').waitFor()
})

await step('PPTX, PDF і картинки стають слайдами', async () => {
  const slide = (t) => strToU8(`<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`)
  const pptx = join(dir, 'Моя пісня.pptx')
  writeFileSync(pptx, zipSync({ 'ppt/slides/slide1.xml': slide('Слайд один'), 'ppt/slides/slide2.xml': slide('Слайд два'), 'ppt/slides/slide3.xml': slide('Слайд три') }))
  await pick(pptx)
  await page.getByRole('button', { name: 'Презентація' }).click()
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByRole('heading', { name: 'Моя пісня' }).waitFor()
  assert.equal(await page.locator('.slide').count(), 3)

  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>']
  for (const [i, text] of ['Page one text', 'Page two text'].entries()) {
    const stream = `BT /F1 24 Tf 72 700 Td (${text}) Tj ET`
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${4 + i * 2} 0 R/Resources<</Font<</F1 7 0 R>>>>>>`, `<</Length ${stream.length}>>stream\n${stream}\nendstream`)
  }
  objects.push('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>')
  let body = '%PDF-1.4\n'
  const at = objects.map((o, i) => {
    const pos = body.length
    body += `${i + 1} 0 obj${o}endobj\n`
    return pos
  })
  const xref = body.length
  body += `xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  const pdf = join(dir, 'Проповідь.pdf')
  writeFileSync(pdf, body)
  await pick(pdf)
  await page.getByRole('button', { name: 'Презентація' }).click()
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByRole('heading', { name: 'Проповідь' }).waitFor()
  assert.equal(await page.locator('.slide').count(), 2)
  await page.locator('.slide').getByText('Page two text').waitFor()

  await tab('Слайди')
  await pick(join(import.meta.dirname, 'fixtures/photo.png'))
  await page.getByRole('button', { name: 'Слайди з картинок' }).click()
  await page.getByRole('heading', { name: 'photo' }).waitFor()
  assert.equal(await page.locator('.slide img').count(), 1)
})

await step('план: пісня, таймер, слайди; пробіл переходить між елементами', async () => {
  await tab('Пісні')
  await page.locator('.list').getByText('Моя пісня').click()
  await page.getByRole('button', { name: 'До плану' }).click()
  await tab('План')
  await page.locator('.list li').getByText('Моя пісня').click()
  await page.locator('.library').getByRole('button', { name: 'Таймер' }).click()
  await page.getByLabel('Скільки хвилин').fill('7')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.locator('.list li').getByText('Таймер на 7 хв').waitFor()
  await page.locator('.library').getByRole('button', { name: 'Слайди', exact: true }).last().click()
  await page.getByLabel('Назва слайдів').fill('Розклад зібрань')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  assert.equal(await page.locator('.list li').count(), 3)
  await page.locator('.list li').getByText('Моя пісня').click()
  await page.locator('h1').getByText('Моя пісня').waitFor()
  for (const text of ['Слайд один', 'Слайд два', 'Слайд три']) {
    await page.keyboard.press('Space')
    await live.getByText(text).waitFor()
  }
  await page.keyboard.press('Space')
  await page.locator('.monitor .on-air').getByText(/^(7:00|6:5\d)$/).waitFor()
  await shot('plan')
  await page.keyboard.press('ArrowRight')
  await live.getByText('Тема проповіді').waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.locator('.monitor .on-air').getByText(/^(7:00|6:5\d)$/).waitFor()
  await page.keyboard.press('ArrowLeft')
  await live.getByText('Слайд три').waitFor()
})

await step('клавіша для теми, експорт та імпорт набору', async () => {
  await page.getByRole('button', { name: 'Теми', exact: true }).click()
  await page.locator('dialog').getByRole('button', { name: 'Аа Ріка' }).click()
  await page.getByRole('button', { name: /Призначити клавішу: Тема/ }).click()
  await page.keyboard.press('KeyG')
  await page.locator('dialog').getByRole('button', { name: /Призначити клавішу: Тема/ }).getByText('G').waitFor()
  await shot('theme')
  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyG')
  await page.getByRole('button', { name: 'Теми', exact: true }).click()
  await page.locator('dialog').getByRole('button', { name: 'Аа Ріка' }).click()
  await page.getByRole('button', { name: 'Стандартна для Біблії' }).waitFor()
  await page.keyboard.press('Escape')
  const file = join(dir, 'keys.json')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, file)
  await settings('Клавіші')
  await page.getByRole('button', { name: 'Зберегти набір у файл' }).click()
  await page.getByRole('button', { name: 'Прибрати клавішу G' }).click()
  await page.getByRole('button', { name: 'Прибрати клавішу G' }).waitFor({ state: 'detached' })
  await pick(file)
  await page.getByRole('button', { name: 'Завантажити набір із файлу' }).click()
  await page.getByRole('button', { name: 'Прибрати клавішу G' }).waitFor()
  await shot('own-keys')
  await page.keyboard.press('Escape')
})

await step('запис входу у WAV має правильну тривалість', async () => {
  const folder = join(dir, 'Записи')
  await pick(folder)
  await settings('Слухання')
  await page.getByRole('button', { name: 'Записувати' }).click()
  const started = Date.now()
  await page.locator('dialog').getByRole('button', { name: /Зупинити запис/ }).waitFor()
  await shot('recording')
  await page.waitForTimeout(3000)
  await page.locator('dialog').getByRole('button', { name: /Зупинити запис/ }).click()
  const wall = (Date.now() - started) / 1000
  await page.getByText(/Збережено: .*wav/).waitFor()
  await page.keyboard.press('Escape')
  const wav = readFileSync(join(folder, readdirSync(folder)[0]))
  assert.equal(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 12), 'RIFFWAVE')
  const seconds = wav.readUInt32LE(40) / wav.readUInt32LE(28)
  assert.equal(wav.length, 44 + wav.readUInt32LE(40))
  assert.ok(seconds > 2.3 && seconds < wall + 0.3, `${seconds} с замість близько ${wall}`)
  const played = await page.evaluate(async (bytes) => {
    const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(new Uint8Array(bytes).buffer)
    return { duration: a.duration, peak: a.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0) }
  }, [...wav])
  assert.ok(Math.abs(played.duration - seconds) < 0.1 && played.peak > 0.01, JSON.stringify(played))
})

if (VOSK_MODEL && VOSK_WAV) {
  await step('без інтернету: Vosk дає текст і пропозицію, запис іде водночас', async () => {
    await app.evaluate(({ session }) => session.defaultSession.enableNetworkEmulation({ offline: true }))
    await settings('Слухання')
    await page.getByRole('radio', { name: 'Локально (офлайн)' }).click()
    await pick(VOSK_MODEL)
    await page.locator('[data-model=nano]').getByRole('button', { name: 'З архіву .zip' }).click()
    await page.locator('[data-model=nano]').getByText('встановлено').waitFor({ timeout: 40000 })
    await shot('offline-settings')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+Shift+KeyR')
    await page.locator('.monitor .rec-on').waitFor()
    await page.getByRole('button', { name: 'Слухати' }).click()
    await page.getByRole('button', { name: /Зупинити.*Слухаю/ }).waitFor({ timeout: 40000 })
    await page.locator('.found li').filter({ hasText: 'Псалми 23:1' }).getByText('точно').waitFor({ timeout: 30000 })
    await shot('offline')
    await page.locator('.monitor .rec-on').click()
    await page.getByRole('button', { name: /Зупинити/ }).click()
  })
}

await app.close()
assert.deepEqual(problems, [])
console.log('Служіння: усе гаразд')
