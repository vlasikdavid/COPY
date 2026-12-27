// Завантажує бібліотеку розпізнавання Vosk (Apache-2.0) з PyPI у vendor/vosk/<система>. Контрольні суми зафіксовано.
// node scripts/fetch-vosk.mjs [mac|win|linux]: типово для поточної системи.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { unzipSync } from 'fflate'

const FILES = {
  mac: ['0.3.44', 'vosk-0.3.44-py3-none-macosx_10_6_universal2.whl', '029d0b3d6a5cff874c575b8a5814a4cccfb37608cff52e846c02a8c67a882801'],
  win: ['0.3.45', 'vosk-0.3.45-py3-none-win_amd64.whl', '6994ddc68556c7e5730c3b6f6bad13320e3519b13ce3ed2aa25a86724e7c10ac'],
  linux: ['0.3.45', 'vosk-0.3.45-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.whl', '25e025093c4399d7278f543568ed8cc5460ac3a4bf48c23673ace1e25d26619f']
}
const os = process.argv[2] ?? { darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform]
const [version, file, sha256] = FILES[os]
const dir = join('vendor', 'vosk', os)
const stamp = join(dir, '.sha256')
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== sha256) {
  const { urls } = await (await fetch(`https://pypi.org/pypi/vosk/${version}/json`)).json()
  const r = await fetch(urls.find((u) => u.filename === file).url)
  if (!r.ok) throw new Error(`${file}: ${r.status}`)
  const data = new Uint8Array(await r.arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${file}: контрольна сума не збігається`)
  mkdirSync(dir, { recursive: true })
  for (const [name, body] of Object.entries(unzipSync(data, { filter: (f) => /^vosk\/.*\.(so|dyld|dylib|dll)$/.test(f.name) }))) {
    // У пакеті для Mac бібліотека має незвичне розширення .dyld: інструменти підпису його не впізнають.
    writeFileSync(join(dir, basename(name).replace(/\.dyld$/, '.dylib')), body)
  }
  writeFileSync(stamp, sha256)
}
console.log(`Vosk для ${os}: ${dir}`)
