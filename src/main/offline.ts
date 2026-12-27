import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, type WriteStream } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { dirname, join, normalize, sep } from 'node:path'
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate'
import { utilityProcess, type UtilityProcess } from 'electron'
import { t } from '../shared/i18n'
import type { OfflineModel, SpeechEvent } from '../shared/types'
import type { SpeechEngine } from './speech'
import type { Out } from './vosk-worker'

const MODEL = {
  url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-small.zip',
  sha256: 'ee05b6a8c796c53c61cd1c821d38e897e5bd67b4d691d8797ec8f9e5100d4247',
  size: 143_900_000
}
const NAME = 'uk'

/** Без цих файлів Vosk не запуститься. Тека моделі в архіві має власну назву, її відкидаємо. */
const complete = (dir: string): boolean => existsSync(join(dir, 'am', 'final.mdl')) && existsSync(join(dir, 'conf', 'model.conf'))

/** Розпаковує потік .zip на диск частинами: у пам'яті не буває всього архіву. */
export async function unpackModel(source: AsyncIterable<Uint8Array>, target: string, onBytes: (n: number) => void = () => {}): Promise<string> {
  const temp = `${target}.tmp`
  await rm(temp, { recursive: true, force: true })
  mkdirSync(temp, { recursive: true })
  const hash = createHash('sha256')
  const writers: WriteStream[] = []
  let failure: Error | null = null
  const unzip = new Unzip((file) => {
    const inner = normalize(file.name).split(/[\\/]/).slice(1).join(sep)
    if (!inner || file.name.endsWith('/')) return
    const path = join(temp, inner)
    if (!path.startsWith(temp + sep)) {
      failure = new Error(t('offline.badArchive'))
      return
    }
    mkdirSync(dirname(path), { recursive: true })
    const out = createWriteStream(path)
    out.on('error', (e) => (failure ??= e))
    writers.push(out)
    file.ondata = (e, data, final) => {
      if (e) failure ??= e
      else if (data.length) out.write(data)
      if (final) out.end()
    }
    file.start()
  })
  unzip.register(UnzipInflate)
  unzip.register(UnzipPassThrough)
  try {
    let n = 0
    for await (const chunk of source) {
      hash.update(chunk)
      onBytes((n += chunk.length))
      // Дрібними частинами, щоб пульт не завмирав під час розпакування.
      for (let i = 0; i < chunk.length; i += 65536) {
        unzip.push(chunk.subarray(i, i + 65536), false)
        if (failure) throw failure
      }
      const busy = writers.find((w) => w.writableNeedDrain)
      if (busy) await once(busy, 'drain')
      else await new Promise((r) => setImmediate(r))
    }
    unzip.push(new Uint8Array(0), true)
    await Promise.all(writers.map((w) => (w.closed ? undefined : once(w.end(), 'close'))))
    if (failure) throw failure
    if (!complete(temp)) throw new Error(t('offline.badArchive'))
    return hash.digest('hex')
  } catch (e) {
    for (const w of writers) w.destroy()
    await rm(temp, { recursive: true, force: true })
    throw e
  }
}

/** Українська модель Vosk на диску: завантаження, встановлення з файлу, видалення. */
export class OfflineModels {
  private progress: number | null = null
  constructor(
    private root: string,
    readonly lib: string,
    private changed: (m: OfflineModel) => void,
    private url = MODEL.url
  ) {}

  get dir(): string {
    return this.root
  }
  state(): OfflineModel {
    return {
      installed: complete(join(this.root, NAME)),
      supported: existsSync(this.lib) && readdirSync(this.lib).some((f) => f.startsWith('libvosk.')),
      progress: this.progress
    }
  }
  private report(progress: number | null): void {
    if (progress !== null && this.progress !== null && progress !== 0 && progress - this.progress < 0.01) return
    this.progress = progress
    this.changed(this.state())
  }

  /** file: архів, завантажений на іншому комп'ютері; для зал без інтернету. */
  async install(file?: string): Promise<OfflineModel> {
    if (this.progress !== null) return this.state()
    this.report(0)
    const target = join(this.root, NAME)
    try {
      let source: AsyncIterable<Uint8Array>
      let size: number
      if (file) {
        size = (await stat(file)).size
        source = createReadStream(file)
      } else {
        const r = await fetch(this.url).catch(() => null)
        if (!r?.ok || !r.body) throw new Error(t('offline.noDownload'))
        size = Number(r.headers.get('content-length')) || MODEL.size
        source = r.body as unknown as AsyncIterable<Uint8Array>
      }
      const sum = await unpackModel(source, target, (n) => this.report(Math.min(0.99, n / size)))
      if (!file && sum !== MODEL.sha256) {
        await rm(`${target}.tmp`, { recursive: true, force: true })
        throw new Error(t('offline.badArchive'))
      }
      await rm(target, { recursive: true, force: true })
      await rename(`${target}.tmp`, target)
    } finally {
      this.report(null)
    }
    return this.state()
  }

  async remove(): Promise<OfflineModel> {
    await rm(join(this.root, NAME), { recursive: true, force: true })
    this.changed(this.state())
    return this.state()
  }
}

const MAX_WAITING = 100

/** Розпізнавання на цьому комп'ютері. Звук нікуди не надсилається. */
export class OfflineSpeech implements SpeechEngine {
  private child: UtilityProcess | null = null
  private ready = false
  /** Звук, що надійшов, доки модель завантажується */
  private waiting: Uint8Array[] = []

  constructor(
    private models: OfflineModels,
    private script: string,
    private emit: (e: SpeechEvent) => void
  ) {}

  start(): Promise<boolean> {
    this.stop()
    const { installed, supported } = this.models.state()
    if (!supported || !installed) {
      this.emit({ status: 'error', message: t(supported ? 'offline.noModel' : 'offline.unsupported') })
      return Promise.resolve(false)
    }
    this.emit({ status: 'connecting' })
    const child = utilityProcess.fork(this.script, [], { serviceName: 'Svitlo speech' })
    this.child = child
    return new Promise((resolve) => {
      const fail = (): void => {
        if (this.child !== child) return resolve(false)
        this.child = null
        child.kill()
        this.emit({ status: 'error', message: t('offline.crashed') })
        resolve(false)
      }
      child.on('message', (m: Out) => {
        if (this.child !== child) return
        if (m.type === 'text') this.emit({ status: 'listening', text: m.text, final: m.final })
        else if (m.type === 'error') {
          console.error('Vosk:', m.message)
          fail()
        } else {
          this.ready = true
          for (const pcm of this.waiting.splice(0)) child.postMessage({ type: 'audio', pcm })
          this.emit({ status: 'listening' })
          resolve(true)
        }
      })
      child.on('exit', fail)
      child.postMessage({ type: 'load', lib: this.models.lib, root: this.models.dir, model: NAME })
    })
  }

  audio(chunk: ArrayBuffer): void {
    if (!this.child) return
    const pcm = new Uint8Array(chunk)
    if (this.ready) this.child.postMessage({ type: 'audio', pcm })
    else if (this.waiting.push(pcm) > MAX_WAITING) this.waiting.shift()
  }

  stop(): void {
    const child = this.child
    this.child = null
    this.ready = false
    this.waiting = []
    child?.kill()
    this.emit({ status: 'off' })
  }
}
