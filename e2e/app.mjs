// Запускає зібрану програму і проходить сценарій служіння. Linux: xvfb-run -a node e2e/app.mjs
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron } from 'playwright-core'

const dir = mkdtempSync(join(tmpdir(), 'svitlo-e2e-'))
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const problems = []

async function launch() {
  // APP: шлях до зібраної програми; без нього запускається out/
  const executablePath = process.env.APP
  const args = [...(executablePath ? [] : ['.']), `--user-data-dir=${join(dir, 'data')}`]
  if (process.platform === 'linux') args.push('--no-sandbox')
  const app = await _electron.launch({ args, executablePath })
  const watch = (w) => {
    w.on('pageerror', (e) => problems.push(e.message))
    w.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  }
  app.context().setDefaultTimeout(8000)
  app.on('window', watch)
  const page = await app.firstWindow()
  watch(page)
  await page.getByText('Світло', { exact: true }).waitFor()
  return { app, page }
}
const shot = async (page, name) => shots && page.screenshot({ path: join(shots, `${name}.png`) })
const step = async (name, fn) => {
  await fn()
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
const pick = (app, files) =>
  app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths })
  }, files)

let { app, page } = await launch()
let output
const live = () => output.locator('[data-live-body]')

await step('вивід у вікні', async () => {
  await page.getByRole('button', { name: 'Екрани' }).click()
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
  await page.getByRole('button', { name: 'Куплет 1: показати' }).click()
  await live().getByText('Дуже довгий').waitFor()
  await output.waitForTimeout(500)
  assert.ok((await inside(live().locator('.slide-text'), 'довгий куплет')) > 0.7)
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
  await live().getByText('Івана 3:16 · Куліш').waitFor()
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
  await page.getByRole('button', { name: 'Екрани' }).click()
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
  const txt = join(dir, 'Нова.txt')
  writeFileSync(txt, '\uFEFFРядок один\r\n\r\nРядок два')
  await page.getByRole('tab', { name: 'Пісні' }).click()
  await pick(app, [txt])
  await page.getByRole('button', { name: 'Імпорт' }).click()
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
  await page.getByRole('button', { name: 'Налаштування' }).click()
  await page.getByRole('button', { name: 'Вибрати теку VisioBible' }).click()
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
  await page.getByRole('button', { name: 'Видалити переклад' }).click()
  await page.getByRole('option', { name: 'Наш переклад' }).waitFor({ state: 'detached' })

  const bad = join(dir, 'bad.json')
  writeFileSync(bad, '{"books":[]}')
  await pick(app, [bad])
  await page.getByRole('button', { name: 'Додати переклад' }).click()
  await page.getByText('66 книг').waitFor()
  await done()
})

await app.close()
assert.deepEqual(problems, [], 'помилки в консолі')
console.log('Усе гаразд')
