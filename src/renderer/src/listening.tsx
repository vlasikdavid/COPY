import { t } from '../../shared/i18n'
import { Mic, MicOff, Settings as Gear, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatRef } from '../../shared/bible'
import { ReferenceListener, voiceCommand, type VoiceCommand } from '../../shared/spoken'
import type { Settings, SpeechEvent } from '../../shared/types'

export interface Detection {
  id: string
  kind: 'reference' | 'quote'
  book: number
  chapter: number
  from: number | null
  to: number | null
  confidence: number
}

type Status = SpeechEvent['status']
/** Вмикає джерело звуку. Повертає функцію зупинки. */
export async function captureAudio(
  s: Pick<Settings, 'speechDevice' | 'speechNoise' | 'speechGain'>,
  onChunk: (m: { buffer: ArrayBuffer; level: number }) => void,
  onEnded: () => void
): Promise<() => void> {
  const audio = { echoCancellation: false, noiseSuppression: s.speechNoise, autoGainControl: s.speechGain === 1 }
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: s.speechDevice ? { ...audio, deviceId: { exact: s.speechDevice } } : audio })
    .catch((e: DOMException) => {
      throw new Error(
        e.name === 'OverconstrainedError' || e.name === 'NotFoundError'
          ? t('listening.theSelectedSoundSourceIs')
          : t('listening.noAccessToTheMicrophone')
      )
    })
  const ctx = new AudioContext({ sampleRate: 16000 })
  const stop = (): void => {
    stream.getTracks().forEach((x) => x.stop())
    if (ctx.state !== 'closed') void ctx.close()
  }
  try {
    stream.getAudioTracks()[0].onended = onEnded
    await ctx.audioWorklet.addModule('./pcm-worklet.js')
    const node = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0 })
    node.port.onmessage = (m: MessageEvent<{ buffer: ArrayBuffer; level: number }>) => onChunk(m.data)
    const gain = new GainNode(ctx, { gain: s.speechGain })
    ctx.createMediaStreamSource(stream).connect(gain).connect(node)
    return stop
  } catch (e) {
    stop()
    throw e
  }
}

/** Захоплення звуку, розшифровка і пошук місць. onAuto викликається лише в автоматичному режимі. */
export function useListening(settings: Settings, onAuto: (d: Detection) => void, onCommand: (c: VoiceCommand) => void) {
  const [status, setStatus] = useState<Status>('off')
  const [message, setMessage] = useState('')
  const [lines, setLines] = useState<string[]>([])
  const [interim, setInterim] = useState('')
  const [level, setLevel] = useState(0)
  const [found, setFound] = useState<Detection[]>([])
  const listener = useRef(new ReferenceListener())
  const capture = useRef<{ stop: () => void } | null>(null)
  const recent = useRef<string[]>([])
  const seen = useRef(new Map<string, number>())
  const latest = useRef({ settings, onAuto, onCommand })
  latest.current = { settings, onAuto, onCommand }

  const add = useCallback((d: Omit<Detection, 'id'>) => {
    const key = `${d.book}:${d.chapter}:${d.from}:${d.to}`
    const now = Date.now()
    if (now - (seen.current.get(key) ?? 0) < 20_000) return
    seen.current.set(key, now)
    const item = { ...d, id: crypto.randomUUID() }
    // Уточнення («Івана 3» → «Івана 3:16») замінює попередню картку.
    setFound((f) => [item, ...f.filter((x) => !(x.book === d.book && x.chapter === d.chapter && (x.from === null || x.from === d.from)))].slice(0, 12))
    const { settings: s, onAuto: auto } = latest.current
    if (s.speechMode === 'auto' && d.kind === 'reference' && d.from !== null && d.confidence >= s.speechConfidence) auto(item)
  }, [])

  useEffect(
    () =>
      window.svitlo.onSpeech((e) => {
        setStatus(e.status)
        setMessage(e.message ?? '')
        if (e.status === 'off' || e.status === 'error') {
          capture.current?.stop()
          capture.current = null
          setInterim('')
          setLevel(0)
        }
        if (!e.text) return
        if (!e.final) return setInterim(e.text)
        const text = e.text
        setInterim('')
        setLines((l) => [...l, text].slice(-40))
        const command = latest.current.settings.voiceCommands ? voiceCommand(text) : null
        if (command) return latest.current.onCommand(command)
        const refs = listener.current.push(text)
        for (const r of refs) add({ kind: 'reference', ...r })
        recent.current = refs.length ? [] : [...recent.current, ...text.split(/\s+/)].slice(-16)
        const s = latest.current.settings
        if (s.speechQuotes && recent.current.length >= 5) {
          window.svitlo.findQuote(s.translation, recent.current.join(' ')).then((q) => {
            if (!q) return
            recent.current = []
            listener.current.setContext(q.book, q.chapter, q.verse)
            add({ kind: 'quote', book: q.book, chapter: q.chapter, from: q.verse, to: q.verse, confidence: q.confidence })
          }, console.error)
        }
      }),
    []
  )

  const attempt = useRef(0)
  const stop = useCallback(() => {
    attempt.current++
    capture.current?.stop()
    capture.current = null
    return window.svitlo.stopSpeech()
  }, [])
  /** Зупинка сама надсилає стан «вимкнено», тому причину показуємо після неї. */
  const halt = useCallback(async (reason: string) => {
    await stop()
    setStatus('error')
    setMessage(reason)
  }, [])

  const start = useCallback(async () => {
    const s = latest.current.settings
    const run = ++attempt.current
    setStatus('connecting')
    setMessage('')
    listener.current.reset()
    recent.current = []
    try {
      if (!(await window.svitlo.hasSpeechKey())) throw new Error(t('listening.firstEnterADeepgramKey'))
      // Спершу сервіс (він же просить дозвіл macOS), потім звук.
      if (!(await window.svitlo.startSpeech()) || run !== attempt.current) return
      const stopCapture = await captureAudio(s, (m) => {
        window.svitlo.speechAudio(m.buffer)
        setLevel(m.level)
      }, () => void halt(t('listening.theSoundSourceWasDisconnected')))
      if (run !== attempt.current) return stopCapture()
      capture.current = { stop: stopCapture }
    } catch (e) {
      await halt((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }, [])

  return {
    status, message, lines, interim, level, found, start, stop,
    dismiss: (id: string) => setFound((f) => f.filter((x) => x.id !== id)),
    clear: () => { setFound([]); setLines([]) },
    setContext: (book: number, chapter: number, verse: number | null) => listener.current.setContext(book, chapter, verse)
  }
}

const titles = (): Record<Status, string> => ({ off: t('dialogs.off'), connecting: t('listening.connecting'), listening: t('listening.listening'), reconnecting: t('listening.reconnecting'), error: t('listening.error') })

export function ListeningPanel({ state, settings, openSettings, onShow, onOpen }: {
  state: ReturnType<typeof useListening>
  settings: Settings
  openSettings: () => void
  onShow: (d: Detection) => void
  onOpen: (d: Detection) => void
}) {
  const { status, message, lines, interim, level, found } = state
  const on = status === 'listening' || status === 'connecting' || status === 'reconnecting'
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Без повернення значення: scrollTo тепер повертає Promise, а React вважав би його функцією очищення.
    void box.current?.scrollTo(0, box.current.scrollHeight)
  }, [lines, interim])
  return (
    <section className="listening" aria-label={t('dialogs.sermonListening')}>
      <div className="monitor-head">
        <h2>{t('dialogs.sermonListening')}</h2>
        <button className="icon" aria-label={t('listening.listeningSettings')} onClick={openSettings}><Gear size={16} /></button>
      </div>
      <button className={on ? 'on' : ''} onClick={() => void (on ? state.stop() : state.start())}>
        {on ? <MicOff size={16} /> : <Mic size={16} />}{on ? t('listening.stop') : t('listening.listen')}
        <span className="end">{on ? titles()[status] : ''}</span>
      </button>
      {on && <div className="level" role="meter" aria-label={t('listening.soundLevel')}><span style={{ width: `${Math.min(100, Math.sqrt(level) * 160)}%` }} /></div>}
      {message && <p className={status === 'error' ? 'speech-error' : 'hint'}>{message}</p>}
      {(lines.length > 0 || interim) && <div className="transcript" ref={box}>{lines.join(' ')} <i>{interim}</i></div>}
      {found.length > 0 && (
        <ul className="found">
          {found.map((d) => (
            <li key={d.id}>
              <button className="row" title={t('listening.openTheChapter')} onClick={() => onOpen(d)}>
                <b>{formatRef(d.book, d.chapter, d.from, d.to)}</b>
                <small>{d.kind === 'quote' ? t('listening.looksLikeAQuote', { p0: Math.round(d.confidence * 100) }) : t('listening.heard', { p0: Math.round(d.confidence * 100) })}</small>
              </button>
              {d.from !== null && <button className="primary" onClick={() => onShow(d)}>{t('dialogs.show')}</button>}
              <button className="icon" aria-label={t('listening.dismiss', { p0: formatRef(d.book, d.chapter, d.from, d.to) })} onClick={() => state.dismiss(d.id)}><X size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      {on && found.length === 0 && <p className="hint">{settings.speechMode === 'auto' ? t('listening.aSpokenReferenceWillAppear') : t('listening.aSpokenReferenceAppearsHere')}</p>}
    </section>
  )
}
