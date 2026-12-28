import { t } from '../../shared/i18n'
import type { Settings, SpeechEvent } from '../../shared/types'

/**
 * Спільний вигляд рушія розпізнавання. Рушій лише перетворює звук на текст;
 * пошук віршів і панель однакові для всіх і про рушій не знають.
 */
export interface SpeechEngine {
  /** false: не вдалося, причину вже надіслано в emit */
  start(): Promise<boolean>
  /** 16 кГц, моно, 16 біт */
  audio(pcm: ArrayBuffer): void
  stop(): Promise<void>
}
export type Emit = (e: SpeechEvent) => void

/** Deepgram: ключ і з'єднання живуть у головному процесі. */
class CloudEngine implements SpeechEngine {
  private off: () => void
  constructor(emit: Emit) {
    this.off = window.svitlo.onSpeech(emit)
  }
  async start(): Promise<boolean> {
    if (!(await window.svitlo.hasSpeechKey())) throw new Error(t('listening.firstEnterADeepgramKey'))
    return window.svitlo.startSpeech()
  }
  audio(pcm: ArrayBuffer): void {
    window.svitlo.speechAudio(pcm)
  }
  async stop(): Promise<void> {
    await window.svitlo.stopSpeech()
    this.off()
  }
}

interface VoskRecognizer {
  on(e: 'result' | 'partialresult', cb: (m: { result: { text?: string; partial?: string } }) => void): void
  acceptWaveformFloat(d: Float32Array, rate: number): void
  remove(): void
}
interface VoskModel {
  KaldiRecognizer: new (rate: number) => VoskRecognizer
  terminate(): void
}
declare global {
  interface Window {
    Vosk?: { createModel(url: string): Promise<VoskModel> }
  }
}

/** Модель важить сотні мегабайтів у пам'яті: тримаємо одну й не перезавантажуємо між запусками слухання. */
let loaded: { name: string; model: Promise<VoskModel> } | null = null

function script(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = src
    s.onload = () => resolve()
    s.onerror = () => reject(new Error(t('offline.engineFailed')))
    document.head.append(s)
  })
}

/** Vosk: усе на цьому комп'ютері, у фоновому потоці вікна. */
class LocalEngine implements SpeechEngine {
  private rec: VoskRecognizer | null = null
  private stopped = false
  constructor(
    private name: Settings['speechModel'],
    private emit: Emit
  ) {}

  async start(): Promise<boolean> {
    const models = await window.svitlo.speechModels()
    if (!models[this.name].installed) throw new Error(t('offline.noModel'))
    this.emit({ status: 'connecting', message: t('offline.loading') })
    await window.svitlo.askMicrophone()
    if (!window.Vosk) await script('./vendor/vosk.js')
    if (loaded?.name !== this.name) {
      void loaded?.model.then((m) => m.terminate(), () => {})
      const model = window.Vosk!.createModel(`svitlo-media://model/${this.name}.tar.gz`)
      loaded = { name: this.name, model }
      model.catch(() => (loaded = null))
    }
    let model: VoskModel
    try {
      model = await loaded.model
    } catch {
      throw new Error(t('offline.engineFailed'))
    }
    if (this.stopped) return false
    const rec = new model.KaldiRecognizer(16000)
    rec.on('partialresult', (m) => m.result.partial && !this.stopped && this.emit({ status: 'listening', text: m.result.partial, final: false }))
    rec.on('result', (m) => m.result.text && !this.stopped && this.emit({ status: 'listening', text: m.result.text, final: true }))
    this.rec = rec
    this.emit({ status: 'listening' })
    return true
  }

  audio(pcm: ArrayBuffer): void {
    if (!this.rec) return
    const ints = new Int16Array(pcm)
    const f = new Float32Array(ints.length)
    for (let i = 0; i < ints.length; i++) f[i] = ints[i] / 32768
    this.rec.acceptWaveformFloat(f, 16000)
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.rec?.remove()
    this.rec = null
    this.emit({ status: 'off' })
  }
}

export const createEngine = (s: Settings, emit: Emit): SpeechEngine => (s.speechEngine === 'local' ? new LocalEngine(s.speechModel, emit) : new CloudEngine(emit))
