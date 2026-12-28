import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { gzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import { t } from '../shared/i18n'
import type { SpeechModel } from '../shared/types'

/** Офіційні українські моделі Vosk (Apache 2.0). Великі на 300+ МБ у вікно програми не вміщаються. */
const MODELS: Record<SpeechModel, { file: string; mb: number }> = {
  nano: { file: 'vosk-model-small-uk-v3-nano', mb: 74 },
  small: { file: 'vosk-model-small-uk-v3-small', mb: 133 }
}
const SITE = 'https://alphacephei.com/vosk/models'

/** Мінімальний tar: рушій Vosk у вікні читає саме tar.gz. */
export function tar(files: [string, Uint8Array][]): Buffer {
  const parts: Buffer[] = []
  for (const [name, data] of files) {
    const h = Buffer.alloc(512)
    h.write(name, 0, 100)
    h.write('0000644\0', 100)
    h.write('0000000\0', 108)
    h.write('0000000\0', 116)
    h.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124)
    h.write('00000000000\0', 136)
    h.write('        ', 148)
    h.write('0', 156)
    h.write('ustar\0' + '00', 257)
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148)
    parts.push(h, Buffer.from(data.buffer, data.byteOffset, data.byteLength), Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}

/** Архів моделі з сайту (zip) → tar.gz. Перевіряє, що це справді модель. */
export function convertModel(zip: Uint8Array): Buffer {
  const files = unzipSync(zip, { filter: (f) => !f.name.endsWith('/') && f.originalSize < 600_000_000 })
  const names = Object.keys(files)
  const root = names.find((n) => n.endsWith('am/final.mdl'))?.slice(0, -'am/final.mdl'.length)
  if (root === undefined || !names.some((n) => n === `${root}conf/model.conf`)) throw new Error(t('offline.badModel'))
  // Рушій очікує одну теку верхнього рівня.
  return gzipSync(tar(names.filter((n) => n.startsWith(root)).map((n) => [`model/${n.slice(root.length)}`, files[n]])), { level: 1 })
}

export class Models {
  private abort: AbortController | null = null
  constructor(private dir: string) {}

  path = (m: SpeechModel): string => join(this.dir, `${m}.tar.gz`)
  list(): Record<SpeechModel, { installed: boolean; mb: number }> {
    return Object.fromEntries(Object.entries(MODELS).map(([k, v]) => [k, { installed: existsSync(this.path(k as SpeechModel)), mb: v.mb }])) as Record<SpeechModel, { installed: boolean; mb: number }>
  }

  async download(m: SpeechModel, progress: (share: number) => void): Promise<void> {
    this.cancel()
    const abort = (this.abort = new AbortController())
    mkdirSync(this.dir, { recursive: true })
    const tmp = join(this.dir, `${m}.zip.part`)
    try {
      const r = await fetch(`${SITE}/${MODELS[m].file}.zip`, { signal: abort.signal })
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
      const total = Number(r.headers.get('content-length')) || MODELS[m].mb * 1e6
      let got = 0
      const body = Readable.fromWeb(r.body as never)
      body.on('data', (c: Buffer) => progress(Math.min(0.99, (got += c.length) / total)))
      await pipeline(body, createWriteStream(tmp), { signal: abort.signal })
      if (r.headers.get('content-length') && statSync(tmp).size !== total) throw new Error('incomplete')
      await this.install(m, tmp)
      progress(1)
    } catch (e) {
      if (abort.signal.aborted) throw new Error(t('offline.cancelled'), { cause: e })
      throw e instanceof Error && e.message === t('offline.badModel') ? e : new Error(t('offline.downloadFailed'), { cause: e })
    } finally {
      rmSync(tmp, { force: true })
      if (this.abort === abort) this.abort = null
    }
  }

  /** Для комп'ютера без інтернету: архів моделі, принесений на флешці. */
  async install(m: SpeechModel, zip: string): Promise<void> {
    mkdirSync(this.dir, { recursive: true })
    const data = convertModel(readFileSync(zip))
    await writeFile(`${this.path(m)}.tmp`, data)
    await rename(`${this.path(m)}.tmp`, this.path(m))
  }

  cancel(): void {
    this.abort?.abort()
  }
  remove(m: SpeechModel): void {
    rmSync(this.path(m), { force: true })
  }
  /** Залишки перерваного завантаження */
  tidy(): void {
    if (existsSync(this.dir)) for (const f of readdirSync(this.dir)) if (/\.(part|tmp)$/.test(f)) rmSync(join(this.dir, f), { force: true })
  }
}
