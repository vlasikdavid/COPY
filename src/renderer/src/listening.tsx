import { t } from '../../shared/i18n'
import { Mic, MicOff, Settings as Gear } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatRef } from '../../shared/bible'
import { QUOTE_WINDOWS } from '../../shared/detect'
import { DetectionBoard, type Detection } from '../../shared/detections'
import { ReferenceListener, voiceCommand, type Heard, type VoiceCommand } from '../../shared/spoken'
import type { Settings, SpeechEvent } from '../../shared/types'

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
export function useListening(settings: Settings, onAuto: (d: Detection) => void, onCommand: (c: VoiceCommand) => void, singing: boolean) {
  const [status, setStatus] = useState<Status>('off')
  const [message, setMessage] = useState('')
  const [lines, setLines] = useState<string[]>([])
  const [interim, setInterim] = useState('')
  const [level, setLevel] = useState(0)
  const [found, setFound] = useState<Detection[]>([])
  const board = useRef(new DetectionBoard())
  const listener = useRef(new ReferenceListener())
  const capture = useRef<{ stop: () => void } | null>(null)
  const recent = useRef<string[]>([])
  /** Місця з попереднього проміжного тексту: показуємо лише ті, що повторилися двічі поспіль */
  const guesses = useRef<string[]>([])
  /** Пропозиції обробляються по черзі, хоча тексти віршів завантажуються асинхронно */
  const queue = useRef<Promise<void>>(Promise.resolve())
  const latest = useRef({ settings, onAuto, onCommand, singing })
  latest.current = { settings, onAuto, onCommand, singing }

  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch(console.error)
  }, [])

  /** Текст віршів. null: такого місця в перекладі немає. */
  const textOf = async (translation: string, d: Pick<Detection, 'book' | 'chapter' | 'from' | 'to'>): Promise<string | null> => {
    const verses = await window.svitlo.chapter(translation, d.book, d.chapter)
    if (!verses.length || (d.from !== null && !verses[d.from - 1])) return null
    return d.from === null ? (verses[0] ?? '') : verses.slice(d.from - 1, d.to ?? d.from).join(' ')
  }

  const reference = useCallback(async (h: Heard, provisional: boolean) => {
    const { translation } = latest.current.settings
    const text = await textOf(translation, h)
    if (text === null) return
    const { status: result, item } = board.current.addReference(h, { text, short: '' }, Date.now(), provisional)
    setFound(board.current.items)
    const { settings: s, onAuto: auto } = latest.current
    // Автоматично йде лише назване місце з віршем, з остаточного тексту і без Safe Mode.
    if (result !== 'repeat' && item && !provisional && s.speechMode === 'auto' && !s.safeMode && h.from !== null && h.confidence >= s.speechConfidence) auto(item)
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
        const { settings: s, singing: song } = latest.current
        const detecting = s.speechMode !== 'off' && !(song && s.holdDuringSong)
        if (!e.final) {
          setInterim(e.text)
          if (!detecting || (s.voiceCommands && voiceCommand(e.text))) return
          const list = listener.current.peek(e.text)
          const keys = list.map((h) => JSON.stringify([h.book, h.chapter, h.from, h.to]))
          for (const [i, h] of list.entries()) if (guesses.current.includes(keys[i])) enqueue(() => reference(h, true))
          guesses.current = keys
          return
        }
        const text = e.text
        setInterim('')
        guesses.current = []
        setLines((l) => [...l, text].slice(-40))
        const command = s.voiceCommands ? voiceCommand(text) : null
        if (command || !detecting) {
          listener.current.reset()
          recent.current = []
          enqueue(async () => {
            board.current.dropProvisional()
            setFound(board.current.items)
          })
          if (command) latest.current.onCommand(command)
          return
        }
        for (const h of listener.current.push(text)) enqueue(() => reference(h, false))
        enqueue(async () => {
          board.current.dropProvisional()
          setFound(board.current.items)
        })
        const words = text.split(/\s+/)
        const heard = [...recent.current, ...words]
        recent.current = heard.slice(-QUOTE_WINDOWS[0])
        if (!s.quoteSuggest) return
        enqueue(async () => {
          const list = await window.svitlo.findQuotes(s.translation, heard.join(' '), words.length)
          if (!board.current.addQuotes(list, Date.now())) return
          const best = board.current.items[0]
          listener.current.setContext(best.book, best.chapter, best.to)
          // Картку продовжено наступним віршем: текст треба зібрати заново.
          for (const d of board.current.items) if (!d.text && d.translation) board.current.setText(d.id, (await textOf(d.translation, d)) ?? '')
          setFound(board.current.items)
        })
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
    guesses.current = []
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
    dismiss: (id: string) => {
      board.current.dismiss(id)
      setFound(board.current.items)
    },
    setContext: (book: number, chapter: number, verse: number | null) => listener.current.setContext(book, chapter, verse)
  }
}

const titles = (): Record<Status, string> => ({ off: t('dialogs.off'), connecting: t('listening.connecting'), listening: t('listening.listening'), reconnecting: t('listening.reconnecting'), error: t('listening.error') })

export function ListeningPanel({ state, settings, singing, mainTranslation, openSettings, onShow, onOpen }: {
  state: ReturnType<typeof useListening>
  settings: Settings
  singing: boolean
  /** Коротка назва основного перекладу: ним показуються названі місця */
  mainTranslation: string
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
  const note =
    settings.speechMode === 'off' ? t('det.off')
    : singing && settings.holdDuringSong ? t('det.held')
    : settings.speechMode === 'auto' ? (settings.safeMode ? t('det.safe') : t('listening.aSpokenReferenceWillAppear'))
    : found.length ? '' : t('listening.aSpokenReferenceAppearsHere')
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
      {on && note && <p className="hint">{note}</p>}
      {found.length > 0 && (
        <>
          <h2>{t('det.title')}</h2>
          <ul className="found">
            {found.map((d) => {
              const ref = formatRef(d.book, d.chapter, d.from, d.to)
              return (
                <li key={d.id} className={d.provisional ? 'provisional' : ''}>
                  <button className="row" title={t('listening.openTheChapter')} onClick={() => onOpen(d)}>
                    <span className="found-head">
                      <b>{d.kind === 'quote' && d.to! > d.from! ? t('det.looksLike', { p0: ref }) : ref}</b>
                      <span className={`badge ${d.kind === 'reference' ? 'ready' : 'licensed'}`}>{t(d.kind === 'reference' ? 'det.exact' : 'det.likely')}</span>
                    </span>
                    <small>{d.found.join(', ') || mainTranslation}</small>
                    <span className="found-text">{d.text}</span>
                  </button>
                  <div className="tools">
                    {d.from !== null && <button className="primary" onClick={() => onShow(d)}>{t('det.show')}</button>}
                    <button aria-label={t('listening.dismiss', { p0: ref })} onClick={() => state.dismiss(d.id)}>{t('det.dismiss')}</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
