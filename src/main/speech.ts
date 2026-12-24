import type { SpeechEvent } from '../shared/types'

const HOST = 'api.deepgram.com'
/** Підказки сервісу: назви книг і службові слова, які інакше плутаються зі схожими. */
const KEYTERMS = [
  'Буття', 'Второзаконня', 'Самуїлова', 'Хронік', 'Неемії', 'Естер', 'Йова', 'Псалом', 'Приповістей', 'Екклезіяста', 'Ісаї', 'Єремії',
  'Єзекіїля', 'Даниїла', 'Осії', 'Михея', 'Авакума', 'Софонії', 'Огія', 'Захарії', 'Малахії', 'Матвія', 'Марка', 'Луки', 'Івана',
  'Римлян', 'Коринтян', 'Галатів', 'Ефесян', 'Филип’ян', 'Колосян', 'Солунян', 'Тимофія', 'Филимона', 'Євреїв', 'Об’явлення', 'розділ', 'вірш'
]
const VARIANTS = [
  { model: 'nova-3', hints: true },
  { model: 'nova-3', hints: false },
  { model: 'nova-2', hints: false }
]
const RETRY = [1000, 2000, 4000, 8000, 15000]
/** 5 секунд звуку, доки з'єднання відновлюється */
const MAX_BUFFER = 5 * 16000 * 2

export class Speech {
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
    if (!key) return this.fail('Спершу введіть ключ Deepgram у налаштуваннях слухання.')
    this.emit({ status: 'connecting' })
    if (!this.testUrl) {
      try {
        const r = await fetch(`https://${HOST}/v1/auth/token`, { headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(8000) })
        if (run !== this.run) return false
        if (r.status === 401 || r.status === 403) return this.fail('Deepgram не прийняв ключ. Перевірте його в налаштуваннях слухання.')
      } catch {
        if (run !== this.run) return false
        return this.fail('Немає зв’язку з Deepgram. Перевірте інтернет.')
      }
    }
    for (const v of VARIANTS) {
      const ok = await this.connect(run, key, v)
      if (run !== this.run || ok) return ok && run === this.run
    }
    return this.fail('Не вдалося розпочати розпізнавання. Перевірте інтернет і кредит в акаунті Deepgram.')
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

  private connect(run: number, key: string, variant: (typeof VARIANTS)[number]): Promise<boolean> {
    const query = new URLSearchParams({
      model: variant.model, language: 'uk', encoding: 'linear16', sample_rate: '16000', channels: '1',
      interim_results: 'true', punctuate: 'true', endpointing: '300'
    })
    if (variant.hints) for (const k of KEYTERMS) query.append('keyterm', k)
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
        if (opened && run === this.run) void this.reconnect(run, key, variant)
      }
    })
  }

  /** Зв'язок зник посеред служіння: пробуємо далі, доки оператор не вимкне. */
  private async reconnect(run: number, key: string, variant: (typeof VARIANTS)[number]): Promise<void> {
    for (let i = 0; run === this.run; i++) {
      this.emit({ status: 'reconnecting', message: 'Зв’язок перервався, відновлюю…' })
      await new Promise((r) => setTimeout(r, RETRY[Math.min(i, RETRY.length - 1)]))
      if (run !== this.run || (await this.connect(run, key, variant))) return
    }
  }
}
