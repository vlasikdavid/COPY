import { t } from '../../shared/i18n'
import { Mic, MicOff, Settings as Gear } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatRef } from '../../shared/bible'
import { spokenTranslation } from '../../shared/catalog'
import { QUOTE_MIN_WORDS, QUOTE_WINDOWS, REPEAT_MS } from '../../shared/detect'
import { DetectionBoard, type Detection } from '../../shared/detections'
import { createEngine, type SpeechEngine } from './engines'
import { parseSong } from '../../shared/text'
import { Segmented } from './ui'
import { ReferenceListener, voiceCommand, type Heard, type VoiceCommand } from '../../shared/spoken'
import type { Settings, Song, SongMatch, SpeechEvent, TranslationInfo } from '../../shared/types'

type Status = SpeechEvent['status']
type AudioSettings = Pick<Settings, 'speechDevice' | 'speechNoise' | 'speechGain' | 'allChannels'>

/** Відкриває вибраний вхід. rate null: частота самого пристрою. */
export async function openInput(s: AudioSettings, rate: number | null, all = s.allChannels): Promise<{ stream: MediaStream; ctx: AudioContext; source: MediaStreamAudioSourceNode }> {
  const audio: MediaTrackConstraints = {
    echoCancellation: false, noiseSuppression: s.speechNoise, autoGainControl: rate !== null && s.speechGain === 1, channelCount: { ideal: all ? 32 : 2 }
  }
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: s.speechDevice ? { ...audio, deviceId: { exact: s.speechDevice } } : audio })
    .catch((e: DOMException) => {
      throw new Error(
        e.name === 'OverconstrainedError' || e.name === 'NotFoundError'
          ? t('listening.theSelectedSoundSourceIs')
          : t('listening.noAccessToTheMicrophone')
      )
    })
  const ctx = new AudioContext(rate ? { sampleRate: rate } : {})
  const source = ctx.createMediaStreamSource(stream)
  // discrete: канали мікшера лишаються окремими, а не зводяться в стерео.
  source.channelInterpretation = 'discrete'
  return { stream, ctx, source }
}

/** Звук для розпізнавання: 16 кГц, моно. Повертає функцію зупинки. */
export async function captureAudio(s: AudioSettings, onChunk: (m: { buffer: ArrayBuffer; level: number }) => void, onEnded: () => void): Promise<() => void> {
  const { stream, ctx, source } = await openInput(s, 16000)
  const stop = (): void => {
    stream.getTracks().forEach((x) => x.stop())
    if (ctx.state !== 'closed') void ctx.close()
  }
  try {
    stream.getAudioTracks()[0].onended = onEnded
    await ctx.audioWorklet.addModule('./pcm-worklet.js')
    const node = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0, channelInterpretation: 'discrete', processorOptions: { all: s.allChannels } })
    node.port.onmessage = (m: MessageEvent<{ buffer: ArrayBuffer; level: number }>) => onChunk(m.data)
    const gain = new GainNode(ctx, { gain: s.speechGain, channelInterpretation: 'discrete' })
    source.connect(gain).connect(node)
    return stop
  } catch (e) {
    stop()
    throw e
  }
}

/** Стільки після названого місця чекаємо, що його почнуть читати */
const READING_MS = 30_000
/** Стільки назване місце має перевагу в пошуку цитат */
const NEAR_MS = 5 * 60_000

export interface HeardSong extends SongMatch {
  at: number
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
  const capture = useRef<{ stop: () => void } | null>(null)
  const recent = useRef<string[]>([])
  /** Місця з попереднього проміжного тексту: показуємо лише ті, що повторилися двічі поспіль */
  const guesses = useRef<string[]>([])
  /** Переклад, який назвав проповідник */
  const spoken = useRef<{ key: string; at: number } | null>(null)
  /** Останнє назване місце і текст, прочитаний після нього */
  const lastRef = useRef<{ id: string; at: number; heard: string } | null>(null)
  const [songs, setSongs] = useState<HeardSong[]>([])
  /** Пропозиції обробляються по черзі, хоча тексти віршів завантажуються асинхронно */
  const queue = useRef<Promise<void>>(Promise.resolve())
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

  const reference = useCallback(async (h: Heard, provisional: boolean) => {
    const { settings: { translation: main }, translations } = latest.current
    // «У Огієнка Івана 3:16»: названий переклад стосується одного місця, далі знову діє основний.
    const named = spoken.current && Date.now() - spoken.current.at < REPEAT_MS ? translations.find((x) => x.key === spoken.current!.key) : undefined
    const translation = named?.id ?? main
    const text = await textOf(translation, h)
    if (text === null) return
    if (!provisional && h.from !== null) spoken.current = null
    const { status: result, item } = board.current.addReference(h, { text, short: named?.short ?? '', translation: named?.id }, Date.now(), provisional)
    setFound(board.current.items)
    if (item && named && item.translation !== named.id) {
      board.current.setTranslation(item.id, named.id, named.short, text)
      Object.assign(item, { translation: named.id, short: named.short, text })
      setFound(board.current.items)
    }
    if (item) lastRef.current = { id: item.id, at: Date.now(), heard: '' }
    const { settings: s, onAuto: auto } = latest.current
    // Автоматично йде лише назване місце з віршем, з остаточного тексту і без Safe Mode.
    if (result !== 'repeat' && item && !provisional && s.speechMode === 'auto' && !s.safeMode && h.from !== null && h.confidence >= s.speechConfidence) auto(item)
  }, [])

  const engine = useRef<SpeechEngine | null>(null)
  /** Обробник однаковий для всіх рушіїв */
  const onEvent = useCallback(
      (e: SpeechEvent) => {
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
        const named = spokenTranslation(text)
        if (named) spoken.current = { key: named, at: Date.now() }
        const refs = listener.current.push(text)
        for (const h of refs) {
          near.current = { book: h.book, chapter: h.bookOnly ? null : h.chapter, at: Date.now() }
          enqueue(() => reference(h, false))
        }
        enqueue(async () => {
          board.current.dropProvisional()
          setFound(board.current.items)
        })
        const words = text.split(/\s+/)
        const heard = [...recent.current, ...words]
        recent.current = heard.slice(-QUOTE_WINDOWS[0])
        enqueue(async () => {
          // Після названого місця слухаємо, чий це текст: збіг з іншим перекладом змінює картку.
          const r = lastRef.current
          const d = board.current.items.find((x) => x.id === r?.id)
          if (!r || !d || refs.length || d.from === null || Date.now() - r.at > READING_MS) return
          // «Івана 3:16… а в Турконяка так»: переклад назвали після місця.
          const said = named && latest.current.translations.find((x) => x.key === named)
          if (said) {
            spoken.current = null
            const body = await textOf(said.id, d)
            if (body) board.current.setTranslation(d.id, said.id, said.short, body)
            return setFound(board.current.items)
          }
          if (d.translation) return
          r.heard = `${r.heard} ${text}`.trim()
          if (r.heard.split(' ').length < QUOTE_MIN_WORDS) return
          const id = await window.svitlo.closest(s.translation, d.book, d.chapter, d.from, d.to ?? d.from, r.heard)
          const info = latest.current.translations.find((x) => x.id === id)
          if (!info) return
          const body = await textOf(info.id, d)
          if (body) board.current.setTranslation(d.id, info.id, info.short, body)
          setFound(board.current.items)
        })
        if (s.songSuggest) {
          window.svitlo.findSongs(heard.join(' '), words.length).then((list) => {
            const now = Date.now()
            const fresh = list.filter((x) => now - (songSeen.current.get(x.songId) ?? -Infinity) >= REPEAT_MS)
            for (const x of fresh) songSeen.current.set(x.songId, now)
            if (fresh.length) setSongs((old) => [...fresh.map((x) => ({ ...x, at: now })), ...old].slice(0, 8))
          }, console.error)
        }
        if (!s.quoteSuggest) return
        enqueue(async () => {
          const list = await window.svitlo.findQuotes(s.translation, heard.join(' '), words.length, near.current && Date.now() - near.current.at < NEAR_MS ? near.current : undefined)
          if (!board.current.addQuotes(list, Date.now())) return
          const best = board.current.items[0]
          listener.current.setContext(best.book, best.chapter, best.to)
          // Картку продовжено наступним віршем: текст треба зібрати заново.
          for (const d of board.current.items) if (!d.text && d.translation) board.current.setText(d.id, (await textOf(d.translation, d)) ?? '')
          setFound(board.current.items)
        })
      },
    []
  )

  const near = useRef<{ book: number; chapter: number | null; at: number } | null>(null)
  const songSeen = useRef(new Map<string, number>())
  const attempt = useRef(0)
  const stop = useCallback(async () => {
    attempt.current++
    capture.current?.stop()
    capture.current = null
    const old = engine.current
    engine.current = null
    await old?.stop()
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
      const e = createEngine(s, onEvent)
      engine.current = e
      // Спершу рушій (він же просить дозвіл macOS), потім звук.
      if (!(await e.start()) || run !== attempt.current) return
      const stopCapture = await captureAudio(s, (m) => {
        // Обсяг рахуємо до передачі: буфер після неї порожній.
        setLevel(m.level)
        e.audio(m.buffer)
      }, () => void halt(t('listening.theSoundSourceWasDisconnected')))
      if (run !== attempt.current) return stopCapture()
      capture.current = { stop: stopCapture }
    } catch (e) {
      await halt((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
    }
  }, [])

  return {
    status, message, lines, interim, level, found, songs, start, stop,
    dismissSong: (at: number, id: string) => setSongs((l) => l.filter((x) => x.at !== at || x.songId !== id)),
    dismiss: (id: string) => {
      board.current.dismiss(id)
      setFound(board.current.items)
    },
    setContext: (book: number, chapter: number, verse: number | null) => listener.current.setContext(book, chapter, verse)
  }
}

const titles = (): Record<Status, string> => ({ off: t('dialogs.off'), connecting: t('listening.connecting'), listening: t('listening.listening'), reconnecting: t('listening.reconnecting'), error: t('listening.error') })

export function ListeningPanel({ state, settings, singing, mainTranslation, library, openSettings, onShow, onShowSong, onOpen }: {
  library: Song[]
  onShowSong: (id: string, text: string) => void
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
  const [tab, setTab] = useState<'verses' | 'songs'>('verses')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Без повернення значення: scrollTo тепер повертає Promise, а React вважав би його функцією очищення.
    void box.current?.scrollTo(0, box.current.scrollHeight)
  }, [lines, interim])
  const note =
    settings.speechMode === 'off' ? t('det.off')
    : singing && settings.holdDuringSong ? t('det.held')
    : settings.speechMode === 'auto' ? (settings.safeMode ? t('det.safe') : t('listening.aSpokenReferenceWillAppear'))
    : ''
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
      {on && <small className="muted">{t('aud.source', { p0: settings.speechDeviceName || t('dialogs.systemDefault') })}, {t(settings.speechEngine === 'local' ? 'offline.local' : 'offline.cloud')}</small>}
      {on && <div className="level" role="meter" aria-label={t('listening.soundLevel')}><span style={{ width: `${Math.min(100, Math.sqrt(level) * 160)}%` }} /></div>}
      {message && <p className={status === 'error' ? 'speech-error' : 'hint'}>{message}</p>}
      {(lines.length > 0 || interim) && <div className="transcript" ref={box}>{lines.join(' ')} <i>{interim}</i></div>}
      {on && note && <p className="hint">{note}</p>}
      {(found.length > 0 || state.songs.length > 0 || on) && (
        <>
          <Segmented label={t('det.title')} value={tab} onChange={setTab} options={[['verses', t('det.verses')], ['songs', t('det.songs')]]} />
          {tab === 'verses' && !found.length && <p className="hint">{t('det.versesEmpty')}</p>}
          {tab === 'songs' && !state.songs.length && <p className="hint">{t('det.songsEmpty')}</p>}
          <ul className="found">
            {tab === 'verses' && found.map((d) => {
              const ref = formatRef(d.book, d.chapter, d.from, d.to)
              return (
                <li key={d.id} className={d.provisional ? 'provisional' : ''}>
                  <button className="row" title={t('listening.openTheChapter')} onClick={() => onOpen(d)}>
                    <span className="found-head">
                      <b>{d.kind === 'quote' && d.to! > d.from! ? t('det.looksLike', { p0: ref }) : ref}</b>
                      <span className={`badge ${d.kind === 'reference' ? 'ready' : 'licensed'}`}>{t(d.kind === 'reference' ? 'det.exact' : 'det.likely')}</span>
                    </span>
                    <small>{d.found.join(', ') || d.short || mainTranslation}</small>
                    <span className="found-text">{d.text}</span>
                  </button>
                  <div className="tools">
                    {d.from !== null ? <button className="primary" onClick={() => onShow(d)}>{t('det.show')}</button> : <button className="primary" onClick={() => onOpen(d)}>{t('det.open')}</button>}
                    <button aria-label={t('listening.dismiss', { p0: ref })} onClick={() => state.dismiss(d.id)}>{t('det.dismiss')}</button>
                  </div>
                </li>
              )
            })}
            {tab === 'songs' && state.songs.map((h) => {
              const song = library.find((x) => x.id === h.songId)
              const part = song && parseSong(song.text)[h.section]
              return song && part ? (
                <li key={`${h.at}${h.songId}`}>
                  <span className="found-head"><b>{song.number ? `${song.number}. ` : ''}{song.title}</b><span className="badge licensed">{t('det.likely')}</span></span>
                  <small>{[part.label, song.book].filter(Boolean).join(', ')}</small>
                  <span className="found-text">{part.text}</span>
                  <div className="tools">
                    <button className="primary" onClick={() => onShowSong(song.id, part.text)}>{t('det.show')}</button>
                    <button aria-label={t('listening.dismiss', { p0: song.title })} onClick={() => state.dismissSong(h.at, h.songId)}>{t('det.dismiss')}</button>
                  </div>
                </li>
              ) : null
            })}
          </ul>
        </>
      )}
    </section>
  )
}
