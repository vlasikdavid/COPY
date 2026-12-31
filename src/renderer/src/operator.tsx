import { patchFor, viewFor, type Target } from '../../shared/feeds'
import { setLang, t } from '../../shared/i18n'
import { AlarmClock, BookOpen, Circle, Download, Image, ListMusic, Maximize, Megaphone, MonitorUp, Music, Palette, Pencil, Plus, Presentation, Search, Settings as Gear, Square, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { BibleOpen, CustomDeck, HistoryItem, ImportResult, ImportScan, Library, LiveState, MediaItem, OutputsState, PlanItem, Slide, Song, TranslationInfo, UpdateState } from '../../shared/types'
import { formatRef } from '../../shared/bible'
import { ACTIONS, actionFor, comboOf, isTyping, type ActionId } from '../../shared/keys'
import { defaultTimer, formatTimer, pauseTimer, startTimer } from '../../shared/timer'
import { isPart } from '../../shared/songtext'
import { indexSongs } from '../../shared/search'
import { whatsNew } from '../../shared/changelog'
import { normalize } from '../../shared/text'
import { buildDeck, buildPlan, chapterKey, idleBackdrop, planTitle, themeFor, type Chapter, type DeckSlide, type Open } from './deck'
import { newDeck, SlideEditor } from './editor'
import { useLang } from './lang'
import { SettingsDialog, shortcut, type Section } from './settings'
import { QuickSearch } from './quick-search'
import type { Detection } from '../../shared/detections'
import { captureRecording, ListeningPanel, useListening, type Capture } from './listening'
import { AlertDialog, IdleDialog, ImportDialog, OutputsDialog, PlanTimerDialog, SongDialog, TextDialog, ThemesDialog, TimerDialog, TranslationsDialog, WelcomeDialog, WhatsNewDialog } from './dialogs'
import { BibleTab, DecksTab, MediaTab, PlanTab, SongsTab, type Tab } from './library'
import { backgroundOf, LayoutContext, LiveView, Thumb, TimerText, useNow } from './slides'
import { CrashGuard, Empty, Segmented } from './ui'
import './slide.css'
import './operator.css'

type DialogState =
  | { kind: 'themes' | 'timer' | 'alert' | 'outputs' | 'search' | 'idle' }
  | { kind: 'settings'; section: Section }
  | { kind: 'deck'; deck: CustomDeck; toPlan?: boolean }
  | { kind: 'import'; scan: ImportScan; welcome?: boolean }
  | { kind: 'welcome' }
  | { kind: 'news'; version: string; seen: string }
  | { kind: 'planTimer'; item: Extract<PlanItem, { kind: 'timer' }> | null }
  | { kind: 'translations' }
  | { kind: 'song'; song: Song | null; start?: Partial<Pick<Song, 'title' | 'text' | 'book'>> }
  | { kind: 'text'; item: Extract<PlanItem, { kind: 'text' }> | null }

const tabs = (): [Tab, string, typeof Music][] => [
  ['plan', t('main.plan'), ListMusic],
  ['songs', t('main.songs'), Music],
  ['bible', t('main.bible'), BookOpen],
  ['decks', t('main.slides'), Presentation],
  ['media', t('main.media'), Image]
]

const slideWords = (s: Slide): string =>
  s.type === 'text' ? [s.text, s.second?.text].filter(Boolean).join('\n') : s.type === 'media' ? s.name : s.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('\n')

function RecordTime({ device }: { device: string }) {
  const [start] = useState(Date.now)
  const now = useNow(true)
  return <span className="record-time">{t('audio.recording')} {formatTimer(now - start, 'elapsed')} <small>{device}</small></span>
}

/** Режим «Рядки»: номер або слово переводить вибір на потрібний рядок, Enter виводить його. */
function LineSearch({ find, show, move }: { find: (q: string) => boolean; show: () => void; move: (dir: 1 | -1) => void }) {
  const [query, setQuery] = useState('')
  const [ok, setOk] = useState(true)
  return (
    <input
      type="search" className="line-search" aria-label={t('view.find')} placeholder={t('view.find')} aria-invalid={!ok} value={query}
      onChange={(e) => {
        const q = e.target.value.trim()
        setQuery(e.target.value)
        setOk(!q || find(q))
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          move(e.key === 'ArrowDown' ? 1 : -1)
        } else if (e.key === 'Enter' && query.trim() && ok) show()
      }}
    />
  )
}

function App({ initial, initialLive, initialOutputs }: { initial: Library; initialLive: LiveState; initialOutputs: OutputsState }) {
  const lang = useLang()
  const [lib, setLib] = useState(initial)
  const [live, setLive] = useState(initialLive)
  const [outputs, setOutputs] = useState(initialOutputs)
  const [translations, setTranslations] = useState<TranslationInfo[]>([])
  const [tab, setTab] = useState<Tab>(initial.plan.length ? 'plan' : 'songs')
  const [open, setOpenState] = useState<Open | null>(null)
  const [planId, setPlanId] = useState<string | null>(null)
  const [chapter, setChapter] = useState<Chapter>({ id: '', verses: [], second: [] })
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  /** Вибраний слайд. На екран зали він іде лише після «Висвітлити». */
  const [picked, setPicked] = useState<string | null>(null)
  const [chapters, setChapters] = useState<ReadonlyMap<string, Chapter>>(new Map())

  const fail = useCallback((e: unknown) => {
    const text = e instanceof Error ? e.message : String(e)
    setError(text.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
  }, [])

  // Пульт оновлюється одразу, не чекаючи відповіді: інакше швидке друге натискання рахувалося б від старого стану.
  const liveRef = useRef(initialLive)
  const pending = useRef(0)
  const accept = useCallback((s: LiveState) => {
    if (pending.current) return
    liveRef.current = s
    setLive(s)
  }, [])
  const [chosen, setChosen] = useState<Target>(null)
  const own = useMemo(() => outputs.displays.filter((d) => d.role === 'own'), [outputs])
  // Окремий екран вимкнули або від'єднали: показуємо знову в залу.
  const target: Target = own.length && (chosen === 'all' || own.some((d) => d.id === chosen)) ? chosen : null
  const aim = useRef({ target, ids: own.map((d) => d.id) })
  aim.current = { target, ids: own.map((d) => d.id) }
  const update = useCallback((change: Partial<LiveState>, to: Target = aim.current.target) => {
    const patch = patchFor(liveRef.current, to, change, aim.current.ids)
    liveRef.current = { ...liveRef.current, ...patch }
    setLive(liveRef.current)
    pending.current++
    window.svitlo
      .updateLive(patch)
      .catch(fail)
      .finally(() => {
        if (--pending.current === 0) void window.svitlo.getLive().then(accept)
      })
  }, [accept, fail])

  /** Екран, на який зараз показує оператор */
  const air = viewFor(live, target)
  const airNow = (): LiveState => viewFor(liveRef.current, aim.current.target)

  const save = useCallback((patch: Partial<Library>) => {
    setLib((l) => ({ ...l, ...patch }))
    window.svitlo.saveLibrary(patch).catch((e) => fail(t('main.couldNotSaveTheChanges', { p0: e instanceof Error ? e.message : e })))
    if (patch.settings) {
      const { transition, transitionMs, layout, stage } = patch.settings
      setLang(patch.settings.lang)
      update({ transition, transitionMs, layout, stage })
    }
  }, [fail, update])

  const reload = useCallback(async () => {
    const list = await window.svitlo.translations()
    setTranslations(list)
    return list
  }, [])

  useEffect(() => {
    const offLive = window.svitlo.onLive(accept)
    const offOutputs = window.svitlo.onOutputs(setOutputs)
    Promise.all([reload(), window.svitlo.updateInfo()]).then(([list, { current }]) => {
      const seen = initial.settings.seenVersion
      if (!initial.settings.welcomed && !list.some((x) => x.custom)) setDialog((d) => d ?? { kind: 'welcome' })
      else if (seen !== current && whatsNew(seen, current).length) setDialog((d) => d ?? { kind: 'news', version: current, seen })
    }).catch(fail)
    window.svitlo.notices().then((n) => n.length && setNotice(n.join(' ')), fail)
    return () => {
      offLive()
      offOutputs()
    }
  }, [])

  // Індекс пісень оновлюється після кожної зміни бібліотеки, у вільний час.
  useEffect(() => {
    const id = requestIdleCallback(() => indexSongs(lib.songs))
    return () => cancelIdleCallback(id)
  }, [lib.songs])

  const importFrom = async (source: 'songs' | 'bible' | 'folder', welcome = false): Promise<void> => {
    try {
      const scan = await window.svitlo.scanModules(source)
      if (scan) setDialog({ kind: 'import', scan, welcome })
    } catch (e) {
      fail(e)
    }
  }
  const commitImport = async (ids: string[]): Promise<ImportResult> => {
    const r = await window.svitlo.commitImport(ids)
    // Головний процес уже записав пісні на диск, тут лише показуємо новий список.
    setLib((l) => ({ ...l, songs: r.songs }))
    if (r.translations.length) {
      await reload()
      // Вбудований переклад Куліша потрібен лише доти, доки немає сучаснішого.
      const best = r.translations.find((t) => t.nameEn === 'Ohienko') ?? r.translations.find((t) => t.lang === 'uk' && !t.partial)
      if (best && ['kp', 'kjv'].includes(lib.settings.translation)) save({ settings: { ...lib.settings, translation: best.id } })
    }
    if (r.added === 1) setOpen({ kind: 'song', songId: r.songs[r.songs.length - 1].id })
    return r
  }

  const setOpen = useCallback((o: Open, plan?: string) => {
    setOpenState(o)
    setPlanId(plan ?? null)
    setPicked(null)
  }, [])

  const secondId = open?.kind === 'bible' && lib.settings.secondTranslation !== open.translation && translations.some((t) => t.id === lib.settings.secondTranslation) ? lib.settings.secondTranslation : null
  const chapterId = open?.kind === 'bible' ? `${open.translation}:${open.book}:${open.chapter}:${secondId}` : ''
  useEffect(() => {
    if (open?.kind !== 'bible') return
    let alive = true
    const { translation, book, chapter: n } = open
    Promise.all([window.svitlo.chapter(translation, book, n), secondId ? window.svitlo.parallel(translation, secondId, book, n) : []])
      .then(([verses, second]) => alive && setChapter({ id: chapterId, verses, second }), fail)
    return () => {
      alive = false
    }
  }, [chapterId])

  // Для всього плану потрібні розділи всіх його віршів.
  const second = translations.some((x) => x.id === lib.settings.secondTranslation) ? lib.settings.secondTranslation : null
  const needed = useMemo(
    () => (open?.kind === 'plan' ? lib.plan.flatMap((p) => (p.kind === 'bible' ? [p] : [])) : []),
    [open?.kind, lib.plan]
  )
  useEffect(() => {
    if (!needed.length) return
    let alive = true
    void Promise.all(
      needed.map(async (b): Promise<[string, Chapter]> => {
        const other = second === b.translation ? null : second
        const [verses, parallel] = await Promise.all([window.svitlo.chapter(b.translation, b.book, b.chapter), other ? window.svitlo.parallel(b.translation, other, b.book, b.chapter) : []])
        return [chapterKey(b, second), { id: '', verses, second: parallel }]
      })
    ).then((list) => alive && setChapters(new Map(list)), fail)
    return () => {
      alive = false
    }
  }, [needed, second, translations])

  const loading = open?.kind === 'bible' && chapter.id !== chapterId
  const deck = useMemo(() => {
    if (!open || loading) return null
    const info = (id: string | null): TranslationInfo | undefined => translations.find((x) => x.id === id)
    if (open.kind === 'plan') return buildPlan(lib, (b) => chapters.get(chapterKey(b, second)), info, second)
    return buildDeck(lib, open, chapter, open.kind === 'bible' ? info(open.translation) : undefined, info(secondId))
  }, [lib.songs, lib.themes, lib.media, lib.decks, lib.settings, open?.kind === 'plan' && lib.plan, chapters, second, open, chapter, loading, translations, secondId, lang])

  const from = open?.kind === 'bible' ? open.from : null
  const to = open?.kind === 'bible' ? open.to : null
  const inRange = (s: DeckSlide): boolean => from !== null && !!s.verses && s.verses[1] >= from && s.verses[0] <= (to ?? from)

  useEffect(() => {
    if (from !== null) grid.current?.querySelector('.in-range')?.scrollIntoView({ block: 'center' })
    else grid.current?.scrollTo(0, 0)
  }, [chapterId, from, loading])

  const remember = (title: string, s: DeckSlide): void => {
    const from = s.source ?? open
    if (!from || from.kind === 'media' || from.kind === 'text' || from.kind === 'timer' || from.kind === 'plan') return
    const at: HistoryItem['open'] =
      from.kind === 'song' ? { kind: 'song', songId: from.songId }
      : from.kind === 'deck' ? { kind: 'deck', deckId: from.deckId }
      : { kind: 'bible', translation: from.translation, book: from.book, chapter: from.chapter, together: from.together, from: s.verses?.[0] ?? from.from, to: s.verses?.[1] ?? from.to }
    const name = from.kind === 'bible' && s.verses ? formatRef(from.book, from.chapter, ...s.verses) : s.source ? planTitle(lib, s.source) : title
    if (lib.history[0]?.title === name) return
    save({ history: [{ id: crypto.randomUUID(), title: name, at: Date.now(), open: at }, ...lib.history].slice(0, 200) })
  }
  const show = (i: number): void => {
    const s = deck?.slides[i]
    if (!s) return
    const shown = { key: s.key, title: s.source ? planTitle(lib, s.source) : deck.title, next: deck.slides[i + 1]?.slide ?? null, black: false, blackout: false }
    if (s.timer) {
      update({ ...shown, slide: null, backdrop: backgroundOf(s.slide), timer: startTimer({ ...defaultTimer, ...s.timer, onScreen: true, color: s.slide.type === 'text' ? s.slide.theme.textColor : undefined }, Date.now()) })
    } else {
      // Таймер плану займав увесь екран: коли його слайд минув, він не має лишатися в кутку.
      const leaving = airNow().key?.startsWith('timer:')
      update({
        ...shown, slide: s.slide, backdrop: backgroundOf(s.slide) ?? airNow().backdrop,
        ...(leaving ? { timer: { ...liveRef.current.timer, onScreen: false } } : {})
      })
    }
    remember(deck.title, s)
    pick(s.key)
  }
  const pick = (key: string): void => {
    setPicked(key)
    grid.current?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  /** Вибраний слайд, а якщо вибору не було: той, що в ефірі, потім перший із знайденого місця. */
  const pickedAt = (): number => {
    if (!deck) return -1
    for (const key of [picked, airNow().key]) {
      const i = deck.slides.findIndex((s) => s.key === key)
      if (i >= 0) return i
    }
    return Math.max(0, deck.slides.findIndex(inRange))
  }
  /** Те, що піде на екран після «Висвітлити» */
  const selected = deck?.slides[pickedAt()]
  const select = (dir: 1 | -1): void => {
    const s = deck?.slides[picked || airNow().key ? pickedAt() + dir : pickedAt()]
    if (s) pick(s.key)
  }
  /** Те, що прибрали останнім: «Висвітлити» поверне його, навіть якщо в центрі вже нічого не відкрито. */
  const cleared = useRef(new Map<Target, Pick<LiveState, 'key' | 'slide' | 'backdrop' | 'next'>>())
  const present = (): void => {
    if (deck?.slides.length) show(pickedAt())
    else if (cleared.current.has(target)) update({ ...cleared.current.get(target), black: false, blackout: false })
  }
  const planStep = (dir: 1 | -1): void => {
    if (open?.kind === 'plan') {
      // У загальному списку переходимо до першого слайда сусіднього елемента.
      const starts = deck?.slides.flatMap((s, i) => (s.group ? [i] : [])) ?? []
      const now = deck?.slides.findIndex((s) => s.key === airNow().key) ?? -1
      const item = now < 0 ? -1 : starts.filter((i) => i <= now).length - 1
      const to = starts[item + dir]
      return to === undefined ? undefined : show(to)
    }
    const at = lib.plan.findIndex((p) => p.id === planId)
    const item = lib.plan[at < 0 ? (dir === 1 ? 0 : -1) : at + dir]
    if (item) goLive(item, undefined, item.id)
  }
  const step = (dir: 1 | -1): void => {
    if (!deck) return
    const at = deck.slides.findIndex((s) => s.key === airNow().key)
    if (at >= 0) {
      const beyond = !deck.slides[at + dir] || (open?.kind === 'bible' && !!planId && from !== null && inRange(deck.slides[at]) && !inRange(deck.slides[at + dir]))
      if (!beyond) return show(at + dir)
      // Елемент плану закінчився: переходимо до сусіднього. Назад: на його останній слайд.
      const next = planId ? lib.plan[lib.plan.findIndex((p) => p.id === planId) + dir] : undefined
      if (next) goLive(next, undefined, next.id, dir === -1)
      else if (deck.slides[at + dir]) show(at + dir)
    }
    else if (dir === 1) show(Math.max(0, deck.slides.findIndex(inRange)))
  }
  // Показ місця, розділ якого ще завантажується: виконується, щойно слайди готові.
  const [queued, setQueued] = useState<{ open: Open; line?: string; last?: boolean } | null>(null)
  useEffect(() => {
    if (!queued || !deck || open !== queued.open) return
    setQueued(null)
    const line = normalize(queued.line ?? '')
    const i = queued.last ? deck.slides.findLastIndex((s) => open.kind !== 'bible' || inRange(s)) : open.kind !== 'bible' ? Math.max(0, line ? deck.slides.findIndex((s) => s.slide.type === 'text' && normalize(s.slide.text).includes(line)) : 0) : deck.slides.findIndex(inRange)
    if (deck.slides[i]) show(i)
    else fail(t('main.thisTranslationDoesNotHave'))
  }, [queued, deck, open])
  /** Відкриває і одразу показує залі. line: який рядок пісні шукали. */
  const goLive = (o: Open, line?: string, plan?: string, last = false): void => {
    setOpen(o, plan)
    setQueued({ open: o, line, last })
  }

  const toOpen = (d: Detection): BibleOpen => ({
    kind: 'bible', translation: d.translation ?? lib.settings.translation, book: d.book, chapter: d.chapter, from: d.from, to: d.to, together: d.from !== null && d.to! > d.from
  })
  const showDetection = (d: Detection): void => {
    setTab('bible')
    goLive(toOpen(d))
  }
  const singing = !!live.key?.startsWith('song:') && !live.black && !live.blackout
  const listening = useListening(lib.settings, showDetection, (c) => ({ next: () => step(1), prev: () => step(-1), black, clear, clearAll })[c](), singing, translations)
  useEffect(() => {
    if (open?.kind === 'bible') listening.setContext(open.book, open.chapter, open.to ?? open.from)
  }, [open])

  const black = (): void => update({ black: !airNow().black })
  const blackout = (): void => update({ blackout: !liveRef.current.blackout })
  const idle = useMemo(() => idleBackdrop(lib), [lib.themes, lib.media, lib.settings.idleThemeId, lib.settings.idleMediaId])
  /** Прибирає лише текст: на екрані лишається фон очікування або фон останнього слайда. */
  const clear = (): void => {
    clearOn(aim.current.target)
  }
  const clearOn = (to: Target): void => {
    const { key, slide, backdrop, next, timer } = viewFor(liveRef.current, to)
    if (slide) cleared.current.set(to, { key, slide, backdrop, next })
    update({ key: null, slide: null, next: null, backdrop: idle ?? backdrop, ...(key?.startsWith('timer:') ? { timer: { ...timer, onScreen: false } } : {}) }, to)
  }
  const clearAll = (): void => {
    for (const to of [null, ...aim.current.ids]) clearOn(to)
    update({ alert: null, timer: { ...liveRef.current.timer, onScreen: false } }, null)
  }
  // Фон очікування видно одразу після запуску і після зміни теми, якщо тексту на екрані немає.
  const idleKey = JSON.stringify(idle)
  useEffect(() => {
    if (!idle) return
    for (const to of [null, ...own.map((d) => d.id)]) if (!viewFor(liveRef.current, to).slide) update({ backdrop: idle }, to)
  }, [idleKey, own.map((d) => d.id).join()])

  const lines = lib.settings.view === 'lines'
  const [recording, setRecording] = useState<(Capture & { path: string }) | null>(null)
  const recorder = useRef<(Capture & { path: string }) | null>(null)
  const recordBusy = useRef(false)
  const stopRecord = async (): Promise<void> => {
    recorder.current?.stop()
    recorder.current = null
    setRecording(null)
    const done = await window.svitlo.stopRecording()
    if (done) setNotice(t('audio.saved', { p0: formatTimer(done.seconds * 1000, 'elapsed'), p1: done.path }))
  }
  const toggleRecord = async (): Promise<void> => {
    // Друге натискання, доки пристрій вмикається, запустило б два записи.
    if (recordBusy.current) return
    recordBusy.current = true
    try {
      if (recorder.current) return await stopRecord()
      let { settings } = lib
      if (!settings.recordDir) {
        const recordDir = await window.svitlo.chooseRecordDir()
        if (!recordDir) return
        settings = { ...settings, recordDir }
        await window.svitlo.saveLibrary({ settings })
        save({ settings })
      }
      recorder.current = await captureRecording(settings, () => {}, () => {
        void stopRecord().then(() => fail(t('listening.theSoundSourceWasDisconnected')), fail)
      })
      setRecording(recorder.current)
    } catch (e) {
      await window.svitlo.stopRecording().catch(() => {})
      fail(e)
    } finally {
      recordBusy.current = false
    }
  }
  useEffect(() => window.svitlo.onRecordFailed((message) => {
    recorder.current?.stop()
    recorder.current = null
    setRecording(null)
    fail(message)
  }), [])

  const applyTheme = (id: string): void => {
    if (!lib.themes.some((x) => x.id === id)) return fail(t('keys.targetGone'))
    const { key, slide } = airNow()
    const bible = key ? key.startsWith('bible:') : open?.kind === 'bible'
    save({ settings: { ...lib.settings, [bible ? 'bibleThemeId' : 'songThemeId']: id } })
    if (slide?.type !== 'text') return
    const next = { ...slide, theme: themeFor(lib, id, id) }
    update({ slide: next, backdrop: backgroundOf(next) })
  }
  /** Слайд пісні за роллю: приспів або куплет із номером. */
  const showPart = (part: string): void => {
    const i = deck?.slides.findIndex((s) => isPart(s.label, part)) ?? -1
    if (open?.kind === 'song' && i >= 0) show(i)
  }
  /** Власна клавіша: тема, пісня, елемент плану, слайди, медіа, таймер або повідомлення. */
  const runTarget = (target: string): void => {
    const kind = target.slice(0, target.indexOf(':'))
    const id = target.slice(kind.length + 1)
    const item = lib.plan.find((p) => p.id === id)
    const alert = lib.settings.savedAlerts.find((a) => a.text === id)
    if (kind === 'theme') applyTheme(id)
    else if (kind === 'part') showPart(id)
    else if (kind === 'timer') update({ timer: startTimer({ ...defaultTimer, durationMs: Number(id) * 60_000, onScreen: true }, Date.now()) }, null)
    else if (kind === 'plan' && item) goLive(item, undefined, item.id)
    else if (kind === 'song' && lib.songs.some((x) => x.id === id)) goLive({ kind: 'song', songId: id })
    else if (kind === 'deck' && lib.decks.some((x) => x.id === id)) goLive({ kind: 'deck', deckId: id })
    else if (kind === 'media' && lib.media.some((x) => x.id === id)) goLive({ kind: 'media', mediaId: id })
    else if (kind === 'alert' && alert) update({ alert })
    else fail(t('keys.targetGone'))
  }

  /** Поле може з'явитися лише після перемикання вкладки, тому чекаємо на перемальовування. */
  const focusOn = (selector: string): void => {
    setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>(selector)
      input?.focus()
      input?.select()
    }, 30)
  }
  const find = (where: 'bible' | 'songs'): void => {
    setTab(where)
    focusOn('.tab-body input[type=search]')
  }

  const actions: Record<ActionId, () => void> = {
    show: present,
    selectNext: () => select(1),
    selectPrev: () => select(-1),
    planNext: () => planStep(1),
    planPrev: () => planStep(-1),
    themes: () => setDialog({ kind: 'themes' }),
    timer: () => setDialog({ kind: 'timer' }),
    outputs: () => setDialog({ kind: 'outputs' }),
    lines: () => save({ settings: { ...lib.settings, view: lib.settings.view === 'lines' ? 'slides' : 'lines' } }),
    record: () => void toggleRecord(),
    next: () => step(1),
    prev: () => step(-1),
    first: () => show(0),
    last: () => deck && show(deck.slides.length - 1),
    clear,
    black,
    clearAll,
    blackout,
    search: () => setDialog({ kind: 'search' }),
    findBible: () => find('bible'),
    findSong: () => find('songs'),
    findLine: () => {
      if (!lines) save({ settings: { ...lib.settings, view: 'lines' } })
      focusOn('.line-search')
    },
    plan: () => setTab('plan'),
    songs: () => setTab('songs'),
    bible: () => setTab('bible'),
    decks: () => setTab('decks'),
    media: () => setTab('media'),
    addToPlan: () => deck && addToPlan(),
    settings: () => setDialog({ kind: 'settings', section: 'general' }),
    listen: () => void (['off', 'error'].includes(listening.status) ? listening.start() : listening.stop()),
    showHeard: () => {
      const d = listening.found.find((x) => x.from !== null)
      if (d) showDetection(d)
    },
    timerToggle: () => {
      const { timer } = liveRef.current
      update({ timer: timer.running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()) })
    },
    timerShow: () => update({ timer: { ...liveRef.current.timer, onScreen: !liveRef.current.timer.onScreen } }, null),
    alert: () => setDialog({ kind: 'alert' }),
    alertClear: () => update({ alert: null })
  }
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const combo = comboOf(e)
    if (!combo || e.defaultPrevented) return
    const field = !!(e.target as HTMLElement).closest('input, textarea, select')
    const digit = /^Digit([1-9])$/.exec(combo)
    // Esc прибирає текст звідусіль, навіть із поля пошуку. Відкритий діалог або список він лише закриває.
    if (combo === 'Escape') {
      if (dialog || e.repeat || (e.target as HTMLElement).closest('select')) return
      e.preventDefault()
      return clear()
    }
    const action = actionFor(lib.settings.keys, combo)
    // Погасити екрани можна навіть тоді, коли відкрито діалог.
    if (dialog && action !== 'blackout') return
    if (field && isTyping(combo)) return
    if (!action && !(digit && lib.settings.digits)) return
    e.preventDefault()
    // Утримана стрілка ↑ ↓ гортає вибір; решта дій від утримування не повторюється.
    if (e.repeat && action !== 'selectNext' && action !== 'selectPrev') return
    if (action) (ACTIONS.some((a) => a.id === action) ? actions[action as ActionId] : () => runTarget(action))()
    else show(Number(digit![1]) - 1)
  }
  const [release, setUpdate] = useState<UpdateState>({ status: 'idle' })
  const [version, setVersion] = useState('')
  useEffect(() => {
    void window.svitlo.updateInfo().then((i) => { setUpdate(i.state); setVersion(i.current) })
    return window.svitlo.onUpdate(setUpdate)
  }, [])
  const onEscape = useRef(clear)
  onEscape.current = clear
  useEffect(() => window.svitlo.onEscape(() => onEscape.current()), [])
  const spaceBusy = useRef(true)
  spaceBusy.current = actionFor(lib.settings.keys, 'Space') !== null
  useEffect(() => {
    const down = (e: KeyboardEvent): void => keys.current(e)
    // Пробіл перемикає слайд, тож не має ще й натискати кнопку у фокусі.
    const up = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement
      if (e.code === 'Space' && spaceBusy.current && !el.closest('dialog, input, textarea, select')) e.preventDefault()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const addToPlan = (): void => {
    if (!open || open.kind === 'text' || open.kind === 'timer' || open.kind === 'plan') return
    const id = crypto.randomUUID()
    const item: PlanItem =
      open.kind === 'bible' ? { ...open, id, from: open.from ?? 1, to: open.to ?? open.from ?? chapter.verses.length } : { ...open, id }
    save({ plan: [...lib.plan, item] })
  }

  /** Нове з панелі плану стає після вибраного елемента, щоб вставляти слайди між піснями. */
  const inserted = (item: PlanItem): PlanItem[] => {
    const at = lib.plan.findIndex((p) => p.id === planId)
    return at < 0 ? [...lib.plan, item] : lib.plan.toSpliced(at + 1, 0, item)
  }
  const savePlanItem = (item: Extract<PlanItem, { kind: 'text' | 'timer' }>): void => {
    const exists = lib.plan.some((p) => p.id === item.id)
    save({ plan: exists ? lib.plan.map((p) => (p.id === item.id ? item : p)) : inserted(item) })
    setOpen(item, item.id)
    setDialog(null)
  }
  const editItem = (item: PlanItem): void => {
    if (item.kind === 'text') setDialog({ kind: 'text', item })
    if (item.kind === 'timer') setDialog({ kind: 'planTimer', item })
    if (item.kind === 'song') setDialog({ kind: 'song', song: lib.songs.find((x) => x.id === item.songId) ?? null })
    const deck = item.kind === 'deck' && lib.decks.find((d) => d.id === item.deckId)
    if (deck) setDialog({ kind: 'deck', deck })
  }

  const saveSong = (song: Song): void => {
    const exists = lib.songs.some((s) => s.id === song.id)
    save({ songs: exists ? lib.songs.map((s) => (s.id === song.id ? song : s)) : [...lib.songs, song] })
    setOpen({ kind: 'song', songId: song.id }, exists ? (planId ?? undefined) : undefined)
    setDialog(null)
  }
  const deleteSong = (song: Song): void => {
    save({ songs: lib.songs.filter((s) => s.id !== song.id), plan: lib.plan.filter((p) => p.kind !== 'song' || p.songId !== song.id) })
    setOpenState(null)
    setDialog(null)
  }
  const removeTranslation = async (tr: TranslationInfo): Promise<void> => {
    if (!(await window.svitlo.confirm(t('main.removeTheTranslationFromThe', { p0: tr.name }), t('main.delete')))) return
    try {
      await window.svitlo.removeTranslation(tr.id)
      const next = translations.find((x) => x.id !== tr.id)!.id
      const { settings } = lib
      save({
        settings: {
          ...settings,
          translation: settings.translation === tr.id ? next : settings.translation,
          secondTranslation: settings.secondTranslation === tr.id ? null : settings.secondTranslation
        },
        plan: lib.plan.map((p) => (p.kind === 'bible' && p.translation === tr.id ? { ...p, translation: next } : p))
      })
      if (open?.kind === 'bible' && open.translation === tr.id) setOpen({ ...open, translation: next })
      await reload()
    } catch (e) {
      fail(e)
    }
  }
  const saveDeck = (d: CustomDeck, toPlan = false): void => {
    const item: PlanItem = { id: crypto.randomUUID(), kind: 'deck', deckId: d.id }
    save({
      decks: lib.decks.some((x) => x.id === d.id) ? lib.decks.map((x) => (x.id === d.id ? d : x)) : [...lib.decks, d],
      ...(toPlan ? { plan: inserted(item) } : {})
    })
    setOpen({ kind: 'deck', deckId: d.id }, toPlan ? item.id : lib.plan.find((p) => p.id === planId && p.kind === 'deck' && p.deckId === d.id)?.id)
    setDialog(null)
  }
  /** Кожна картинка стає окремим слайдом на весь екран. Файли вже скопійовано в теку media. */
  const pictureDeck = (items: MediaItem[], title: string, toPlan: boolean): void => {
    const images = items.filter((m) => m.kind === 'image')
    if (!images.length) return
    const d: CustomDeck = {
      id: crypto.randomUUID(), title,
      slides: images.map((m) => ({ id: crypto.randomUUID(), background: { kind: 'media', mediaId: m.id }, elements: [] }))
    }
    const item: PlanItem = { id: crypto.randomUUID(), kind: 'deck', deckId: d.id }
    save({ media: [...lib.media, ...items], decks: [...lib.decks, d], ...(toPlan ? { plan: inserted(item) } : {}) })
    setOpen({ kind: 'deck', deckId: d.id }, toPlan ? item.id : undefined)
  }
  const addPictures = async (toPlan: boolean): Promise<void> => {
    const items = await window.svitlo.importMedia().catch((e) => { fail(e); return [] })
    if (items.length && !items.some((m) => m.kind === 'image')) save({ media: [...lib.media, ...items] })
    pictureDeck(items, items[0]?.name ?? '', toPlan)
  }
  const importSlides = async (): Promise<void> => {
    try {
      const p = await window.svitlo.importPresentation()
      if (!p) return
      if (p.images.length) {
        setTab('decks')
        pictureDeck(p.images, p.title, false)
      }
      if (p.slides.length) {
        setDialog({ kind: 'song', song: null, start: { title: p.title, text: p.slides.join('\n\n') } })
        if (p.empty) setNotice(t('pres.someEmpty', { p0: p.empty }))
      } else if (!p.images.length) fail(t('pres.noText'))
    } catch (e) {
      fail(e)
    }
  }
  const deleteDeck = (d: CustomDeck): void => {
    save({ decks: lib.decks.filter((x) => x.id !== d.id), plan: lib.plan.filter((p) => p.kind !== 'deck' || p.deckId !== d.id) })
    setOpenState(null)
    setDialog(null)
  }
  const importMedia = async (): Promise<MediaItem[]> => {
    const items = await window.svitlo.importMedia().catch((e) => { fail(e); return [] })
    if (items.length) save({ media: [...lib.media, ...items] })
    return items
  }
  const extend = (s: DeckSlide): void => {
    if (open?.kind !== 'bible' || !s.verses) return
    const a = open.from ?? s.verses[0]
    setOpen({ ...open, from: Math.min(a, s.verses[0]), to: Math.max(a, s.verses[1]), together: false }, planId ?? undefined)
  }
  const deleteMedia = async (id: string): Promise<void> => {
    const m = lib.media.find((x) => x.id === id)
    if (!m || !(await window.svitlo.confirm(t('main.removeFromTheAppThe', { p0: m.name }), t('main.delete')))) return
    save({ media: lib.media.filter((x) => x.id !== id), plan: lib.plan.filter((p) => p.kind !== 'media' || p.mediaId !== id) })
    setOpenState(null)
    window.svitlo.deleteMedia(m.file).catch(fail)
  }

  const isOut = outputs.windowOpen || outputs.displays.some((d) => d.role === 'main' || d.role === 'own')
  const targets: [Target, string][] = [[null, t('feeds.hall')], ...own.map((d): [Target, string] => [d.id, d.label]), ['all', t('feeds.all')]]
  /** На якому іншому екрані зараз цей слайд */
  const elsewhere = (key: string): string => target === 'all' ? '' : targets.filter(([id]) => id !== 'all' && id !== target && viewFor(live, id).key === key).map(([, name]) => name).join(', ')
  const song = open?.kind === 'song' ? lib.songs.find((s) => s.id === open.songId) : undefined
  /** Усі слайди пісні на весь екран. Повторне натискання лишає рядки цілими. */
  const songTheme = lib.themes.find((x) => x.id === song?.themeId) ?? lib.themes.find((x) => x.id === lib.settings.songThemeId) ?? lib.themes[0]
  const filled = (songTheme.fill ?? true) && !lib.settings.layout.keepLines
  const fitSong = (): void => save({
    settings: { ...lib.settings, layout: { ...lib.settings.layout, keepLines: filled } },
    ...(songTheme.fill === false && !filled ? { themes: lib.themes.map((x) => (x.id === songTheme.id ? { ...x, fill: true } : x)) } : {})
  })
  const pickedKey = deck?.slides[pickedAt()]?.key
  const props = { lib, save, open, setOpen, fail }
  const close = (): void => setDialog(null)
  const key = (id: ActionId) => { const k = shortcut(lib.settings, id); return k && <kbd>{k}</kbd> }
  const visible = translations.filter((x) => !lib.settings.hiddenTranslations.includes(x.id) || x.id === lib.settings.translation || x.id === lib.settings.secondTranslation)

  return (
    <LayoutContext.Provider value={lib.settings.layout}>
    <div className="app" style={{ zoom: lib.settings.uiScale, ['--thumb' as string]: `${lib.settings.thumbSize}px` }}>
      <nav className="topbar">
        <span className="brand">Світло</span>
        <button onClick={() => setDialog({ kind: 'themes' })}><Palette size={17} />{t('main.themes')}</button>
        <button onClick={() => setDialog({ kind: 'timer' })}>
          <AlarmClock size={17} />{t('main.timer')}
          {(live.timer.running || live.timer.accumulatedMs > 0) && <span className="mini-timer"><TimerText timer={live.timer} /></span>}
        </button>
        <button onClick={() => setDialog({ kind: 'alert' })}><Megaphone size={17} />{t('main.message')}</button>
        {(release.status === 'available' || release.status === 'ready') && <button className="new-version" onClick={() => setDialog({ kind: 'settings', section: 'general' })}><Download size={17} />{t('update.badge', { p0: release.version })}</button>}
        <button className="end" title={shortcut(lib.settings, 'search')} onClick={() => setDialog({ kind: 'search' })}><Search size={17} />{t('search.title')}</button>
        <button onClick={() => setDialog({ kind: 'outputs' })}><MonitorUp size={17} />{t('main.screens')}</button>
        <button onClick={() => setDialog({ kind: 'settings', section: 'general' })}><Gear size={17} />{t('main.settings')}</button>
      </nav>

      <aside className="library">
        <div className="tabs" role="tablist">
          {tabs().map(([id, label, Icon]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}><Icon size={18} />{label}</button>
          ))}
        </div>
        <div className="tab-body" role="tabpanel">
          {tab === 'plan' && <PlanTab {...props} planId={planId} editText={(item) => setDialog({ kind: 'text', item })} editTimer={() => setDialog({ kind: 'planTimer', item: null })} addDeck={() => setDialog({ kind: 'deck', deck: newDeck(), toPlan: true })} addPictures={() => void addPictures(true)} editItem={editItem} />}
          {tab === 'songs' && <SongsTab {...props} presentation={() => void importSlides()} importFrom={(f) => void importFrom(f)} editSong={(s, book) => setDialog({ kind: 'song', song: s, start: book ? { book } : undefined })} />}
          {tab === 'bible' && <BibleTab {...props} goLive={goLive} translations={visible} manage={() => setDialog({ kind: 'translations' })} />}
          {tab === 'decks' && <DecksTab {...props} addPictures={() => void addPictures(false)} edit={(deck) => setDialog({ kind: 'deck', deck: deck ?? newDeck() })} />}
          {tab === 'media' && <MediaTab {...props} />}
        </div>
      </aside>

      <main>
        {deck ? (
          <>
            <header className="deck-head">
              <div><h1>{deck.title}</h1><p>{deck.subtitle}</p></div>
              {song && <button className="toggle" aria-pressed={filled} title={t('fit.hint')} onClick={fitSong}><Maximize size={16} />{t('fit.button')}</button>}
              {song && <button onClick={() => setDialog({ kind: 'song', song })}><Pencil size={16} />{t('main.edit')}</button>}
              {open?.kind === 'bible' && open.from !== null && (open.to ?? open.from) > open.from && (
                <Segmented
                  label={t('main.selectedVerses')}
                  value={open.together ? 'together' : 'single'}
                  onChange={(v) => setOpen({ ...open, together: v === 'together' }, planId ?? undefined)}
                  options={[['single', t('main.oneByOne')], ['together', t('main.together')]]}
                />
              )}
              {open?.kind === 'deck' && <button onClick={() => setDialog({ kind: 'deck', deck: lib.decks.find((d) => d.id === open.deckId)! })}><Pencil size={16} />{t('main.edit')}</button>}
              {open?.kind === 'media' && <button onClick={() => void deleteMedia(open.mediaId)}><Trash2 size={16} />{t('main.delete')}</button>}
              <Segmented label={t('view.title')} value={lib.settings.view} onChange={(view) => save({ settings: { ...lib.settings, view } })} options={[['slides', t('main.slides')], ['lines', t('view.lines')]]} />
              {open && !['text', 'timer', 'plan'].includes(open.kind) && <button onClick={addToPlan}><Plus size={16} />{t('main.addToPlan')}</button>}
            </header>
            {lines && deck.slides.length > 1 && (
              <LineSearch
                key={deck.title}
                find={(q) => {
                  const n = /^\d+$/.test(q) ? Number(q) : null
                  const words = normalize(q)
                  const s = !words ? undefined
                    : n !== null ? deck.slides.find((x, i) => (x.verses ? x.verses[0] <= n && x.verses[1] >= n : i + 1 === n))
                    : deck.slides.find((x) => ` ${normalize(slideWords(x.slide))}`.includes(` ${words}`))
                  if (s) pick(s.key)
                  return !!s
                }}
                show={present}
                move={select}
              />
            )}
            <div className={`grid ${lines ? 'lines' : open?.kind === 'media' ? 'single' : ''}`} ref={grid}>
              {deck.slides.length === 0 && <Empty title={t('main.noTextHere')}><p>{open?.kind === 'bible' ? t('main.thisTranslationDoesNotHave2') : t('main.addSomeTextAndThe')}</p></Empty>}
              {deck.slides.map((s, i) => [
                s.group && <h2 key={`g${s.key}`} className="group">{s.group}</h2>,
                <button
                  key={s.key}
                  data-key={s.key}
                  className={`slide ${air.key === s.key ? 'live' : ''} ${inRange(s) ? 'in-range' : ''} ${pickedKey === s.key ? 'picked' : ''}`}
                  aria-label={t('main.show', { p0: s.label || deck.title })}
                  aria-current={air.key === s.key}
                  title={s.verses ? t('main.shiftClickToSelectSeveral') : undefined}
                  onClick={(e) => (e.shiftKey && s.verses ? extend(s) : lib.settings.safeMode ? setPicked(s.key) : show(i))}
                  onDoubleClick={() => lib.settings.safeMode && show(i)}
                >
                  {lines ? <span className="line-text">{slideWords(s.slide)}</span> : <span className="thumb"><Thumb slide={s.slide} /></span>}
                  <span className="slide-label">{s.label || (deck.slides.length > 1 ? i + 1 : '')}{air.key === s.key && <em>{t('main.live')}</em>}{elsewhere(s.key) && <em className="elsewhere">{elsewhere(s.key)}</em>}</span>
                </button>
              ])}
            </div>
          </>
        ) : (
          !loading && <Empty title={t('main.chooseASongVerseOr')}><p>{t('main.slidesAppearHereClickA')}</p></Empty>
        )}
      </main>

      <aside className="monitor">
        <div className="monitor-head">
          <h2>{t('main.onScreenNow')}</h2>
          <button className={`status ${isOut ? 'on' : ''}`} onClick={() => setDialog({ kind: 'outputs' })}>{isOut ? t('main.outputOn') : t('main.outputOff')}</button>
        </div>
        {own.length > 0 && (
          <div className="air-targets" role="radiogroup" aria-label={t('feeds.where')}>
            {targets.map(([id, name]) => (
              <button key={String(id)} role="radio" aria-checked={target === id} title={t('feeds.where')} onClick={() => { setChosen(id); setPicked(null) }}>
                {id === 'all' ? <span className="thumb every"><MonitorUp size={18} /></span> : <span className="thumb"><LiveView live={viewFor(live, id)} sound={false} /></span>}
                <small>{name}</small>
              </button>
            ))}
          </div>
        )}
        <div className={`thumb big ${air.slide && !air.black && !air.blackout ? 'live' : ''}`}><LiveView live={air} sound={false} /></div>
        <div className="under-live">
          <div className="next-box" title={t('main.selectedHint')}>
            <div className="thumb selected">{selected && <Thumb slide={selected.slide} />}</div>
            <small>{t('main.selected')}</small>
          </div>
          <div className="next-box">
            <div className="thumb next">{air.next && <Thumb slide={air.next} />}</div>
            <small>{t('main.next')}</small>
          </div>
          <div className="controls">
            <button className="primary" disabled={!deck?.slides.length && !cleared.current.has(target)} title={t('main.showHint')} onClick={present}>{t('main.showSelected')}{key('show')}</button>
            <button disabled={!air.key} title={t('main.removesTheTextTheBackground')} onClick={clear}>{t('main.clear')}<kbd>Esc</kbd></button>
            <button aria-pressed={air.black} className="black-btn" onClick={black}>{t('main.black')}{key('black')}</button>
            <button aria-pressed={live.blackout} className="blackout" aria-label={t('main.blackOutAllScreens')} title={`${t('main.turnsEveryScreenBlackIncluding')} ${shortcut(lib.settings, 'blackout')}`} onClick={blackout}>{t('main.blackoutShort')}</button>
          </div>
        </div>
        <div className="monitor-tools">
          <button title={t('idle.hint')} onClick={() => setDialog({ kind: 'idle' })}><Image size={14} />{t('idle.button')}</button>
          <button className={`record ${recording ? 'on' : ''}`} aria-pressed={!!recording} title={recording?.path ?? shortcut(lib.settings, 'record')} onClick={() => void toggleRecord()}>
            {recording ? <Square size={14} /> : <Circle size={14} />}{recording ? <RecordTime device={recording.device} /> : t('audio.record')}
          </button>
        </div>
        <div className="monitor-scroll">
        {live.alert && (
          <div className="active-alert">
            <span>{live.alert.text}</span>
            <button className="icon" aria-label={t('main.removeTheMessage')} onClick={() => update({ alert: null })}><X size={16} /></button>
          </div>
        )}
        <ListeningPanel songTitle={(id) => lib.songs.find((x) => x.id === id)?.title ?? ''} onSong={(m, onAir) => { setTab('songs'); if (onAir) goLive({ kind: 'song', songId: m.songId }, m.line); else setOpen({ kind: 'song', songId: m.songId }) }} state={listening} singing={singing} mainTranslation={translations.find((x) => x.id === lib.settings.translation)?.short ?? ''} settings={lib.settings} openSettings={() => setDialog({ kind: 'settings', section: 'speech' })} onShow={showDetection} onOpen={(d) => { setTab('bible'); setOpen(toOpen(d)) }} />
        </div>
      </aside>

      {dialog?.kind === 'song' && <SongDialog song={dialog.song} start={dialog.start} lib={lib} onSave={saveSong} onDelete={deleteSong} onClose={close} />}
      {dialog?.kind === 'text' && <TextDialog item={dialog.item} onSave={savePlanItem} onClose={close} />}
      {dialog?.kind === 'planTimer' && <PlanTimerDialog item={dialog.item} onSave={savePlanItem} onClose={close} />}
      {dialog?.kind === 'welcome' && <WelcomeDialog translations={translations} choose={() => void importFrom('folder', true)} onClose={() => { save({ settings: { ...lib.settings, welcomed: true, seenVersion: version } }); close() }} />}
      {dialog?.kind === 'news' && <WhatsNewDialog version={dialog.version} seen={dialog.seen} onClose={() => { save({ settings: { ...lib.settings, seenVersion: dialog.version } }); close() }} />}
      {dialog?.kind === 'themes' && <ThemesDialog lib={lib} save={save} addImages={importMedia} onClose={close} />}
      {dialog?.kind === 'idle' && <IdleDialog lib={lib} save={save} addImages={importMedia} onClose={close} />}
      {dialog?.kind === 'timer' && <TimerDialog timer={live.timer} updateLive={(p) => update(p, null)} onClose={close} />}
      {dialog?.kind === 'alert' && <AlertDialog live={live} updateLive={update} saved={lib.settings.savedAlerts} onSaved={(savedAlerts) => save({ settings: { ...lib.settings, savedAlerts } })} onClose={close} />}
      {dialog?.kind === 'outputs' && <OutputsDialog outputs={outputs} setup={(section) => setDialog({ kind: 'settings', section })} onClose={close} />}
      {dialog?.kind === 'settings' && (
        <SettingsDialog
          lib={lib} live={live} save={save} translations={translations} fail={fail} onClose={close}
          section={dialog.section} setSection={(section) => setDialog({ kind: 'settings', section })}
          importFolder={() => void importFrom('folder')} addImages={importMedia}
          openOutputs={() => setDialog({ kind: 'outputs' })}
          openNews={() => setDialog({ kind: 'news', version, seen: version })}
          openTranslations={() => setDialog({ kind: 'translations' })}
          onRestored={(l) => { setLib(l); setLang(l.settings.lang); setOpenState(null); void reload().catch(fail); close() }}
        />
      )}
      {dialog?.kind === 'search' && <QuickSearch songs={lib.songs} translation={lib.settings.translation} onClose={close} fail={fail} onPick={(o, live, line) => { setTab(o.kind === 'bible' ? 'bible' : 'songs'); if (live) goLive(o, line); else setOpen(o); close() }} />}
      {dialog?.kind === 'deck' && <SlideEditor deck={dialog.deck} media={lib.media} onSave={(d) => saveDeck(d, dialog.toPlan)} onDelete={lib.decks.some((d) => d.id === dialog.deck.id) ? deleteDeck : null} onImport={importMedia} onClose={close} />}
      {dialog?.kind === 'import' && <ImportDialog scan={dialog.scan} commit={commitImport} translations={translations} onClose={() => (dialog.welcome ? setDialog({ kind: 'welcome' }) : close())} />}
      {dialog?.kind === 'translations' && <TranslationsDialog translations={translations} add={() => void importFrom('bible')} remove={(t) => void removeTranslation(t)} onClose={close} />}
      {notice && !error && <div className="toast info" role="status"><span>{notice}</span><button className="icon" aria-label={t('main.close')} onClick={() => setNotice('')}><X size={16} /></button></div>}
      {error && <div className="toast" role="alert"><span>{error}</span><button className="icon" aria-label={t('main.close')} onClick={() => setError('')}><X size={16} /></button></div>}
    </div>
    </LayoutContext.Provider>
  )
}

void Promise.all([window.svitlo.loadLibrary(), window.svitlo.getLive(), window.svitlo.getOutputs()]).then(([lib, live, outputs]) => {
  setLang(lib.settings.lang)
  document.documentElement.lang = lib.settings.lang
  createRoot(document.getElementById('root')!).render(
    <CrashGuard><App initial={lib} initialLive={live} initialOutputs={outputs} /></CrashGuard>
  )
})
