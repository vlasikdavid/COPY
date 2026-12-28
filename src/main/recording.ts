import { mkdirSync } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'

const HEADER = 44

export function wavHeader(rate: number, channels: number, bytes: number): Buffer {
  const b = Buffer.alloc(HEADER)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + bytes, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(channels, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * channels * 2, 28)
  b.writeUInt16LE(channels * 2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(bytes, 40)
  return b
}

const FLUSH_MS = 5000
/** Межа формату WAV: 4 ГБ, це понад 5 годин стерео */
const MAX_BYTES = 0xffffffff - 1024

/** Пише звук у файл потоком. Заголовок оновлюється щокілька секунд: після збою запис лишається придатним. */
export class WavWriter {
  path = ''
  private file: FileHandle | null = null
  private bytes = 0
  private flushed = 0
  private rate = 0
  private channels = 0
  private queue: Promise<void> = Promise.resolve()
  private failure: Error | null = null

  async start(folder: string, rate: number, channels: number, now = new Date()): Promise<string> {
    await this.stop()
    mkdirSync(folder, { recursive: true })
    const two = (n: number): string => String(n).padStart(2, '0')
    const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
    this.path = join(folder, `Svitlo ${stamp}.wav`)
    this.file = await open(this.path, 'wx')
    this.rate = rate
    this.channels = channels
    this.bytes = 0
    this.failure = null
    this.flushed = Date.now()
    await this.file.write(wavHeader(rate, channels, 0), 0, HEADER, 0)
    return this.path
  }

  /** Повертає помилку диска, якщо запис уже зламався. */
  write(chunk: ArrayBuffer): Error | null {
    const file = this.file
    if (!file || this.failure) return this.failure
    const data = Buffer.from(chunk)
    if (this.bytes + data.length > MAX_BYTES) return null
    const at = HEADER + this.bytes
    this.bytes += data.length
    const total = this.bytes
    const header = Date.now() - this.flushed > FLUSH_MS
    if (header) this.flushed = Date.now()
    this.queue = this.queue
      .then(async () => {
        await file.write(data, 0, data.length, at)
        if (header) await file.write(wavHeader(this.rate, this.channels, total), 0, HEADER, 0)
      })
      .catch((e: Error) => {
        this.failure = e
      })
    return null
  }

  async stop(): Promise<{ path: string; seconds: number } | null> {
    const file = this.file
    if (!file) return null
    this.file = null
    await this.queue
    await file.write(wavHeader(this.rate, this.channels, this.bytes), 0, HEADER, 0).catch(() => {})
    await file.close()
    if (this.failure) throw this.failure
    return { path: this.path, seconds: this.bytes / (this.rate * this.channels * 2) }
  }
}
