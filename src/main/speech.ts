import { t } from '../shared/i18n'
import terms from '../../docs/keyterms.txt?raw'
import type { SpeechEvent } from '../shared/types'

const HOST = 'api.deepgram.com'
const MAX_KEYTERMS = 100
/** Терміни з docs/keyterms.txt; коментарі та порожні рядки пропускаються. */
export const KEYTERMS = [...new Set(terms.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')))].slice(0, MAX_KEYTERMS)
/** Deepgram обмежує ще й загальну довжину підказок. Якщо повний список не прийнято, пробуємо коротший. */
const ATTEMPTS = [KEYTERMS, KEYTERMS.slice(0, MAX_KEYTERMS / 2), []]

export function speechQuery(keyterms: string[]): URLSearchParams {
  const query = new URLSearchParams({
    model: 'nova-3', language: 'uk', encoding: 'linear16', sample_rate: '16000', channels: '1',
    interim_results: 'true', punctuate: 'true', endpointing: 'false'
  })
  // Саме keyterm: старіший keywords модель Nova-3 не підтримує.
  for (const k of keyterms) query.append('keyterm', k)
  return query
}

const RETRY = [1000, 2000, 4000, 8000, 15000]
/** 5 секунд звуку, доки з'єднання відновлюється */
const MAX_BUFFER = 5 * 16000 * 2

/** Однаковий для всіх рушіїв: пошук місць і панель не знають, хто розпізнає мову. */
export interface SpeechEngine {
  /** true: слухає; інакше причина вже надіслана подією */
  start(): Promise<boolean>
  /** 16 кГц, моно, 16 біт */
  audio(chunk: ArrayBuffer): void
  stop(): void
}

export class Speech implements SpeechEngine {
  private ws: WebSocket | null = null
  private run = 0
  private buffer: ArrayBuffer[] = []
  private buffered = 0

  constructor(
    private key: () => string | null,
    private emit: (e: SpeechEvent) => void,
    /** Адреса тестового сервера; приймається лише локальна */
    private testUrl = ''
  ) {
    if (testUrl && !/^ws:\/\/127\.0\.0\.1:\d+/.test(testUrl)) this.testUrl = ''
  }

  /** true: з'єднано; інакше причина вже надіслана через emit */
  async start(): Promise<boolean> {
    this.stop()
    const run = ++this.run
    const key = this.key()
    if (!key) return this.fail(t('listening.firstEnterADeepgramKey'))
    this.emit({ status: 'connecting' })
    if (!this.testUrl) {
      try {
        const r = await fetch(`https://${HOST}/v1/auth/token`, { headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(8000) })
        if (run !== this.run) return false
        if (r.status === 401 || r.status === 403) return this.fail(t('speech.deepgramDidNotAcceptThe'))
      } catch {
        if (run !== this.run) return false
        return this.fail(t('speech.noConnectionToDeepgramCheck'))
      }
    }
    for (const v of ATTEMPTS) {
      const ok = await this.connect(run, key, v)
      if (run !== this.run || ok) return ok && run === this.run
    }
    return this.fail(t('speech.couldNotStartRecognitionCheck'))
  }

  audio(chunk: ArrayBuffer): void {
    if (this.ws?.readyState === 1) {
      this.ws.send(chunk)
      return
    }
    this.buffer.push(chunk)
    this.buffered += chunk.byteLength
    while (this.buffered > MAX_BUFFER) this.buffered -= this.buffer.shift()!.byteLength
  }

  stop(): void {
    this.run++
    const ws = this.ws
    this.ws = null
    this.buffer = []
    this.buffered = 0
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'CloseStream' }))
    ws?.close()
    this.emit({ status: 'off' })
  }

  private fail(message: string): false {
    this.run++
    this.emit({ status: 'error', message })
    return false
  }

  private connect(run: number, key: string, keyterms: string[]): Promise<boolean> {
    const query = speechQuery(keyterms)
    // Заголовки в другому аргументі: розширення Node; ключ не потрапляє в адресу.
    const Socket = WebSocket as unknown as new (url: string, o: { headers: Record<string, string> }) => WebSocket
    const ws = new Socket(`${this.testUrl || `wss://${HOST}/v1/listen`}?${query}`, { headers: { Authorization: `Token ${key}` } })
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    return new Promise((resolve) => {
      let opened = false
      const timeout = setTimeout(() => ws.close(), 8000)
      ws.onopen = () => {
        clearTimeout(timeout)
        if (run !== this.run) return ws.close()
        opened = true
        for (const b of this.buffer) ws.send(b)
        this.buffer = []
        this.buffered = 0
        this.emit({ status: 'listening' })
        resolve(true)
      }
      ws.onmessage = (m) => {
        if (run !== this.run || typeof m.data !== 'string') return
        const d = JSON.parse(m.data)
        const text = d?.type === 'Results' ? d.channel?.alternatives?.[0]?.transcript : ''
        if (text) this.emit({ status: 'listening', text, final: !!d.is_final })
      }
      ws.onerror = () => {}
      ws.onclose = () => {
        clearTimeout(timeout)
        resolve(opened)
        if (opened && run === this.run) void this.reconnect(run, key, keyterms)
      }
    })
  }

  /** Зв'язок зник посеред служіння: пробуємо далі, доки оператор не вимкне. */
  private async reconnect(run: number, key: string, keyterms: string[]): Promise<void> {
    for (let i = 0; run === this.run; i++) {
      this.emit({ status: 'reconnecting', message: t('speech.theConnectionDroppedReconnecting') })
      await new Promise((r) => setTimeout(r, RETRY[Math.min(i, RETRY.length - 1)]))
      if (run !== this.run || (await this.connect(run, key, keyterms))) return
    }
  }
}
