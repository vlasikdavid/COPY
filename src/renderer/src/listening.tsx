import { t } from '../../shared/i18n'
import { Mic, MicOff, Settings as Gear } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AI_LISTEN } from '../../shared/ai'
import { bookName, formatRef } from '../../shared/bible'
import { QUOTE_WINDOWS } from '../../shared/detect'
import { DetectionBoard, type Detection } from '../../shared/detections'
import { namedTranslation, ReferenceListener, voiceCommand, type Heard, type VoiceCommand } from '../../shared/spoken'
import { REPEAT_MS } from '../../shared/detect'
import type { QuoteMatch, Settings, SongMatch, SpeechEvent, TranslationInfo } from '../../shared/types'

import { Segmented } from './ui'

type Status = SpeechEvent['status']
/** Скільки назва перекладу чекає на місце, якого вона стосується */
const NAMED_MS = 20_000
export interface Capture {
  stop: () => void
  /** Назва пристрою, як її бачить система */
  device: string
  channels: number
}

export const isAutoGain = (s: Pick<Settings, 'autoGain' | 'speechGain'>): boolean => s.autoGain ?? s.speechGain === 1

async function openInput(s: Pick<Settings, 'speechDevice' | 'speechNoise' | 'speechGain' | 'allChannels' | 'autoGain'>): Promise<MediaStream> {
  const audio: MediaTrackConstraints = {
    // Обробка голосу в Chrome зводить звук до одного каналу, тому для мікшера вона вимкнена.
    echoCancellation: false, noiseSuppression: s.speechNoise && !s.allChannels, autoGainControl: isAutoGain(s) && !s.allChannels,
    ...(s.allChannels ? { channelCount: { ideal: 32 } } : {}),
    ...(s.speechDevice ? { deviceId: { exact: s.speechDevice } } : {})
  }
  return navigator.mediaDevices.getUserMedia({ audio }).catch((e: DOMException) => {
    throw new Error(e.name === 'OverconstrainedError' || e.name === 'NotFoundError' ? t('listening.theSelectedSoundSourceIs') : t('listening.noAccessToTheMicrophone'))
  })
}

/** Пише вхід у WAV окремо від розпізнавання: 48 кГц, до двох каналів, без обробки. */
export async function captureRecording(s: Settings, onLevel: (level: number) => void, onEnded: () => void): Promise<Capture & { path: string }> {
  const stream = await openInput({ ...s, speechNoise: false, autoGain: false })
  const ctx = new AudioContext({ sampleRate: 48000 })
  const stop = (): void => {
    stream.getTracks().forEach((x) => x.stop())
    if (ctx.state !== 'closed') void ctx.close()
  }
  try {
    const track = stream.getAudioTracks()[0]
    track.onended = onEnded
    await ctx.audioWorklet.addModule('./pcm-worklet.js')
    const path = await window.svitlo.startRecording(48000, 2)
    const node = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0, processorOptions: { stereo: true } })
    node.port.onmessage = (m: MessageEvent<{ buffer: ArrayBuffer; level: number }>) => {
      window.svitlo.recordAudio(m.data.buffer)
      onLevel(m.data.level)
    }
    ctx.createMediaStreamSource(stream).connect(node)
    return { stop, path, device: track.label, channels: track.getSettings().channelCount ?? 1 }
  } catch (e) {
    stop()
    throw e
  }
}

/** Вмикає джерело звуку для розпізнавання. */
export async function captureAudio(
  s: Pick<Settings, 'speechDevice' | 'speechNoise' | 'speechGain' | 'allChannels' | 'autoGain'>,
  onChunk: (m: { buffer: ArrayBuffer; level: number }) => void,
  onEnded: () => void
): Promise<Capture & { setGain: (v: number) => void }> {
  const stream = await openInput(s)
  const ctx = new AudioContext({ sampleRate: 16000 })
  const stop = (): void => {
    stream.getTracks().forEach((x) => x.stop())
    if (ctx.state !== 'closed') void ctx.close()
  }
  try {
    const track = stream.getAudioTracks()[0]
    track.onended = onEnded
    await ctx.audioWorklet.addModule('./pcm-worklet.js')
    const node = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0 })
    node.port.onmessage = (m: MessageEvent<{ buffer: ArrayBuffer; level: number }>) => onChunk(m.data)
    const gain = new GainNode(ctx, { gain: isAutoGain(s) ? 1 : s.speechGain })
    ctx.createMediaStreamSource(stream).connect(gain).connect(node)
    return { stop, setGain: (v) => gain.gain.setTargetAtTime(v, ctx.currentTime, 0.05), device: track.label, channels: track.getSettings().channelCount ?? 1 }
  } catch (e) {
    stop()
    throw e
  }
}

/** Захоплення звуку, розшифровка і пошук місць. onAuto викликається лише в автоматичному режимі. */
export function useListening(settings: Settings, onAuto: (d: Detection) => void, onCommand: (c: VoiceCommand) => void, singing: boolean, translations: TranslationInfo[]) {
  const [status, setStatus] = useState<Status>('off')
  const [message, setMessage] = useState('')
  const [lines, setLines] = useState<string[]>([])
  const [interim, setInterim] = useState('')
  const [level, setLevel] = useState(0)
  const [found, setFound] = useState<Detection[]>([])
  const board = useRef(new DetectionBoard())
  const listener = useRef(new ReferenceListener())
  const [songs, setSongs] = useState<SongMatch[]>([])
  const [device, setDevice] = useState('')
  const capture = useRef<{ stop: () => void; setGain: (v: number) => void } | null>(null)
  /** Переклад назвали без місця: він чекає на наступне назване місце */
  const named = useRef({ id: '', at: 0 })
  const lastRef = useRef<{ h: Heard; at: number } | null>(null)
  const songSeen = useRef(new Map<string, number>())
  const recent = useRef<string[]>([])
  /** Місця з попереднього проміжного тексту: показуємо лише ті, що повторилися двічі поспіль */
  const guesses = useRef<string[]>([])
  const attempt = useRef(0)
  /** Пропозиції обробляються по черзі, хоча тексти віршів завантажуються асинхронно */
  const queue = useRef<Promise<void>>(Promise.resolve())
  /** Почуте, про яке ШІ ще не питали, і те, що було перед ним */
  const ai = useRef({ on: false, before: [] as string[], fresh: [] as string[], next: 0, busy: false })
  const [aiNote, setAiNote] = useState('')
  const latest = useRef({ settings, onAuto, onCommand, singing, translations })
  latest.current = { settings, onAuto, onCommand, singing, translations }

  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch(console.error)
  }, [])

  /** Текст віршів. null: такого місця в перекладі немає. */
  const textOf = async (translation: string, d: Pick<Detection, 'book' | 'chapter' | 'from' | 'to'>): Promise<string | null> => {
    const verses = await window.svitlo.chapter(translation, d.book, d.chapter)
    if (!verses.length || (d.from !== null && !verses[d.from - 1])) return null
    return d.from === null ? (verses[0] ?? '') : verses.slice(d.from - 1, d.to ?? d.from).join(' ')
  }

  const reference = useCallback(async (h: Heard, provisional: boolean, translation: string | null = null) => {
    const said = latest.current.translations.find((x) => x.id === translation)
    const main = latest.current.settings.translation
    // У названому перекладі може не бути цієї книги: тоді діє основний.
    const own = said && said.id !== main ? await textOf(said.id, h) : null
    const text = own ?? (await textOf(main, h))
    if (text === null) return
    const info = own === null ? { text, short: '' } : { text, short: said!.short, translation: said!.id }
    if (!provisional) lastRef.current = { h, at: Date.now() }
    const { status: result, item } = board.current.addReference(h, info, Date.now(), provisional)
    setFound(board.current.items)
    const { settings: s, onAuto: auto } = latest.current
    // Автоматично йде лише назване місце з віршем, з остаточного тексту і без Safe Mode.
    if (result !== 'repeat' && item && !provisional && s.speechMode === 'auto' && !s.safeMode && h.from !== null && h.confidence >= s.speechConfidence) auto(item)
  }, [])

  const showQuotes = async (list: QuoteMatch[]): Promise<void> => {
    if (!board.current.addQuotes(list, Date.now())) return
    const best = board.current.items[0]
    listener.current.setContext(best.book, best.chapter, best.to)
    // Картку продовжено наступним віршем: текст треба зібрати заново.
    for (const d of board.current.items) if (!d.text && d.translation) board.current.setText(d.id, (await textOf(d.translation, d)) ?? '')
    setFound(board.current.items)
  }
  const showSongs = (all: SongMatch[]): void => {
    const now = Date.now()
    const list = all.filter((x) => now - (songSeen.current.get(x.songId) ?? -Infinity) >= REPEAT_MS)
    if (!list.length) return
    for (const x of list) songSeen.current.set(x.songId, now)
    setSongs((old) => [...list, ...old.filter((o) => !list.some((x) => x.songId === o.songId))].slice(0, 8))
  }

  /** Питає ШІ про нове почуте. Швидкий пошук на комп'ютері працює незалежно від цього. */
  const askAi = useCallback(async () => {
    const a = ai.current
    const { settings: s, singing: song } = latest.current
    if (!a.on || a.busy || !s.aiListen || s.speechMode === 'off' || (song && s.holdDuringSong) || a.fresh.length < AI_LISTEN.minWords || Date.now() < a.next) return
    const run = attempt.current
    const fresh = a.fresh.slice(-AI_LISTEN.contextWords)
    const before = a.before
    a.before = [...a.before, ...a.fresh].slice(-AI_LISTEN.contextWords)
    a.fresh = []
    a.busy = true
    a.next = Date.now() + AI_LISTEN.everyMs
    try {
      const r = await window.svitlo.aiListen(s.translation, before.join(' '), fresh.join(' '))
      // Слухання вже зупинили або ввімкнули знову.
      if (run !== attempt.current) return
      setAiNote(r.error ?? '')
      if (r.error) {
        a.next = Date.now() + AI_LISTEN.pauseMs
        if (r.retry === false) a.on = false
      }
      if (r.verses.length) enqueue(() => showQuotes(r.verses))
      showSongs(r.songs)
    } catch (e) {
      console.error(e)
    } finally {
      a.busy = false
    }
  }, [])
  useEffect(() => {
    const id = setInterval(() => void askAi(), 1000)
    return () => clearInterval(id)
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
          ai.current.fresh = []
          enqueue(async () => {
            board.current.dropProvisional()
            setFound(board.current.items)
          })
          if (command) latest.current.onCommand(command)
          return
        }
        const translation = namedTranslation(text, latest.current.translations)
        const heardRefs = listener.current.push(text)
        const waiting = Date.now() - named.current.at < NAMED_MS ? named.current.id : null
        for (const h of heardRefs) enqueue(() => reference(h, false, translation ?? waiting))
        // Назва стосується лише одного місця: наступні знову основним перекладом.
        if (heardRefs.length) named.current.at = 0
        else if (translation) named.current = { id: translation, at: Date.now() }
        // «А в Огієнка читаємо так»: те саме місце, інший переклад.
        const before = lastRef.current
        if (translation && !heardRefs.length && before && Date.now() - before.at < REPEAT_MS) enqueue(() => reference(before.h, false, translation))
        enqueue(async () => {
          board.current.dropProvisional()
          setFound(board.current.items)
        })
        const words = text.split(/\s+/)
        const heard = [...recent.current, ...words]
        recent.current = heard.slice(-QUOTE_WINDOWS[0])
        if (ai.current.on) ai.current.fresh.push(...words)
        if (s.songSuggest) {
          enqueue(async () => {
            showSongs(await window.svitlo.findSongs(heard.join(' '), words.length))
          })
        }
        if (!s.quoteSuggest) return
        enqueue(async () => {
          await showQuotes(await window.svitlo.findQuotes(s.translation, heard.join(' '), words.length, listener.current.place()))
        })
      }),
    []
  )

  // Чутливість змінюється одразу, без повторного «Слухати».
  useEffect(() => {
    if (!isAutoGain(settings)) capture.current?.setGain(settings.speechGain)
  }, [settings.speechGain, settings.autoGain])

  // Непотрібні пропозиції зникають самі. Доки курсор на картці, нічого не зникає: інакше кнопка втекла б з-під руки.
  useEffect(() => {
    const ms = settings.detectionSeconds * 1000
    if (!ms) return
    const id = setInterval(() => {
      if (document.querySelector('.found:hover')) return
      const now = Date.now()
      if (board.current.expire(now, ms)) setFound(board.current.items)
      setSongs((l) => {
        const left = l.filter((x) => now - (songSeen.current.get(x.songId) ?? 0) < ms)
        return left.length === l.length ? l : left
      })
    }, 1000)
    return () => clearInterval(id)
  }, [settings.detectionSeconds])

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
    named.current.at = 0
    lastRef.current = null
    ai.current = { on: false, before: [], fresh: [], next: 0, busy: false }
    setAiNote('')
    void window.svitlo.aiState().then((x) => {
      if (run === attempt.current) ai.current.on = x.hasKey
    })
    try {
      if (s.speechEngine === 'deepgram' && !(await window.svitlo.hasSpeechKey())) throw new Error(t('listening.firstEnterADeepgramKey'))
      // Спершу сервіс (він же просить дозвіл macOS), потім звук.
      if (!(await window.svitlo.startSpeech()) || run !== attempt.current) return
      const input = await captureAudio(s, (m) => {
        window.svitlo.speechAudio(m.buffer)
        setLevel(m.level)
      }, () => void halt(t('listening.theSoundSourceWasDisconnected')))
      if (run !== attempt.current) return input.stop()
      capture.current = input
      setDevice(input.device)
    } catch (e) {
      await halt((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }, [])

  return {
    status, message, lines, interim, level, found, songs, device, aiNote, start, stop,
    dismissSong: (id: string) => setSongs((l) => l.filter((x) => x.songId !== id)),
    dismiss: (id: string) => {
      board.current.dismiss(id)
      setFound(board.current.items)
    },
    setContext: (book: number, chapter: number, verse: number | null) => listener.current.setContext(book, chapter, verse)
  }
}

const titles = (): Record<Status, string> => ({ off: t('dialogs.off'), connecting: t('listening.connecting'), listening: t('listening.listening'), reconnecting: t('listening.reconnecting'), error: t('listening.error') })

export function ListeningPanel({ state, settings, singing, mainTranslation, songTitle, openSettings, onShow, onOpen, onSong }: {
  state: ReturnType<typeof useListening>
  settings: Settings
  singing: boolean
  /** Коротка назва основного перекладу: ним показуються названі місця */
  mainTranslation: string
  songTitle: (id: string) => string
  onSong: (m: SongMatch, live: boolean) => void
  openSettings: () => void
  onShow: (d: Detection) => void
  onOpen: (d: Detection) => void
}) {
  const { status, message, lines, interim, level, found, songs, device, aiNote } = state
  const [tab, setTab] = useState<'verses' | 'songs'>('verses')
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
      {on && device && <p className="hint device">{device}{' · '}{t(settings.speechEngine === 'vosk' ? 'speech.engineVosk' : 'speech.engineDeepgram')}</p>}
      {on && aiNote && settings.aiListen && <p className="speech-error">{aiNote}</p>}
      {on && note && <p className="hint">{note}</p>}
      {(found.length > 0 || songs.length > 0) && (
        <Segmented
          label={t('det.title')} value={tab} onChange={setTab}
          options={[['verses', t('det.versesTab', { p0: found.length })], ['songs', t('det.songsTab', { p0: songs.length })]]}
        />
      )}
      {tab === 'songs' && songs.length > 0 && (
        <ul className="found">
          {songs.map((m) => (
            <li key={m.songId}>
              <button className="row" onClick={() => onSong(m, false)}>
                <span className="found-head"><b>{songTitle(m.songId)}</b><span className="badge licensed">{t('det.likely')}</span></span>
                <span className="found-text">{m.line}</span>
              </button>
              <div className="tools">
                <button className="primary" onClick={() => onSong(m, true)}>{t('det.show')}</button>
                <button aria-label={t('listening.dismiss', { p0: songTitle(m.songId) })} onClick={() => state.dismissSong(m.songId)}>{t('det.dismiss')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {tab === 'verses' && found.length > 0 && (
        <>
          <ul className="found">
            {found.map((d) => {
              const ref = formatRef(d.book, d.chapter, d.from, d.to)
              return (
                <li key={d.id} className={d.provisional ? 'provisional' : ''}>
                  <button className="row" title={t('listening.openTheChapter')} onClick={() => onOpen(d)}>
                    <span className="found-head">
                      <b>{d.bookOnly ? bookName(d.book) : d.kind === 'quote' && d.to! > d.from! ? t('det.looksLike', { p0: ref }) : ref}</b>
                      <span className={`badge ${d.kind === 'reference' ? 'ready' : 'licensed'}`}>{t(d.kind === 'reference' ? 'det.exact' : d.ai ? 'det.ai' : 'det.likely')}</span>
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
