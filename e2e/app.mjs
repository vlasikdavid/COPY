// Запускає зібрану програму і проходить сценарій служіння. Linux: xvfb-run -a node e2e/app.mjs
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron } from 'playwright-core'
import { WebSocketServer } from 'ws'
import { strToU8, zipSync } from 'fflate'

const dir = mkdtempSync(join(tmpdir(), 'svitlo-e2e-'))
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const problems = []

// Заміна сервісу розпізнавання: надсилає те, що скаже тест.
const speechServer = new WebSocketServer({ port: 0, host: '127.0.0.1' })
await new Promise((r) => speechServer.once('listening', r))
let audioBytes = 0
let speaker
speechServer.on('connection', (ws) => {
  speaker = ws
  ws.on('message', (d, binary) => binary && (audioBytes += d.length))
})
const say = (transcript, is_final = true) => speaker.send(JSON.stringify({ type: 'Results', is_final, channel: { alternatives: [{ transcript }] } }))

async function launch() {
  // APP: шлях до зібраної програми; без нього запускається out/
  const executablePath = process.env.APP
  const env = { ...process.env, SVITLO_SPEECH_URL: `ws://127.0.0.1:${speechServer.address().port}` }
  const args = [...(executablePath ? [] : ['.']), `--user-data-dir=${join(dir, 'data')}`, '--use-fake-device-for-media-stream']
  if (process.platform === 'linux') args.push('--no-sandbox')
  const app = await _electron.launch({ args, executablePath, env })
  const watch = (w) => {
    w.on('pageerror', (e) => problems.push(e.message))
    w.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  }
  app.context().setDefaultTimeout(8000)
  app.on('window', watch)
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0 })
  })
  watch(page)
  await page.getByText('Світло', { exact: true }).waitFor()
  return { app, page }
}
const shot = async (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (e) {
    await shot(page, 'failure').catch(() => {})
    console.error(`✗ ${name}`)
    throw e
  }
  console.log(`✓ ${name}`)
}
/** Текст цілком усередині слайда. Повертає частку висоти, яку він займає. */
const inside = (locator, name) =>
  locator.evaluate((e, n) => {
    const box = e.closest('.stage, .confidence .now').getBoundingClientRect()
    const r = document.createRange()
    r.selectNodeContents(e)
    const t = r.getBoundingClientRect()
    if (t.top < box.top || t.bottom > box.bottom + 1 || t.left < box.left || t.right > box.right + 1) throw new Error(`текст виходить за край: ${n}`)
    return t.height / box.height
  }, name)
const section = (name) => page.locator('.settings nav').getByRole('button', { name, exact: true }).click()
const openSettings = async (name) => {
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  await section(name)
}
const pick = (app, files) =>
  app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
  }, files)

// Дані старої програми поруч із новою, ще порожньою текою
mkdirSync(join(dir, 'PresentFlow'), { recursive: true })
writeFileSync(join(dir, 'PresentFlow', 'songs.json'), JSON.stringify({
  songs: [
    { id: 'o1', title: 'Боже великий, єдиний', author: '', themeId: null, text: '[Куплет 1]\nБоже великий, єдиний,\nНам Україну храни\n\n[Куплет 2]\nСвітлом науки і знання\n\n[Куплет 3]\nМолимось, Боже єдиний\n\n[Закінчення]\nІ многая, многая літа.' },
    { id: 'o2', title: 'Amazing Grace', author: 'John Newton', themeId: null, text: '[Verse 1]\nAmazing grace! how sweet the sound\nThat saved a wretch like me!\nI once was lost, but now am found\nWas blind, but now I see.\n\n[Verse 2]\nTwas grace that taught my heart to fear\nAnd grace my fears relieved' }
  ]
}))
let { app, page } = await launch()
await step('дані зі старої теки PresentFlow перенесено', async () => {
  await page.getByText('Дані зі старої теки перенесено. Пісень: 2').waitFor()
  await page.getByRole('status').getByRole('button', { name: 'Закрити' }).click()
})
let output
const live = () => output.locator('[data-live-body]')

await step('KJV спершу приховано, його можна повернути', async () => {
  await page.getByRole('tab', { name: 'Біблія' }).click()
  // Переклади завантажуються після відкриття вікна
  await page.getByLabel('Переклад', { exact: true }).locator('option').first().waitFor({ state: 'attached' })
  assert.equal(await page.getByLabel('Переклад', { exact: true }).locator('option').count(), 1)
  await openSettings('Біблія')
  await page.getByLabel('King James Version').check()
  await page.keyboard.press('Escape')
  assert.equal(await page.getByLabel('Переклад', { exact: true }).locator('option').count(), 2)
  await page.getByRole('tab', { name: 'Пісні' }).click()
})

await step('вивід у вікні', async () => {
  await page.getByRole('button', { name: 'Екрани', exact: true }).click()
  const opened = app.waitForEvent('window')
  await page.getByRole('button', { name: 'Відкрити вивід у вікні' }).click()
  output = await opened
  await output.locator('.stage').waitFor()
  await shot(page, 'outputs')
  await page.keyboard.press('Escape')
  await page.getByText('Вивід увімкнено').waitFor()
})

await step('пісня: натиснув куплет, він на екрані', async () => {
  await page.getByRole('button', { name: /Боже великий/ }).click()
  await page.getByRole('button', { name: 'Куплет 1: показати' }).click()
  await live().getByText('Боже великий, єдиний').waitFor()
  await page.waitForTimeout(600)
  await inside(live().locator('.slide-text'), 'куплет')
  await shot(page, 'song')
  await shot(output, 'output-song')
  await page.keyboard.press('ArrowRight')
  await live().getByText('Світлом науки').waitFor()
  await page.keyboard.press('Space')
  await live().getByText('Молимось').waitFor()
  await page.keyboard.press('ArrowLeft')
  await live().getByText('Світлом науки').waitFor()
})

await step('очищення лишає фон, чорний і погасити всі екрани', async () => {
  const bg = output.locator('[data-live-bg]')
  const pixel = () => output.evaluate(async () => getComputedStyle(document.querySelector('.black')).opacity)
  await page.keyboard.press('F2')
  await live().waitFor({ state: 'detached' })
  await output.waitForTimeout(600)
  assert.equal(await bg.count(), 1, 'фон має лишитися після «Прибрати»')
  await shot(output, 'cleared')
  await page.keyboard.press('KeyB')
  await output.waitForTimeout(500)
  assert.equal(await pixel(), '1', 'екран має бути чорним')
  await page.keyboard.press('ArrowRight')
  await live().getByText('Боже великий').waitFor()
  await output.waitForTimeout(500)
  assert.equal(await pixel(), '0')
  await page.keyboard.press('Control+Shift+KeyB')
  await output.locator('.black.on').waitFor({ state: 'attached' })
  await page.keyboard.press('Control+Shift+KeyB')
  await output.locator('.black:not(.on)').waitFor({ state: 'attached' })
  // Фон очікування замінює фон останнього слайда
  await page.getByRole('button', { name: 'Теми' }).click()
  await page.getByRole('button', { name: 'Сторінка' }).click()
  await page.getByRole('button', { name: 'Зробити фоном очікування' }).click()
  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyC')
  await live().waitFor({ state: 'detached' })
  await output.waitForTimeout(600)
  assert.equal(await bg.locator('.bg > div').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(244, 239, 228)')
  await page.keyboard.press('ArrowRight')
  await live().getByText('Боже великий').waitFor()
})

await step('чорний екран і очищення', async () => {
  await page.keyboard.press('KeyB')
  await output.locator('.black.on').waitFor({ state: 'attached' })
  await page.keyboard.press('KeyB')
  await output.locator('.black:not(.on)').waitFor({ state: 'attached' })
  await page.keyboard.press('KeyC')
  await live().waitFor({ state: 'detached' })
})

await step('швидкі натискання не губляться', async () => {
  await page.evaluate(() => {
    const press = (code) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }))
    for (let i = 0; i < 4; i++) press('ArrowRight')
    press('KeyB')
    press('KeyB')
  })
  await live().getByText('многая літа').waitFor()
  await output.locator('.black:not(.on)').waitFor({ state: 'attached' })
})

await step('нова пісня та пошук', async () => {
  await page.getByRole('button', { name: 'Нова пісня' }).click()
  await page.getByLabel('Назва').fill('Довга пісня')
  await page.getByLabel('Текст', { exact: true }).fill(`[Куплет 1]\n${'Дуже довгий рядок, який не вміщається на екрані\n'.repeat(14)}\n[Приспів]\nАлилуя`)
  await shot(page, 'song-editor')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByLabel('Пошук пісень').fill('алилуя')
  assert.equal(await page.locator('.list li').count(), 1)
  await page.getByRole('button', { name: 'Куплет 1 (1/2): показати' }).click()
  await live().getByText('Дуже довгий').waitFor()
  await output.waitForTimeout(500)
  assert.ok((await inside(live().locator('.slide-text'), 'довгий куплет')) > 0.5)
  await shot(output, 'output-long')
  await page.getByRole('button', { name: 'До плану' }).click()
})

await step('Біблія: посилання, діапазон, пошук слів, переклад', async () => {
  await page.getByRole('tab', { name: 'Біблія' }).click()
  await page.getByLabel('Пошук у Біблії').fill('Ів 3:16-17')
  await page.keyboard.press('Enter')
  await page.getByRole('heading', { name: 'Івана 3:16–17' }).waitFor()
  await page.locator('.slide.in-range').first().click()
  await live().getByText('Так бо полюбив').waitFor()
  await live().getByText('Івана 3:16–17 · Куліш').waitFor()
  await page.waitForTimeout(600)
  assert.ok((await inside(live().locator('.slide-text'), 'вірш')) > 0.6)
  await shot(page, 'bible')
  await shot(output, 'output-bible')
  await page.getByRole('button', { name: 'До плану' }).click()
  await page.getByLabel('Пошук у Біблії').fill('любов терпить')
  await page.locator('.list li').first().waitFor()
  await page.getByLabel('Пошук у Біблії').fill('')
  await page.getByLabel('Переклад', { exact: true }).selectOption('kjv')
  await page.locator('.slide.in-range').getByText('For God so loved').waitFor()
})

await step('медіа: зображення, відео, відео як фон', async () => {
  const png = join(dir, 'фото.png')
  const mp4 = join(dir, 'море.mp4')
  copyFileSync(new URL('fixtures/photo.png', import.meta.url), png)
  copyFileSync(new URL('fixtures/sea.mp4', import.meta.url), mp4)
  await page.getByRole('tab', { name: 'Медіа' }).click()
  await pick(app, [png, mp4])
  await page.getByRole('button', { name: 'Додати файли' }).click()
  await page.getByRole('button', { name: 'фото: показати' }).click()
  await output.waitForFunction(() => document.querySelector('[data-live-body] img')?.naturalWidth === 1280)
  await page.locator('.media button').nth(1).click()
  await page.getByRole('button', { name: 'море: показати' }).click()
  await output.waitForFunction(() => document.querySelector('[data-live-body] video')?.currentTime > 0.2)
  await shot(page, 'media')
  await page.getByRole('button', { name: 'Теми' }).click()
  await page.getByRole('button', { name: 'Нова тема' }).click()
  await page.getByRole('radio', { name: 'Файл' }).click()
  await page.getByLabel('Файл фону').selectOption({ label: 'море' })
  await page.getByRole('button', { name: 'Зробити для пісень' }).click()
  await page.waitForTimeout(300)
  await shot(page, 'themes')
  await page.getByRole('button', { name: 'Закрити' }).click()
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await page.getByLabel('Пошук пісень').fill('')
  await page.getByRole('button', { name: /Amazing Grace/ }).click()
  await page.getByRole('button', { name: 'Verse 1: показати' }).click()
  // Довше за тривалість ролика: перевіряє зациклення.
  await output.waitForTimeout(3000)
  assert.ok(await output.evaluate(() => { const v = document.querySelector('.bg video'); return !v.ended && !v.paused }))
  await output.locator('.bg video').evaluate((v) => { window.__bg = v })
  await page.keyboard.press('ArrowRight')
  await live().getByText('Twas grace').waitFor()
  assert.ok(await output.evaluate(() => window.__bg.isConnected), 'фон не має перезапускатися між куплетами')
})

await step('таймер і повідомлення', async () => {
  await page.getByRole('button', { name: 'Таймер' }).click()
  await page.getByLabel('Показувати залі').check()
  await page.getByRole('button', { name: 'Почати' }).click()
  await output.locator('.screen-timer').getByText('4:5').waitFor()
  await shot(page, 'timer')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Повідомлення', exact: true }).click()
  await page.getByLabel('Повідомлення', { exact: true }).last().fill('Дитяча кімната чекає на батьків Марка')
  await shot(page, 'alert')
  await page.getByRole('button', { name: 'Показати', exact: true }).click()
  await output.locator('.alert').getByText('Дитяча кімната').waitFor()
  await page.waitForTimeout(500)
  await shot(output, 'output-alert')
  await page.getByRole('button', { name: 'Прибрати повідомлення' }).click()
  await output.locator('.alert').waitFor({ state: 'detached' })
})

await step('другий екран: зала і сцена', async () => {
  // Другого монітора в тестовому середовищі немає, тому підставляємо його в список екранів.
  await app.evaluate(({ screen, BrowserWindow }) => {
    const real = screen.getAllDisplays.bind(screen)
    const { x, y, width } = screen.getPrimaryDisplay().bounds
    const bounds = { x: x + width, y, width: 1280, height: 720 }
    screen.getAllDisplays = () => [...real(), { ...real()[0], id: 777, label: 'Проєктор', bounds, size: { width: 1280, height: 720 } }]
    BrowserWindow.getAllWindows().forEach((w) => w.emit('moved'))
  })
  await page.getByRole('button', { name: 'Екрани', exact: true }).click()
  const select = page.getByLabel('Що показувати на екрані Проєктор')
  for (const [role, sel] of [['main', '.stage'], ['stage', '.confidence']]) {
    const opened = app.waitForEvent('window')
    await select.selectOption(role)
    const w = await opened
    await w.locator(sel).getByText(/grace|довгий/i).first().waitFor()
    await w.waitForTimeout(500)
    await inside(w.locator('.slide-text').last(), role)
    await shot(w, `display-${role}`)
  }
  if (process.platform === 'linux') {
    const b = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getBounds()))
    assert.ok(b.some((r) => r.width === 1280 && r.height === 720), JSON.stringify(b))
  }
  await shot(page, 'displays')
  await select.selectOption('')
  await page.keyboard.press('Escape')
})

await step('план зберігається після перезапуску', async () => {
  await page.getByRole('tab', { name: 'План' }).click()
  assert.equal(await page.locator('.plan li').count(), 2)
  await page.locator('.plan li').nth(1).dragTo(page.locator('.plan li').nth(0))
  await page.locator('.plan li').first().getByText('Івана 3:16–17').waitFor()
  await shot(page, 'plan')
  await app.close()
  ;({ app, page } = await launch())
  await page.locator('.plan li').first().getByText('Івана 3:16–17').click()
  await page.locator('.slide.in-range').first().waitFor()
  await page.keyboard.press('ArrowRight')
  await page.locator('.slide.live.in-range').waitFor()
})

await step('імпорт .txt, теки з модулями та помилка в перекладі', async () => {
  const done = () => page.getByRole('button', { name: 'Готово' }).click()
  const commit = () => page.getByRole('button', { name: /Імпортувати вибране/ }).click()
  const txt = join(dir, 'Нова.txt')
  writeFileSync(txt, '\uFEFFРядок один\r\n\r\nРядок два')
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await pick(app, [txt])
  await page.getByRole('button', { name: 'Імпорт' }).click()
  await page.getByLabel('Окремі пісні').check()
  await commit()
  await page.getByText('Додано пісень: 1').waitFor()
  await done()
  await page.getByRole('heading', { name: 'Нова' }).waitFor()
  assert.equal(await page.locator('.slide').count(), 2)

  const mod = join(dir, 'Modules', 'TP')
  mkdirSync(mod, { recursive: true })
  writeFileSync(join(mod, 'bibleqt.ini'), 'BibleName = Наш переклад\nBibleShortName = НП\nChapterSign = <h4>\nVerseSign = <p>\nPathName = j.htm\nFullName = Від Івана\nChapterQty = 21\n')
  writeFileSync(join(mod, 'j.htm'), '<h4>1</h4><p>1 На початку було Слово')
  const db = new DatabaseSync(join(dir, 'Modules', 'other.SQLite3'))
  db.exec("CREATE TABLE info (name TEXT, value TEXT); CREATE TABLE verses (book_number NUMERIC, chapter NUMERIC, verse NUMERIC, text TEXT); INSERT INTO info VALUES ('description','Друга база'); INSERT INTO verses VALUES (500,1,1,'Слово з бази')")
  db.close()
  await pick(app, [join(dir, 'Modules')])
  await openSettings('Дані')
  await page.getByRole('button', { name: 'Вибрати теку VisioBible' }).click()
  await page.getByLabel('Друга база').check()
  await page.getByLabel('Наш переклад').check()
  await shot(page, 'import-review')
  await commit()
  await page.getByText('Друга база').waitFor()
  await shot(page, 'imported')
  await done()
  await page.getByRole('tab', { name: 'Біблія' }).click()
  for (const [name, text] of [['Друга база', 'Слово з бази'], ['Наш переклад', 'На початку було Слово']]) {
    await page.getByLabel('Переклад', { exact: true }).selectOption({ label: name })
    await page.getByRole('button', { name: 'Івана', exact: true }).click()
    await page.locator('.slide').getByText(text).waitFor()
  }
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0 })
  })
  await page.getByRole('button', { name: 'Керувати перекладами' }).click()
  await shot(page, 'translations')
  await page.getByRole('button', { name: 'Видалити переклад Наш переклад' }).click()
  await page.getByText('Наш переклад', { exact: true }).first().waitFor({ state: 'detached' }).catch(() => {})
  await page.keyboard.press('Escape')
  await page.getByRole('option', { name: 'Наш переклад' }).waitFor({ state: 'detached' })

  const bad = join(dir, 'bad.json')
  writeFileSync(bad, '{"books":[]}')
  await pick(app, [bad])
  await page.getByRole('button', { name: 'Керувати перекладами' }).click()
  await page.getByRole('button', { name: 'Додати переклад' }).click()
  await page.getByText('66 книг').waitFor()
  await done()
})

await step('архів із даними VisioBible, пісня за номером', async () => {
  const done = () => page.getByRole('button', { name: 'Готово' }).click()
  const commit = () => page.getByRole('button', { name: /Імпортувати вибране/ }).click()
  const zip = join(dir, 'VisioBible_data.zip')
  const verses = Array.from({ length: 18 }, (_, i) => ({ n: i + 1, text: `Вірш ${i + 1} про любов Божу до світу` }))
  const bible = { key: 'og', title: 'Огієнко (Біблія)', books: [{ no: 43, name: 'Івана', chapters: [1, 2, 3].map((n) => ({ n, verses })) }] }
  const songs = {
    module: 'p', title: 'ПСАЛМОСПIВИ 2000',
    songs: Array.from({ length: 300 }, (_, i) => ({ idx: i + 1, title: `Пісня ${i + 1}`, tune: '$TUNE$=\r\n', chunks: [{ type: 'Куплет', text: 'Отче небесний, Боже\r\nМогутній, Ти\r\nУтішитель' }] }))
  }
  writeFileSync(zip, zipSync({ 'd/bible/og.json': strToU8(JSON.stringify(bible)), 'd/songs/p.json': strToU8(JSON.stringify(songs)), 'd/bible.sqlite': strToU8('x') }))
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await pick(app, [zip])
  await page.getByRole('button', { name: 'Імпорт' }).click()
  await commit()
  await page.getByText('Додано пісень: 300').waitFor()
  await done()
  await page.getByLabel('Пошук пісень').fill('217')
  await page.locator('.list li').first().getByText('Пісня 217').click()
  await page.getByRole('heading', { name: '217. Пісня 217' }).waitFor()
  await page.locator('.slide').getByText('Отче небесний, Боже Могутній,').waitFor()
  await shot(page, 'songs-many')
})

await step('імпортоване лишається після перезапуску', async () => {
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await page.getByLabel('Пошук пісень').fill('217')
  await page.locator('.list li').first().getByText('Пісня 217').waitFor()
  await page.getByRole('tab', { name: 'Біблія' }).click()
  await page.getByRole('option', { name: 'Огієнко', exact: true }).first().waitFor({ state: 'attached' })
})

await step('два переклади, кілька віршів разом, історія', async () => {
  await page.getByRole('tab', { name: 'Біблія' }).click()
  await page.getByLabel('Переклад', { exact: true }).selectOption({ label: 'Огієнко' })
  await page.getByLabel('Другий переклад').selectOption({ label: '+ King James Version' })
  await page.getByLabel('Пошук у Біблії').fill('Ів 3:16-17')
  await page.keyboard.press('Enter')
  const s = page.locator('.slide.in-range').first()
  await s.getByText('For God so loved').waitFor()
  await s.getByText('16 Вірш 16').waitFor()
  await s.click()
  await page.waitForTimeout(500)
  await shot(page, 'two')
  await page.getByRole('radio', { name: 'По віршу' }).click()
  await page.getByRole('button', { name: '16: показати' }).click()
  await page.getByRole('button', { name: '18: показати' }).click({ modifiers: ['Shift'] })
  await page.getByRole('heading', { name: 'Івана 3:16–18' }).waitFor()
  await page.getByRole('radio', { name: 'Історія показу' }).click()
  await page.locator('.list').getByText('Івана 3:16', { exact: true }).waitFor()
  await page.getByRole('radio', { name: 'Книги' }).click()
  await page.getByLabel('Другий переклад').selectOption('')
})

await step('швидкий пошук: пісня за рядком, вірш за словами', async () => {
  const monitor = page.locator('.monitor [data-live-body]')
  const input = page.getByRole('combobox', { name: 'Швидкий пошук' })
  await page.keyboard.press('Control+KeyK')
  await input.fill('світлом науки')
  await page.getByRole('option', { name: /Боже великий/ }).waitFor()
  await page.keyboard.press('Shift+Enter')
  await monitor.getByText('Світлом науки').waitFor()
  await page.keyboard.press('Control+KeyK')
  await input.fill('for God so loved')
  await page.getByRole('option', { name: /Івана 3:16 · KJV/ }).waitFor()
  await shot(page, 'search')
  await page.keyboard.press('Enter')
  await page.locator('.slide.in-range').getByText('For God so loved').waitFor()
  await monitor.getByText('Світлом науки').waitFor()
  await page.keyboard.press('Control+KeyK')
  await input.fill('John 3:16')
  await page.getByRole('option', { name: /Івана 3:16/ }).waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+Enter')
  await monitor.getByText('Вірш 16 про любов').waitFor()
  // Вкладка «Біблія»: Enter відкриває, другий Enter показує
  await page.getByLabel('Пошук у Біблії').fill('God sent not his Son into the world')
  await page.locator('.list').getByText('Івана 3:17 · KJV').waitFor()
  await page.keyboard.press('Enter')
  await page.locator('.slide.in-range').getByText('For God sent not').waitFor()
  await monitor.getByText('Вірш 16 про любов').waitFor()
  await page.keyboard.press('Enter')
  await monitor.getByText('For God sent not').waitFor()
  await page.getByLabel('Пошук у Біблії').fill('')
})

await step('конструктор слайдів', async () => {
  await page.getByRole('tab', { name: 'Слайди' }).click()
  await page.getByRole('button', { name: 'Нові слайди' }).click()
  await page.getByLabel('Назва слайдів').fill('Проповідь')
  await page.locator('[data-handle=text]').first().click()
  await page.locator('.editor-props textarea').fill('Віра, надія, любов')
  await page.getByRole('button', { name: 'Коло', exact: true }).click()
  const el = page.locator('[data-handle=shape]')
  const before = await el.boundingBox()
  await page.mouse.move(before.x + 20, before.y + 40)
  await page.mouse.down()
  await page.mouse.move(before.x - 200, before.y + 60, { steps: 5 })
  await page.mouse.up()
  const after = await el.boundingBox()
  assert.ok(after.x < before.x - 150, 'елемент має переміститися')
  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await page.getByRole('button', { name: 'Дві колонки' }).click()
  await shot(page, 'editor')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByRole('heading', { name: 'Проповідь' }).waitFor()
  assert.equal(await page.locator('.slide').count(), 2)
  await page.getByRole('button', { name: '1: показати' }).click()
  await page.locator('.monitor [data-live-body]').getByText('Віра, надія, любов').waitFor()
})

await step('перемикання мови інтерфейсу', async () => {
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  await page.getByRole('radio', { name: 'English' }).click()
  await page.getByRole('heading', { name: 'Settings' }).waitFor()
  const cyrillic = async (where) => (await page.locator(where).innerText()).match(/[^\n]*[а-яіїєґ][^\n]*/gi)?.filter((l) => !/Українська|Світло|“Наступний слайд”|ПСАЛМОСПІВИ|Нова тема|Огієнко|Друга база/.test(l)) ?? []
  for (const tab of ['Slides', 'Bible', 'Songs', 'Screens', 'Listening', 'Keys', 'Data', 'General']) {
    await section(tab)
    assert.deepEqual(await cyrillic('dialog'), [], tab)
  }
  await shot(page, 'english')
  await page.keyboard.press('Escape')
  assert.deepEqual(await cyrillic('.topbar'), [])
  for (const tab of ['Plan', 'Songs', 'Bible', 'Slides', 'Media']) await page.getByRole('tab', { name: tab }).click()
  await page.getByRole('tab', { name: 'Bible' }).click()
  assert.deepEqual(await cyrillic('.books'), [])
  await page.waitForTimeout(200)
  await app.close()
  ;({ app, page } = await launch())
  await page.getByRole('tab', { name: 'Songs' }).waitFor()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('radio', { name: 'Українська' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Слайди' }).click()
  await page.getByRole('button', { name: /Проповідь/ }).click()
  await page.getByRole('button', { name: '1: показати' }).click()
  await page.locator('.monitor [data-live-body]').getByText('Віра, надія, любов').waitFor()
})

await step('призначення клавіш', async () => {
  const row = (id) => page.locator(`[data-action=${id}]`)
  const black = page.locator('.monitor .black')
  await openSettings('Клавіші')
  await row('black').getByRole('button', { name: /Додати клавішу/ }).click()
  await page.getByText('Натисніть клавішу').waitFor()
  await page.keyboard.press('Escape')
  await page.getByText('Натисніть клавішу').waitFor({ state: 'detached' })
  await row('black').waitFor()
  await row('black').getByRole('button', { name: /Додати клавішу/ }).click()
  await page.keyboard.press('Control+KeyC')
  await page.getByText('потрібна самій програмі').waitFor()
  await page.keyboard.press('KeyC')
  await page.getByText('C тепер виконує «Чорний екран»').waitFor()
  assert.equal(await row('clear').locator('.keycap').count(), 1)
  await row('next').getByRole('button', { name: /Додати клавішу/ }).click()
  await page.keyboard.press('F8')
  await row('next').getByText('F8').waitFor()
  await shot(page, 'keys')
  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyC')
  await page.locator('.monitor .black.on').waitFor({ state: 'attached' })
  await page.keyboard.press('F8')
  await page.locator('.monitor .black:not(.on)').waitFor({ state: 'attached' })
  await openSettings('Клавіші')
  await page.getByRole('button', { name: 'Повернути всі типові' }).click()
  await row('black').locator('.keycap').nth(1).waitFor({ state: 'detached' })
  assert.equal(await row('clear').locator('.keycap').count(), 2)
  await page.keyboard.press('Escape')
})

await step('налаштування діють: масштаб, розмір тексту, поля', async () => {
  await openSettings('Слайди')
  await shot(page, 'settings-slides')
  const words = page.locator('.monitor .slide-text .words, .monitor .el-text .words').first()
  await page.getByRole('radio', { name: 'Шторка' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await page.getByLabel('Пошук пісень').fill('Нова')
  await page.locator('.list li').first().click()
  await page.getByRole('button', { name: /показати/ }).first().click()
  await page.waitForTimeout(600)
  const before = parseFloat(await words.evaluate((e) => getComputedStyle(e).fontSize))
  await openSettings('Слайди')
  await page.getByLabel(/Найбільший шрифт/).fill('8')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const after = parseFloat(await words.evaluate((e) => getComputedStyle(e).fontSize))
  assert.ok(after < before * 0.6, `${before} → ${after}`)
  await openSettings('Загальне')
  await page.getByLabel(/Масштаб пульта/).fill('1.2')
  await page.waitForTimeout(200)
  const box = await page.locator('.app').boundingBox()
  const size = await page.evaluate(() => [innerWidth, innerHeight])
  assert.ok(Math.abs(box.width - size[0]) < 2 && Math.abs(box.height - size[1]) < 2, JSON.stringify([box, size]))
  await page.getByLabel(/Масштаб пульта/).fill('1')
  await page.keyboard.press('Escape')
})

await step('резервна копія, видалення пісенника, відновлення', async () => {
  const file = join(dir, 'copy.svitlo')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, file)
  await openSettings('Дані')
  await page.getByRole('button', { name: 'Зберегти копію' }).click()
  await page.getByText('Копію збережено').waitFor()
  await section('Пісні')
  await shot(page, 'settings-songs')
  await page.getByRole('button', { name: 'Видалити пісенник «ПСАЛМОСПІВИ 2000»' }).click()
  await page.getByRole('button', { name: 'Видалити пісенник «ПСАЛМОСПІВИ 2000»' }).waitFor({ state: 'detached' })
  await pick(app, [file])
  await section('Дані')
  await page.getByRole('button', { name: 'Відновити з копії' }).click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  await page.getByLabel('Пошук пісень').fill('217')
  await page.locator('.list li').first().getByText('Пісня 217').waitFor()
  await page.getByRole('tab', { name: 'Слайди' }).click()
  await page.getByRole('button', { name: /Проповідь/ }).click()
  await page.getByRole('button', { name: '1: показати' }).click()
  await page.locator('.monitor [data-live-body]').getByText('Віра, надія, любов').waitFor()
})

await step('титри для OBS', async () => {
  const port = 20000 + Math.floor(Math.random() * 20000)
  await openSettings('Екрани')
  await page.getByLabel('Передавати текст в OBS', { exact: false }).check()
  await page.getByLabel('Порт').fill(String(port))
  await page.getByLabel('Порт').blur()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const live = await (await fetch(`http://localhost:${port}/api/live`)).json()
  assert.match(live.text, /Віра, надія, любов/)
  assert.match(await (await fetch(`http://localhost:${port}/`)).text(), /EventSource/)
})

await step('слухання: посилання, цитати, режими, команди, пауза під час пісні', async () => {
  const monitor = page.locator('.monitor [data-live-body]')
  await page.getByRole('button', { name: 'Слухати' }).click()
  await page.getByText('Спершу введіть ключ').waitFor()
  await page.getByRole('button', { name: 'Налаштування слухання' }).click()
  await page.getByLabel('Ключ Deepgram').fill('test-key')
  await page.getByRole('button', { name: 'Зберегти ключ' }).click()
  await page.getByText('Ключ додано').waitFor()
  await shot(page, 'speech-settings')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Слухати' }).click()
  await page.getByRole('button', { name: /Зупинити.*Слухаю/ }).waitFor()
  await page.waitForTimeout(700)
  assert.ok(audioBytes > 6000, `звук має надходити: ${audioBytes}`)
  const card = (text) => page.locator('.found li').filter({ hasText: text })
  const settings = async (fn) => {
    await page.getByRole('button', { name: 'Налаштування слухання' }).click()
    await fn()
    await page.keyboard.press('Escape')
  }
  // Проміжний текст: пропозиція з'являється, коли повторилася двічі
  say('Відкриймо Євангеліє від Івана, третій розділ', false)
  say('Відкриймо Євангеліє від Івана, третій розділ', false)
  await card('Івана 3').waitFor()
  say('Відкриймо Євангеліє від Івана, третій розділ,')
  say('і прочитаємо шістнадцятий вірш.')
  await card('Івана 3:16').getByText('точно').waitFor()
  await card('Івана 3:16').getByText('Вірш 16 про любов').waitFor()
  await card('Івана 3:16').getByText('Огієнко').waitFor()
  await monitor.getByText('Віра, надія').waitFor()
  await shot(page, 'listening')
  await card('Івана 3:16').getByRole('button', { name: 'Вивести' }).click()
  await monitor.getByText('Вірш 16 про любов').waitFor()

  // Цитати типово вимкнено
  say('and we know that all things work together for good to them that love God')
  await page.waitForTimeout(700)
  assert.equal(await card('Римлян').count(), 0)
  await settings(() => page.getByLabel(/Пропонувати цитати/).check())
  say('for he that eateth and drinketh unworthily eateth and drinketh damnation to himself')
  await card('1 Коринтян 11:29').getByText('ймовірно').waitFor()
  await card('1 Коринтян 11:29').getByRole('button', { name: /Відхилити/ }).click()
  await card('1 Коринтян 11:29').waitFor({ state: 'detached' })
  await monitor.getByText('Вірш 16 про любов').waitFor()
  await shot(page, 'detections')

  // Auto-show: із Safe Mode лише пропонує, без нього показує назване місце
  await settings(async () => {
    await page.getByRole('radio', { name: 'Показувати названі' }).click()
    await section('Загальне')
    await page.getByLabel(/лише подвійним натисканням/).check()
  })
  say('Івана 3:17')
  await card('Івана 3:17').waitFor()
  await page.waitForTimeout(400)
  await monitor.getByText('Вірш 16 про любов').waitFor()
  await settings(async () => {
    await section('Загальне')
    await page.getByLabel(/лише подвійним натисканням/).uncheck()
  })
  say('Івана 3:18')
  await monitor.getByText('Вірш 18 про любов').waitFor()

  // Голосова команда важливіша за посилання
  await settings(() => page.getByLabel('Голосові команди').check())
  say('Попередній вірш.')
  await monitor.getByText('Вірш 17 про любов').waitFor()

  // Під час пісні пропозицій немає
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await page.getByLabel('Пошук пісень').fill('217')
  await page.locator('.list li').first().click()
  await page.getByRole('button', { name: /показати/ }).first().click()
  await page.getByText('Пропозиції призупинено').waitFor()
  say('Івана 3:5')
  await page.waitForTimeout(500)
  assert.equal(await card('Івана 3:5').count(), 0)
  await page.keyboard.press('F1')
  await page.locator('.monitor [data-live-body]').waitFor({ state: 'detached' })
  say('Івана 3:6')
  await monitor.getByText('Вірш 6 про любов').waitFor()
  await page.keyboard.press('Control+Shift+KeyB')
  await page.locator('.monitor .black.on').waitFor({ state: 'attached' })
  await page.keyboard.press('Control+Shift+KeyB')
  await settings(() => page.getByRole('radio', { name: 'Вимкнено' }).click())
  say('Івана 3:7')
  await page.waitForTimeout(500)
  assert.equal(await card('Івана 3:7').count(), 0)
  await page.getByRole('button', { name: /Зупинити/ }).click()
  await page.getByRole('button', { name: 'Слухати' }).waitFor()
})

await app.close()
speechServer.close()
assert.deepEqual(problems, [], 'помилки в консолі')
console.log('Усе гаразд')
