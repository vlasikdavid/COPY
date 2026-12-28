// Windows: встановлює справжній інсталятор, оновлює програму з неї самої та перевіряє, що файли замінено, а програма відкрилася знову.
import assert from 'node:assert/strict'
import { execFileSync, execSync, spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { _electron } from 'playwright-core'

const exe = readdirSync('dist').find((f) => /win-x64\.exe$/.test(f))
const program = join(process.env.LOCALAPPDATA, 'Programs', 'svitlo', 'Svitlo.exe')
console.log('встановлення', exe)
assert.equal(spawnSync(join('dist', exe), ['/S'], { stdio: 'inherit' }).status, 0)
assert.ok(existsSync(program), program)

// Опис випуску з вигаданою версією; файл той самий, його суму програма звіряє по-справжньому.
const yml = readFileSync('dist/latest.yml', 'utf8').replace(/^version: .*/m, 'version: 99.0.0')
let served = 0
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
  if (name === 'latest.yml') return res.end(yml)
  const path = join('dist', name)
  if (!/^[\w. -]+$/.test(name) || !existsSync(path)) return res.writeHead(404).end()
  served++
  const size = statSync(path).size
  const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '')
  const [start, end] = m ? [Number(m[1]), Number(m[2])] : [0, size - 1]
  res.writeHead(m ? 206 : 200, { 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) })
  createReadStream(path, { start, end }).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const app = await _electron.launch({ executablePath: program, env: { ...process.env, SVITLO_UPDATE_URL: `http://127.0.0.1:${server.address().port}/` } })
const page = await app.firstWindow()
app.context().setDefaultTimeout(15_000)
await page.getByRole('button', { name: 'Пізніше' }).click()
await page.getByRole('button', { name: 'Налаштування', exact: true }).click()
await page.getByRole('button', { name: 'Перевірити оновлення' }).click()
await page.getByText('Вийшла версія 99.0.0').waitFor()
if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await page.screenshot({ path: join(process.env.SHOTS, 'update.png') }) }
await page.getByRole('button', { name: 'Завантажити оновлення' }).click()
await page.getByText('Версію 99.0.0 завантажено').waitFor({ timeout: 90_000 })
assert.ok(served > 0)
console.log('✓ завантажено і звірено')
// Видалений файл повернеться, лише якщо інсталятор справді відпрацював
const probe = join(process.env.LOCALAPPDATA, 'Programs', 'svitlo', 'resources', 'ocr', 'eng.traineddata.gz')
rmSync(probe)
const songs = join(process.env.APPDATA, 'svitlo', 'library.json')
const before = readFileSync(songs, 'utf8')
await page.getByRole('button', { name: 'Оновити й перезапустити' }).click().catch(() => {})
const running = () => execSync('tasklist /FI "IMAGENAME eq Svitlo.exe" /NH').toString().includes('Svitlo.exe')
for (let i = 0; i < 90 && !(existsSync(probe) && running()); i++) await new Promise((r) => setTimeout(r, 1000))
assert.ok(existsSync(probe), 'файли мають бути замінені')
console.log('✓ файли замінено')
await new Promise((r) => setTimeout(r, 4000))
assert.ok(running(), 'програма має відкритися знову')
assert.equal(readFileSync(songs, 'utf8').length > 100 && before.length > 100, true)
console.log('✓ відкрилася знову, дані на місці')
execFileSync('taskkill', ['/F', '/IM', 'Svitlo.exe'])
server.close()
process.exit(0)
