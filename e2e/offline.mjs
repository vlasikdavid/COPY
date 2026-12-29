// Справжнє розпізнавання без інтернету: модель Vosk, синтезована фраза замість мікрофона, картка вірша на екрані.
// xvfb-run -a node e2e/offline.mjs [шлях до vosk-model-small-uk-v3-small.zip]; без шляху модель завантажує сама програма.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

// Кирилиця в шляху навмисно: так виглядають теки користувачів Windows.
const dir = join(mkdtempSync(join(tmpdir(), 'svitlo-offline-')), 'Давид')
mkdirSync(join(dir, 'записи'), { recursive: true })
const speech = fileURLToPath(new URL('fixtures/ivana.wav', import.meta.url))
const args = [...(process.env.APP ? [] : ['.']), `--user-data-dir=${join(dir, 'data')}`, '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${speech}`]
if (process.platform === 'linux') args.push('--no-sandbox')
// На Mac аудіослужба працює в ізоляції й не може прочитати файл, що замінює мікрофон. Лише для тесту.
if (process.platform === 'darwin') args.push('--disable-features=AudioServiceSandbox')
const app = await _electron.launch({ args, executablePath: process.env.APP })
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const page = await app.firstWindow()
app.context().setDefaultTimeout(10_000)
try {
  await page.getByRole('button', { name: 'Пізніше' }).click()
  await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
  const section = (name) => page.locator('.settings nav').getByRole('button', { name, exact: true }).click()
  await section('Слухання')
  await page.getByRole('radio', { name: 'Локально (офлайн)' }).click()
  const choose = (path) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, path)
  if (process.argv[2]) {
    await choose(resolve(process.argv[2]))
    await page.getByRole('button', { name: 'Вибрати архів моделі' }).click()
  } else await page.getByRole('button', { name: 'Завантажити модель' }).click()
  // 137 МБ із чужого сайту: у повільні години він віддає близько 300 КБ за секунду
  await page.getByText('Модель установлено').waitFor({ timeout: 900_000 })
  console.log('✓ модель установлено')
  if (shots) await page.screenshot({ path: join(shots, 'offline-settings.png') })
  await section('Аудіо')
  await choose(join(dir, 'записи'))
  await page.getByRole('button', { name: 'Вибрати теку для записів' }).click()
  await page.getByText(join(dir, 'записи')).waitFor()
  await page.keyboard.press('Escape')

  await app.evaluate(({ session }) => session.defaultSession.enableNetworkEmulation({ offline: true }))
  await page.getByRole('button', { name: 'Записувати' }).click()
  await page.getByRole('button', { name: 'Слухати' }).click()
  await page.getByRole('button', { name: /Зупинити.*Слухаю/ }).waitFor({ timeout: 40_000 })
  await page.locator('.transcript').getByText(/івана третій розділ шістнадцят/).waitFor({ timeout: 40_000 })
  console.log('✓ текст без інтернету')
  await page.locator('.found li').filter({ hasText: 'Івана 3:16' }).waitFor({ timeout: 40_000 })
  console.log('✓ вірш у панелі')
  if (shots) await page.screenshot({ path: join(shots, 'offline.png') })
  await page.locator('.found li').filter({ hasText: 'Івана 3:16' }).getByRole('button', { name: 'Вивести' }).click()
  await page.locator('.monitor [data-live-body]').getByText('полюбив').waitFor()
  await page.locator('button.record').click()
  await page.getByText('Запис збережено').waitFor()
  const [name] = readdirSync(join(dir, 'записи'))
  const wav = readFileSync(join(dir, 'записи', name))
  assert.ok(wav.readUInt32LE(40) / wav.readUInt32LE(28) > 5)
  console.log('✓ запис і розпізнавання одночасно')
  await page.getByRole('button', { name: /Зупинити/ }).click()
  await page.getByRole('button', { name: 'Слухати' }).waitFor()
} catch (e) {
  // Чи доходив звук узагалі: відрізняє мовчання входу від збою розпізнавання.
  for (const f of readdirSync(join(dir, 'записи'))) {
    const wav = readFileSync(join(dir, 'записи', f))
    let peak = 0
    for (let i = 44; i + 1 < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)))
    console.error(`запис: ${wav.length} байтів, найгучніше ${peak} з 32767`)
  }
  console.error(await page.locator('.listening').innerText().catch(() => ''))
  if (shots) await page.screenshot({ path: join(shots, 'offline-failure.png') }).catch(() => {})
  throw e
} finally {
  await app.close()
}
console.log('Усе гаразд')
