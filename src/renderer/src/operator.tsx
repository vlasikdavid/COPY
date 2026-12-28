import { setLang, t } from '../../shared/i18n'
import { AlarmClock, ChevronDown, ChevronUp, BookOpen, Image, ListMusic, Megaphone, MonitorUp, Music, Palette, Pencil, Plus, Presentation, Search, Settings as Gear, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Alert, BibleOpen, CustomDeck, HistoryItem, Settings, ImportResult, ImportScan, Library, LiveState, MediaItem, OutputsState, PlanItem, Song, TranslationInfo } from '../../shared/types'
import { formatRef } from '../../shared/bible'
import { actionFor, comboOf, isTyping, type ActionId, type KeyTarget } from '../../shared/keys'
import { pauseTimer, resetTimer, startTimer } from '../../shared/timer'
import { indexSongs } from '../../shared/search'
import { normalize } from '../../shared/text'
import { buildDeck, idleBackdrop, type Chapter, type DeckSlide, type Open } from './deck'
import { newDeck, SlideEditor } from './editor'
import { KeyButton, SettingsContext } from './key-button'
import { useLang } from './lang'
import { pdfPages } from './presentation'
import { Rows } from './rows'
import { useAudioRecorder } from './recorder'
import { RecordTime, SettingsDialog, shortcut, type Section } from './settings'
import { QuickSearch } from './quick-search'
import type { Detection } from '../../shared/detections'
import { ListeningPanel, useListening } from './listening'
import { AlertDialog, ImportDialog, MinutesDialog, OutputsDialog, SongDialog, TextDialog, ThemesDialog, TimerDialog, TranslationsDialog, WizardDialog } from './dialogs'
import { BibleTab, DecksTab, MediaTab, PlanTab, SongsTab, type Tab } from './library'
import { backgroundOf, LayoutContext, LiveView, Thumb, TimerText } from './slides'
import { CrashGuard, Empty, Segmented } from './ui'
import './slide.css'
import './operator.css'

type DialogState =
  | { kind: 'themes' | 'timer' | 'alert' | 'outputs' | 'search' }
  | { kind: 'settings'; section: Section }
  | { kind: 'deck'; deck: CustomDeck; plan?: boolean }
  | { kind: 'minutes' }
  | { kind: 'import'; scan: ImportScan }
  | { kind: 'translations' }
  | { kind: 'wizard' }
  | { kind: 'song'; song: Song | null }
  | { kind: 'text'; item: Extract<PlanItem, { kind: 'text' }> | null }

const tabs = (): [Tab, string, typeof Music][] => [
  ['plan', t('main.plan'), ListMusic],
  ['songs', t('main.songs'), Music],
  ['bible', t('main.bible'), BookOpen],
  ['decks', t('main.slides'), Presentation],
  ['media', t('main.media'), Image]
]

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
  const [cursor, setCursor] = useState<string | null>(null)
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const grid = useRef<HTMLDivElement>(null)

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
  const update = useCallback((patch: Partial<LiveState>) => {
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
    reload().then((list) => {
      if (initial.settings.wizardDone) return
      // Майстер з'являється один раз, якщо власних перекладів ще немає.
      save({ settings: { ...initial.settings, wizardDone: true } })
      if (!list.some((x) => x.custom)) setDialog((d) => d ?? { kind: 'wizard' })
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

  const importFrom = async (source: 'songs' | 'bible' | 'folder'): Promise<void> => {
    try {
      const scan = await window.svitlo.scanModules(source)
      if (scan) setDialog({ kind: 'import', scan })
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
    setCursor(null)
    setOpenState(o)
    setPlanId(plan ?? null)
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

  const loading = open?.kind === 'bible' && chapter.id !== chapterId
  const deck = useMemo(() => {
    if (!open || loading) return null
    const info = (id: string | null): TranslationInfo | undefined => translations.find((x) => x.id === id)
    return buildDeck(lib, open, chapter, open.kind === 'bible' ? info(open.translation) : undefined, info(secondId))
  }, [lib.songs, lib.themes, lib.media, lib.decks, lib.settings, open, chapter, loading, translations, secondId, lang])

  const from = open?.kind === 'bible' ? open.from : null
  const to = open?.kind === 'bible' ? open.to : null
  const inRange = (s: DeckSlide): boolean => from !== null && !!s.verses && s.verses[1] >= from && s.verses[0] <= (to ?? from)

  useEffect(() => {
    if (from !== null) grid.current?.querySelector('.in-range')?.scrollIntoView({ block: 'center' })
    else grid.current?.scrollTo(0, 0)
  }, [chapterId, from, loading])

  const remember = (title: string, s: DeckSlide): void => {
    if (!open || open.kind === 'media' || open.kind === 'text' || open.kind === 'timer') return
    const at: HistoryItem['open'] = open.kind === 'bible' && s.verses ? { ...open, from: s.verses[0], to: s.verses[1] } : open
    const name = open.kind === 'bible' && s.verses ? formatRef(open.book, open.chapter, ...s.verses) : title
    if (lib.history[0]?.title === name) return
    save({ history: [{ id: crypto.randomUUID(), title: name, at: Date.now(), open: at }, ...lib.history].slice(0, 200) })
  }
  const show = (i: number): void => {
    const s = deck?.slides[i]
    if (!s) return
    const wasTimer = liveRef.current.key?.startsWith('timer:')
    update({
      key: s.key,
      slide: s.slide,
      backdrop: backgroundOf(s.slide) ?? liveRef.current.backdrop,
      next: deck.slides[i + 1]?.slide ?? null,
      black: false,
      blackout: false
    })
    setCursor(s.key)
    if (open?.kind === 'timer') {
      update({ timer: startTimer({ ...resetTimer(liveRef.current.timer), kind: 'countdown', durationMs: open.minutes * 60_000, onScreen: true }, Date.now()) })
    } else if (wasTimer) update({ timer: { ...liveRef.current.timer, onScreen: false } })
    remember(deck.title, s)
    grid.current?.querySelector(`[data-key="${CSS.escape(s.key)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  /** Перший і останній слайд, які належать елементу плану: для вибраних віршів це лише вони. */
  const bounds = (): [number, number] => {
    const all = deck?.slides ?? []
    const first = all.findIndex(inRange)
    if (!planId || first < 0) return [0, all.length - 1]
    return [first, all.findLastIndex(inRange)]
  }
  const step = (dir: 1 | -1): void => {
    if (!deck) return
    const at = deck.slides.findIndex((s) => s.key === liveRef.current.key)
    if (at < 0) {
      if (dir === 1) show(Math.max(0, cursorIndex()))
      return
    }
    const [first, last] = bounds()
    if (at + dir >= first && at + dir <= last) return show(at + dir)
    // Кінець пісні чи уривка: переходимо до сусіднього елемента плану.
    const i = lib.plan.findIndex((x) => x.id === planId)
    const next = i < 0 ? undefined : lib.plan[i + dir]
    if (next) goLive(next, undefined, next.id, dir === 1 ? 'first' : 'last')
    else if (i < 0) show(at + dir)
  }
  /** Вибраний для перегляду слайд. Якщо нічого не вибрано: названий вірш, показаний слайд або перший. */
  const cursorIndex = (): number => {
    const all = deck?.slides ?? []
    const i = all.findIndex((s) => s.key === cursor)
    if (i >= 0) return i
    const named = all.findIndex(inRange)
    if (named >= 0) return named
    return Math.max(0, all.findIndex((s) => s.key === live.key))
  }
  const pick = (i: number): void => {
    const s = deck?.slides[i]
    if (!s) return
    setCursor(s.key)
    grid.current?.querySelector(`[data-key="${CSS.escape(s.key)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  // Показ місця, розділ якого ще завантажується: виконується, щойно слайди готові.
  const [queued, setQueued] = useState<{ open: Open; line?: string; at?: 'first' | 'last' } | null>(null)
  useEffect(() => {
    if (!queued || !deck || open !== queued.open) return
    setQueued(null)
    if (queued.at) {
      const [first, last] = bounds()
      return show(queued.at === 'first' ? first : last)
    }
    const line = normalize(queued.line ?? '')
    const i = open.kind !== 'bible' ? Math.max(0, line ? deck.slides.findIndex((s) => s.slide.type === 'text' && normalize(s.slide.text).includes(line)) : 0) : deck.slides.findIndex(inRange)
    if (deck.slides[i]) show(i)
    else fail(t('main.thisTranslationDoesNotHave'))
  }, [queued, deck, open])
  /** Відкриває і одразу показує залі. line: який рядок пісні шукали. */
  const goLive = (o: Open, line?: string, plan?: string, at?: 'first' | 'last'): void => {
    setOpen(o, plan)
    setQueued({ open: o, line, at })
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

  const black = (): void => update({ black: !liveRef.current.black })
  const blackout = (): void => update({ blackout: !liveRef.current.blackout })
  const idle = useMemo(() => idleBackdrop(lib), [lib.themes, lib.media, lib.settings.idleThemeId])
  /** Прибирає лише текст: на екрані лишається фон очікування або фон останнього слайда. */
  const clear = (): void => update({ key: null, slide: null, next: null, backdrop: idle ?? liveRef.current.backdrop })
  const clearAll = (): void => {
    clear()
    update({ alert: null, timer: { ...liveRef.current.timer, onScreen: false } })
  }
  // Фон очікування видно одразу після запуску і після зміни теми, якщо тексту на екрані немає.
  const idleKey = JSON.stringify(idle)
  useEffect(() => {
    if (idle && !liveRef.current.slide) update({ backdrop: idle })
  }, [idleKey])

  const viewKey = open?.kind === 'bible' ? 'viewBible' : 'viewSongs'
  const rows = open?.kind !== 'media' && open?.kind !== 'timer' && lib.settings[viewKey] === 'rows'
  const setSettings = (p: Partial<Settings>): void => save({ settings: { ...lib.settings, ...p } })
  const toggleView = (): void => setSettings({ [viewKey]: rows ? 'slides' : 'rows' })
  /** Клік лише вибирає, якщо ввімкнено перегляд або показ подвійним натисканням. */
  const clickSelects = lib.settings.previewFirst || lib.settings.safeMode

  const runTarget = (x: KeyTarget): void => {
    if (x.type === 'theme') setSettings({ songThemeId: x.themeId, bibleThemeId: x.themeId })
    else if (x.type === 'alert') update({ alert: x.alert as Alert })
    else if (x.type === 'timer') update({ timer: startTimer({ ...resetTimer(liveRef.current.timer), kind: 'countdown', durationMs: x.minutes * 60_000, onScreen: true }, Date.now()) })
    else {
      const o = { ...(x.open as Open) }
      setOpen(o)
      if (x.slide) setQueuedKey({ open: o, key: x.slide })
    }
  }
  const [queuedKey, setQueuedKey] = useState<{ open: Open; key: string } | null>(null)
  useEffect(() => {
    if (!queuedKey || !deck || open !== queuedKey.open) return
    setQueuedKey(null)
    const i = deck.slides.findIndex((x) => x.key === queuedKey.key)
    if (i >= 0) show(i)
  }, [queuedKey, deck, open])

  const actions: Record<ActionId, () => void> = {
    next: () => step(1),
    prev: () => step(-1),
    showCursor: () => show(cursorIndex()),
    up: () => pick(cursorIndex() - 1),
    down: () => pick(cursorIndex() + (cursor || live.key ? 1 : 0)),
    rows: () => toggleView(),
    themes: () => setDialog({ kind: 'themes' }),
    timer: () => setDialog({ kind: 'timer' }),
    outputs: () => setDialog({ kind: 'outputs' }),
    record: () => recorder.toggle(),
    first: () => show(0),
    last: () => deck && show(deck.slides.length - 1),
    clear,
    black,
    clearAll,
    blackout,
    search: () => setDialog({ kind: 'search' }),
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
    timerShow: () => update({ timer: { ...liveRef.current.timer, onScreen: !liveRef.current.timer.onScreen } }),
    alert: () => setDialog({ kind: 'alert' }),
    alertClear: () => update({ alert: null })
  }
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const combo = comboOf(e)
    if (!combo || e.defaultPrevented) return
    const field = !!(e.target as HTMLElement).closest('input, textarea, select')
    const digit = /^Digit([1-9])$/.exec(combo)
    const action = actionFor(lib.settings.keys, combo)
    // Погасити екрани можна навіть тоді, коли відкрито діалог.
    if (dialog && action !== 'blackout') return
    if (field && isTyping(combo)) return
    const target = action ? undefined : lib.settings.targets.find((x) => x.combo === combo)
    if (!action && !target && !(digit && lib.settings.digits)) return
    e.preventDefault()
    if (e.repeat) return
    if (action) actions[action]()
    else if (target) runTarget(target)
    else show(Number(digit![1]) - 1)
  }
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
    if (!open || open.kind === 'text' || open.kind === 'timer') return
    const id = crypto.randomUUID()
    const item: PlanItem =
      open.kind === 'bible' ? { ...open, id, from: open.from ?? 1, to: open.to ?? open.from ?? chapter.verses.length } : { ...open, id }
    save({ plan: [...lib.plan, item] })
  }

  const recorder = useAudioRecorder(lib.settings, fail)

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
  const saveText = (item: Extract<PlanItem, { kind: 'text' }>): void => {
    const exists = lib.plan.some((p) => p.id === item.id)
    save({ plan: exists ? lib.plan.map((p) => (p.id === item.id ? item : p)) : [...lib.plan, item] })
    setOpen(item, item.id)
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
  /** Нові слайди з панелі плану стають після вибраного елемента. */
  const intoPlan = (item: PlanItem): PlanItem[] => {
    const at = lib.plan.findIndex((x) => x.id === planId)
    return at < 0 ? [...lib.plan, item] : [...lib.plan.slice(0, at + 1), item, ...lib.plan.slice(at + 1)]
  }
  const addTimer = (minutes: number): void => {
    const item: PlanItem = { id: crypto.randomUUID(), kind: 'timer', minutes }
    save({ plan: intoPlan(item) })
    setOpen(item, item.id)
    setDialog(null)
  }
  const fromPictures = async (media?: MediaItem[]): Promise<void> => {
    const items = media ?? (await importMedia()).filter((m) => m.kind === 'image')
    if (!items.length) return
    if (media) save({ media: [...lib.media, ...items] })
    const d: CustomDeck = {
      id: crypto.randomUUID(), title: items[0].name,
      slides: items.map((m) => ({ id: crypto.randomUUID(), background: { kind: 'color', color: '#000000' }, elements: [{ id: crypto.randomUUID(), type: 'image', x: 0, y: 0, w: 100, h: 100, opacity: 1, mediaId: m.id, fit: 'contain' }] }))
    }
    save({ decks: [...lib.decks, d], ...(media ? { media: [...lib.media, ...items] } : {}) })
    setTab('decks')
    setOpen({ kind: 'deck', deckId: d.id })
  }
  const fromPresentation = async (): Promise<void> => {
    try {
      const p = await window.svitlo.pickPresentation()
      if (!p) return
      if (p.kind === 'images') return await fromPictures(p.media)
      const slides = p.kind === 'text' ? p.slides : await pdfPages(p.data, p.name)
      if (!slides.length) return fail(t('song.noText', { p0: p.name }))
      setDialog({ kind: 'song', song: { id: crypto.randomUUID(), title: p.name, author: '', themeId: null, text: slides.join('\n\n') } })
    } catch (e) {
      fail(e)
    }
  }
  const saveDeck = (d: CustomDeck): void => {
    const inPlan = dialog?.kind === 'deck' && dialog.plan
    const item: PlanItem = { id: crypto.randomUUID(), kind: 'deck', deckId: d.id }
    save({
      decks: lib.decks.some((x) => x.id === d.id) ? lib.decks.map((x) => (x.id === d.id ? d : x)) : [...lib.decks, d],
      ...(inPlan ? { plan: intoPlan(item) } : {})
    })
    setOpen({ kind: 'deck', deckId: d.id }, inPlan ? item.id : (planId ?? undefined))
    setDialog(null)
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

  const cursorSlide = deck?.slides[cursorIndex()]
  const isOut = outputs.windowOpen || outputs.displays.some((d) => d.role === 'main')
  const song = open?.kind === 'song' ? lib.songs.find((s) => s.id === open.songId) : undefined
  const props = { lib, save, open, setOpen, fail }
  const close = (): void => setDialog(null)
  const key = (id: ActionId) => { const k = shortcut(lib.settings, id); return k && <kbd>{k}</kbd> }
  const visible = translations.filter((x) => !lib.settings.hiddenTranslations.includes(x.id) || x.id === lib.settings.translation || x.id === lib.settings.secondTranslation)

  return (
    <SettingsContext.Provider value={{ settings: lib.settings, set: setSettings }}>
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
          {tab === 'plan' && <PlanTab {...props} addSlides={() => setDialog({ kind: 'deck', deck: newDeck(), plan: true })} addTimer={() => setDialog({ kind: 'minutes' })} planId={planId} editText={(item) => setDialog({ kind: 'text', item })} />}
          {tab === 'songs' && <SongsTab {...props} fromPresentation={() => void fromPresentation()} importFrom={(f) => void importFrom(f)} editSong={(s) => setDialog({ kind: 'song', song: s })} />}
          {tab === 'bible' && <BibleTab {...props} goLive={goLive} translations={visible} manage={() => setDialog({ kind: 'translations' })} />}
          {tab === 'decks' && <DecksTab {...props} fromPictures={() => void fromPictures()} edit={(deck) => setDialog({ kind: 'deck', deck: deck ?? newDeck() })} />}
          {tab === 'media' && <MediaTab {...props} />}
        </div>
      </aside>

      <main>
        {deck ? (
          <>
            <header className="deck-head">
              <div><h1>{deck.title}</h1><p>{deck.subtitle}</p></div>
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
              {open?.kind !== 'media' && open?.kind !== 'timer' && (
                <Segmented label={t('main.view')} value={rows ? 'rows' : 'slides'} onChange={(v) => setSettings({ [viewKey]: v })} options={[['slides', t('main.viewSlides')], ['rows', t('main.viewRows')]]} />
              )}
              {open && <KeyButton target={cursorSlide && cursor ? { type: 'open', open, slide: cursorSlide.key, label: t('keys.targetLive', { p0: [deck.title, cursorSlide.label].filter(Boolean).join(', ') }) } : { type: 'open', open, label: t('keys.targetOpen', { p0: deck.title }) }} />}
              {open?.kind !== 'text' && open?.kind !== 'timer' && <button onClick={addToPlan}><Plus size={16} />{t('main.addToPlan')}</button>}
            </header>
            {open?.kind === 'bible' && visible.length > 1 && (
              <div className="translation-tabs" role="tablist" aria-label={t('dialogs.bibleTranslations')}>
                {visible.map((x) => (
                  <button key={x.id} role="tab" aria-selected={x.id === open.translation} onClick={() => { setSettings({ translation: x.id, ...(lib.settings.secondTranslation === x.id ? { secondTranslation: null } : {}) }); setOpen({ ...open, translation: x.id }, planId ?? undefined) }}>{x.short}</button>
                ))}
              </div>
            )}
            {rows && deck.slides.length > 0 ? (
              <Rows key={deck.title} slides={deck.slides} live={live.key} cursor={cursorSlide?.key ?? null} inRange={inRange} onPick={(i) => (clickSelects ? pick(i) : show(i))} onShow={show} onExtend={extend} />
            ) : (
            <div className={`grid ${open?.kind === 'media' || open?.kind === 'timer' ? 'single' : ''}`} ref={grid}>
              {deck.slides.length === 0 && <Empty title={t('main.noTextHere')}><p>{open?.kind === 'bible' ? t('main.thisTranslationDoesNotHave2') : t('main.addSomeTextAndThe')}</p></Empty>}
              {deck.slides.map((s, i) => (
                <button
                  key={s.key}
                  data-key={s.key}
                  className={`slide ${live.key === s.key ? 'live' : ''} ${clickSelects && cursorSlide?.key === s.key ? 'cursor' : ''} ${inRange(s) ? 'in-range' : ''}`}
                  aria-label={t('main.show', { p0: s.label || deck.title })}
                  aria-current={live.key === s.key}
                  title={s.verses ? t('main.shiftClickToSelectSeveral') : undefined}
                  onClick={(e) => (e.shiftKey && s.verses ? extend(s) : clickSelects ? pick(i) : show(i))}
                  onDoubleClick={() => clickSelects && show(i)}
                >
                  <span className="thumb"><Thumb slide={s.slide} /></span>
                  <span className="slide-label">{s.label || (deck.slides.length > 1 ? i + 1 : '')}{live.key === s.key && <em>{t('main.live')}</em>}</span>
                </button>
              ))}
            </div>
            )}
          </>
        ) : (
          !loading && <Empty title={t('main.chooseASongVerseOr')}><p>{t('main.slidesAppearHereClickA')}</p></Empty>
        )}
      </main>

      <aside className="monitor">
        {recorder.since && <button className="rec-on" onClick={recorder.toggle}><RecordTime since={recorder.since} /></button>}
        {clickSelects && (
          <>
            <h2>{t('main.preview')}</h2>
            <div className="thumb big preview" data-preview>{cursorSlide && <Thumb slide={cursorSlide.slide} />}</div>
          </>
        )}
        <div className="controls">
          <button className="primary" disabled={!cursorSlide} title={t('main.previewHint')} onClick={() => show(cursorIndex())}>{t('main.showLive')}{key('showCursor')}</button>
          <button disabled={!live.slide} title={t('main.removesTheTextTheBackground')} onClick={clear}>{t('main.hide')}{key('clear')}</button>
          <button className="small" aria-label={t('main.up')} title={t('main.up')} disabled={!deck} onClick={() => pick(cursorIndex() - 1)}><ChevronUp size={18} /></button>
          <button className="small" aria-label={t('main.down')} title={t('main.down')} disabled={!deck} onClick={() => pick(cursorIndex() + 1)}><ChevronDown size={18} /></button>
        </div>
        <div className="monitor-head">
          <h2>{t('main.onScreenNow')}</h2>
          <button className={`status ${isOut ? 'on' : ''}`} onClick={() => setDialog({ kind: 'outputs' })}>{isOut ? t('main.outputOn') : t('main.outputOff')}</button>
        </div>
        <div className={`thumb big on-air ${live.slide && !live.black && !live.blackout ? 'live' : ''}`}><LiveView live={live} sound={false} /></div>
        <div className="controls">
          <button aria-pressed={live.black} className="small" onClick={black}>{t('main.black')}{key('black')}</button>
          <button aria-pressed={live.blackout} className="small" title={t('main.turnsEveryScreenBlackIncluding')} onClick={blackout}>{t('main.blackOutAllScreens')}</button>
        </div>
        {live.alert && (
          <div className="active-alert">
            <span>{live.alert.text}</span>
            <button className="icon" aria-label={t('main.removeTheMessage')} onClick={() => update({ alert: null })}><X size={16} /></button>
          </div>
        )}
        <ListeningPanel library={lib.songs} onShowSong={(id, line) => { setTab('songs'); goLive({ kind: 'song', songId: id }, line.split('\n')[0]) }} state={listening} singing={singing} mainTranslation={translations.find((x) => x.id === lib.settings.translation)?.short ?? ''} settings={lib.settings} openSettings={() => setDialog({ kind: 'settings', section: 'speech' })} onShow={showDetection} onOpen={(d) => { setTab('bible'); setOpen(toOpen(d)) }} />
        {!clickSelects && <><h2>{t('main.next')}</h2><div className="thumb big next">{live.next && <Thumb slide={live.next} />}</div></>}
      </aside>

      {dialog?.kind === 'song' && <SongDialog song={dialog.song} lib={lib} onSave={saveSong} onDelete={deleteSong} onClose={close} />}
      {dialog?.kind === 'minutes' && <MinutesDialog onSave={addTimer} onClose={close} />}
      {dialog?.kind === 'text' && <TextDialog item={dialog.item} onSave={saveText} onClose={close} />}
      {dialog?.kind === 'themes' && <ThemesDialog lib={lib} save={save} importMedia={importMedia} onClose={close} />}
      {dialog?.kind === 'timer' && <TimerDialog timer={live.timer} updateLive={update} onClose={close} />}
      {dialog?.kind === 'alert' && <AlertDialog live={live} updateLive={update} saved={lib.settings.savedAlerts} onSaved={(savedAlerts) => save({ settings: { ...lib.settings, savedAlerts } })} onClose={close} />}
      {dialog?.kind === 'outputs' && <OutputsDialog outputs={outputs} onClose={close} />}
      {dialog?.kind === 'settings' && (
        <SettingsDialog
          lib={lib} save={save} translations={translations} fail={fail} onClose={close}
          section={dialog.section} setSection={(section) => setDialog({ kind: 'settings', section })}
          importFolder={() => void importFrom('folder')}
          openOutputs={() => setDialog({ kind: 'outputs' })}
          recorder={recorder}
          openWizard={() => setDialog({ kind: 'wizard' })}
          openTranslations={() => setDialog({ kind: 'translations' })}
          onRestored={(l) => { setLib(l); setLang(l.settings.lang); setOpenState(null); void reload().catch(fail); close() }}
        />
      )}
      {dialog?.kind === 'search' && <QuickSearch songs={lib.songs} translation={lib.settings.translation} onClose={close} fail={fail} onPick={(o, live, line) => { setTab(o.kind === 'bible' ? 'bible' : 'songs'); if (live) goLive(o, line); else setOpen(o); close() }} />}
      {dialog?.kind === 'deck' && <SlideEditor deck={dialog.deck} media={lib.media} onSave={saveDeck} onDelete={lib.decks.some((d) => d.id === dialog.deck.id) ? deleteDeck : null} onImport={importMedia} onClose={close} />}
      {dialog?.kind === 'import' && <ImportDialog scan={dialog.scan} commit={commitImport} onClose={close} />}
      {dialog?.kind === 'wizard' && <WizardDialog translations={translations} pick={(source) => void importFrom(source)} onClose={close} />}
      {dialog?.kind === 'translations' && <TranslationsDialog translations={translations} add={() => void importFrom('bible')} remove={(t) => void removeTranslation(t)} onClose={close} />}
      {notice && !error && <div className="toast info" role="status"><span>{notice}</span><button className="icon" aria-label={t('main.close')} onClick={() => setNotice('')}><X size={16} /></button></div>}
      {error && <div className="toast" role="alert"><span>{error}</span><button className="icon" aria-label={t('main.close')} onClick={() => setError('')}><X size={16} /></button></div>}
    </div>
    </LayoutContext.Provider>
    </SettingsContext.Provider>
  )
}

void Promise.all([window.svitlo.loadLibrary(), window.svitlo.getLive(), window.svitlo.getOutputs()]).then(([lib, live, outputs]) => {
  setLang(lib.settings.lang)
  document.documentElement.lang = lib.settings.lang
  createRoot(document.getElementById('root')!).render(
    <CrashGuard><App initial={lib} initialLive={live} initialOutputs={outputs} /></CrashGuard>
  )
})
