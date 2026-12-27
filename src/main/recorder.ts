import { closeSync, existsSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { join } from 'node:path'

const HEADER = 44
/** Розмір у заголовку WAV має 32 біти. Далі пишемо наступний файл. */
const MAX_BYTES = 0xffffffff - 4096
/** Заголовок оновлюється приблизно раз на 5 секунд: після збою живлення файл однаково відтворюється. */
const REFRESH_MS = 5000

export function wavHeader(bytes: number, rate: number, channels: number): Buffer {
  const h = Buffer.alloc(HEADER)
  h.write('RIFF', 0, 'latin1')
  h.writeUInt32LE(bytes + HEADER - 8, 4)
  h.write('WAVEfmt ', 8, 'latin1')
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * channels * 2, 28)
  h.writeUInt16LE(channels * 2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36, 'latin1')
  h.writeUInt32LE(bytes, 40)
  return h
}

const two = (n: number): string => String(n).padStart(2, '0')

/** Пише PCM у WAV шматками: пам'ять не росте, скільки б не тривало служіння. */
export class Recorder {
  private fd: number | null = null
  private path = ''
  private bytes = 0
  private refreshed = 0
  private part = 1
  private total = 0
  private base = ''
  private rate = 0
  private channels = 0

  constructor(private max = MAX_BYTES) {}

  get active(): boolean {
    return this.fd !== null
  }

  start(dir: string, rate: number, channels: number, now = new Date()): string {
    if (this.fd !== null) this.stop()
    mkdirSync(dir, { recursive: true })
    this.rate = rate
    this.channels = channels
    const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
    this.base = join(dir, `Svitlo ${stamp}`)
    this.part = 1
    this.total = 0
    this.open()
    return this.path
  }

  private open(): void {
    let path = `${this.base}${this.part > 1 ? ` (${this.part})` : ''}.wav`
    // Наявний запис ніколи не перезаписуємо.
    while (existsSync(path)) path = `${this.base} (${++this.part}).wav`
    this.path = path
    this.fd = openSync(path, 'wx')
    this.bytes = 0
    this.refreshed = Date.now()
    writeSync(this.fd, wavHeader(0, this.rate, this.channels))
  }

  /** Кидає помилку, якщо диск повний або його від'єднали: запис до цього місця лишається цілим. */
  write(chunk: Uint8Array): void {
    if (this.fd === null) return
    if (this.bytes + chunk.byteLength > this.max) {
      this.finish()
      this.part++
      this.open()
    }
    writeSync(this.fd, chunk)
    this.bytes += chunk.byteLength
    this.total += chunk.byteLength
    if (Date.now() - this.refreshed > REFRESH_MS) {
      this.refreshed = Date.now()
      this.patch()
    }
  }

  private patch(): void {
    writeSync(this.fd!, wavHeader(this.bytes, this.rate, this.channels), 0, HEADER, 0)
  }

  private finish(): void {
    const fd = this.fd!
    try {
      this.patch()
    } finally {
      this.fd = null
      closeSync(fd)
    }
  }

  stop(): { path: string; seconds: number } | null {
    if (this.fd === null) return null
    this.finish()
    return { path: this.path, seconds: this.total / (this.rate * this.channels * 2) }
  }
}
