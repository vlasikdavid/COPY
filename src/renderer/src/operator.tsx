import { AlarmClock, BookOpen, Image, ListMusic, Megaphone, MonitorUp, Music, Palette, Pencil, Plus, Settings as Gear, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { ImportedSong, ImportResult, Library, LiveState, OutputsState, PlanItem, Song, TranslationInfo } from '../../shared/types'
import { buildDeck, type DeckSlide, type Open } from './deck'
import { AlertDialog, ImportedDialog, OutputsDialog, SettingsDialog, SongDialog, TextDialog, ThemesDialog, TimerDialog } from './dialogs'
import { BibleTab, MediaTab, PlanTab, SongsTab, type Tab } from './library'
import { LiveView, Thumb, TimerText } from './slides'
import { Empty } from './ui'
import './slide.css'
import './operator.css'

type DialogState =
  | { kind: 'themes' | 'timer' | 'alert' | 'outputs' | 'settings' }
  | { kind: 'imported'; result: ImportResult; added: number }
  | { kind: 'song'; song: Song | null }
  | { kind: 'text'; item: Extract<PlanItem, { kind: 'text' }> | null }

const TABS: [Tab, string, typeof Music][] = [
  ['plan', 'План', ListMusic],
  ['songs', 'Пісні', Music],
  ['bible', 'Біблія', BookOpen],
  ['media', 'Медіа', Image]
]

function App({ initial, initialLive, initialOutputs }: { initial: Library; initialLive: LiveState; initialOutputs: OutputsState }) {
  const [lib, setLib] = useState(initial)
  const [live, setLive] = useState(initialLive)
  const [outputs, setOutputs] = useState(initialOutputs)
  const [translations, setTranslations] = useState<TranslationInfo[]>([])
  const [tab, setTab] = useState<Tab>(initial.plan.length ? 'plan' : 'songs')
  const [open, setOpenState] = useState<Open | null>(null)
  const [planId, setPlanId] = useState<string | null>(null)
  const [chapter, setChapter] = useState<{ id: string; verses: string[] }>({ id: '', verses: [] })
  const [dialog, setDialog] = useState<DialogState | null>(null)
  const [error, setError] = useState('')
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
    window.svitlo.saveLibrary(patch).catch((e) => fail(`Не вдалося зберегти зміни. ${e instanceof Error ? e.message : e}`))
    if (patch.settings) {
      const { transition, transitionMs } = patch.settings
      update({ transition, transitionMs })
    }
  }, [fail, update])

  const reload = useCallback(async () => setTranslations(await window.svitlo.translations()), [])

  useEffect(() => {
    const offLive = window.svitlo.onLive(accept)
    const offOutputs = window.svitlo.onOutputs(setOutputs)
    reload().catch(fail)
    return () => {
      offLive()
      offOutputs()
    }
  }, [])

  const importFrom = async (source: 'songs' | 'bible' | 'folder'): Promise<void> => {
    try {
      const r = await window.svitlo.importModules(source)
      if (!r) return
      // Повторний імпорт того самого пісенника не створює копій.
      const id = (s: ImportedSong): string => JSON.stringify([s.book ?? '', s.number ?? '', s.title, s.text])
      const known = new Set(lib.songs.map(id))
      const songs: Song[] = []
      for (const s of r.songs) {
        if (known.has(id(s))) continue
        known.add(id(s))
        songs.push({ ...s, id: crypto.randomUUID(), themeId: null })
      }
      if (songs.length) save({ songs: [...lib.songs, ...songs] })
      if (r.translations.length) await reload()
      if (songs.length === 1) setOpen({ kind: 'song', songId: songs[0].id })
      setDialog({ kind: 'imported', result: r, added: songs.length })
    } catch (e) {
      fail(e)
    }
  }

  const setOpen = useCallback((o: Open, plan?: string) => {
    setOpenState(o)
    setPlanId(plan ?? null)
  }, [])

  const chapterId = open?.kind === 'bible' ? `${open.translation}:${open.book}:${open.chapter}` : ''
  useEffect(() => {
    if (open?.kind !== 'bible') return
    let alive = true
    window.svitlo
      .chapter(open.translation, open.book, open.chapter)
      .then((verses) => alive && setChapter({ id: chapterId, verses }), fail)
    return () => {
      alive = false
    }
  }, [chapterId])

  const loading = open?.kind === 'bible' && chapter.id !== chapterId
  const deck = useMemo(() => {
    if (!open || loading) return null
    const short = open.kind === 'bible' ? (translations.find((t) => t.id === open.translation)?.short ?? '') : ''
    return buildDeck(lib, open, chapter.verses, short)
  }, [lib, open, chapter, loading, translations])

  const from = open?.kind === 'bible' ? open.from : null
  const to = open?.kind === 'bible' ? open.to : null
  const inRange = (s: DeckSlide): boolean => from !== null && Number(s.label) >= from && Number(s.label) <= (to ?? from)

  useEffect(() => {
    if (from !== null) grid.current?.querySelector('.in-range')?.scrollIntoView({ block: 'center' })
    else grid.current?.scrollTo(0, 0)
  }, [chapterId, from, loading])

  const show = (i: number): void => {
    const s = deck?.slides[i]
    if (!s) return
    update({ key: s.key, slide: s.slide, next: deck.slides[i + 1]?.slide ?? null, black: false })
    grid.current?.querySelector(`[data-key="${CSS.escape(s.key)}"]`)?.scrollIntoView({ block: 'nearest' })
  }
  const step = (dir: 1 | -1): void => {
    if (!deck) return
    const at = deck.slides.findIndex((s) => s.key === liveRef.current.key)
    if (at >= 0) show(at + dir)
    else if (dir === 1) show(Math.max(0, deck.slides.findIndex(inRange)))
  }
  const black = (): void => update({ black: !liveRef.current.black })
  const clear = (): void => update({ key: null, slide: null, next: null })

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const t = e.target as HTMLElement
    if (dialog || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select')) return
    const action: Record<string, () => void> = {
      ArrowRight: () => step(1),
      PageDown: () => step(1),
      Space: () => step(1),
      ArrowLeft: () => step(-1),
      PageUp: () => step(-1),
      KeyB: black,
      KeyC: clear
    }
    if (!action[e.code]) return
    e.preventDefault()
    if (!e.repeat) action[e.code]()
  }
  useEffect(() => {
    const down = (e: KeyboardEvent): void => keys.current(e)
    // Пробіл перемикає слайд, тож не має ще й натискати кнопку у фокусі.
    const up = (e: KeyboardEvent): void => {
      const el = e.target as HTMLElement
      if (e.code === 'Space' && !el.closest('dialog, input, textarea, select')) e.preventDefault()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  const addToPlan = (): void => {
    if (!open || open.kind === 'text') return
    const id = crypto.randomUUID()
    const item: PlanItem =
      open.kind === 'bible' ? { ...open, id, from: open.from ?? 1, to: open.to ?? open.from ?? chapter.verses.length } : { ...open, id }
    save({ plan: [...lib.plan, item] })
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
  const saveText = (item: Extract<PlanItem, { kind: 'text' }>): void => {
    const exists = lib.plan.some((p) => p.id === item.id)
    save({ plan: exists ? lib.plan.map((p) => (p.id === item.id ? item : p)) : [...lib.plan, item] })
    setOpen(item, item.id)
    setDialog(null)
  }
  const deleteMedia = async (id: string): Promise<void> => {
    const m = lib.media.find((x) => x.id === id)
    if (!m || !(await window.svitlo.confirm(`Видалити «${m.name}» з програми? Оригінал на диску залишиться.`, 'Видалити'))) return
    save({ media: lib.media.filter((x) => x.id !== id), plan: lib.plan.filter((p) => p.kind !== 'media' || p.mediaId !== id) })
    setOpenState(null)
    window.svitlo.deleteMedia(m.file).catch(fail)
  }

  const isOut = outputs.windowOpen || outputs.displays.some((d) => d.role === 'main')
  const song = open?.kind === 'song' ? lib.songs.find((s) => s.id === open.songId) : undefined
  const props = { lib, save, open, setOpen, fail }
  const close = (): void => setDialog(null)

  return (
    <div className="app">
      <nav className="topbar">
        <span className="brand">Світло</span>
        <button onClick={() => setDialog({ kind: 'themes' })}><Palette size={17} />Теми</button>
        <button onClick={() => setDialog({ kind: 'timer' })}>
          <AlarmClock size={17} />Таймер
          {(live.timer.running || live.timer.accumulatedMs > 0) && <span className="mini-timer"><TimerText timer={live.timer} /></span>}
        </button>
        <button onClick={() => setDialog({ kind: 'alert' })}><Megaphone size={17} />Повідомлення</button>
        <button className="end" onClick={() => setDialog({ kind: 'outputs' })}><MonitorUp size={17} />Екрани</button>
        <button onClick={() => setDialog({ kind: 'settings' })}><Gear size={17} />Налаштування</button>
      </nav>

      <aside className="library">
        <div className="tabs" role="tablist">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}><Icon size={18} />{label}</button>
          ))}
        </div>
        <div className="tab-body" role="tabpanel">
          {tab === 'plan' && <PlanTab {...props} planId={planId} editText={(item) => setDialog({ kind: 'text', item })} />}
          {tab === 'songs' && <SongsTab {...props} importFrom={(f) => void importFrom(f)} editSong={(s) => setDialog({ kind: 'song', song: s })} />}
          {tab === 'bible' && <BibleTab {...props} importFrom={(f) => void importFrom(f)} translations={translations} reload={reload} />}
          {tab === 'media' && <MediaTab {...props} />}
        </div>
      </aside>

      <main>
        {deck ? (
          <>
            <header className="deck-head">
              <div><h1>{deck.title}</h1><p>{deck.subtitle}</p></div>
              {song && <button onClick={() => setDialog({ kind: 'song', song })}><Pencil size={16} />Редагувати</button>}
              {open?.kind === 'media' && <button onClick={() => void deleteMedia(open.mediaId)}><Trash2 size={16} />Видалити</button>}
              {open?.kind !== 'text' && <button onClick={addToPlan}><Plus size={16} />До плану</button>}
            </header>
            <div className={`grid ${open?.kind === 'media' ? 'single' : ''}`} ref={grid}>
              {deck.slides.length === 0 && <Empty title="Тут немає тексту"><p>{open?.kind === 'bible' ? 'Такого розділу немає в цьому перекладі.' : 'Додайте текст, щоб з’явилися слайди.'}</p></Empty>}
              {deck.slides.map((s, i) => (
                <button
                  key={s.key}
                  data-key={s.key}
                  className={`slide ${live.key === s.key ? 'live' : ''} ${inRange(s) ? 'in-range' : ''}`}
                  aria-label={`${s.label || deck.title}: показати`}
                  aria-current={live.key === s.key}
                  onClick={() => !lib.settings.safeMode && show(i)}
                  onDoubleClick={() => lib.settings.safeMode && show(i)}
                >
                  <span className="thumb"><Thumb slide={s.slide} /></span>
                  <span className="slide-label">{s.label || (deck.slides.length > 1 ? i + 1 : '')}{live.key === s.key && <em>На екрані</em>}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          !loading && <Empty title="Виберіть пісню, вірш або файл"><p>Слайди з’являться тут. Натисніть слайд, щоб показати його залі.</p></Empty>
        )}
      </main>

      <aside className="monitor">
        <div className="monitor-head">
          <h2>Зараз на екрані</h2>
          <button className={`status ${isOut ? 'on' : ''}`} onClick={() => setDialog({ kind: 'outputs' })}>{isOut ? 'Вивід увімкнено' : 'Вивід вимкнено'}</button>
        </div>
        <div className={`thumb big ${live.slide && !live.black ? 'live' : ''}`}><LiveView live={live} sound={false} /></div>
        <div className="controls">
          <button aria-pressed={live.black} className="black-btn" onClick={black}>Чорний<kbd>B</kbd></button>
          <button disabled={!live.slide} onClick={clear}>Прибрати<kbd>C</kbd></button>
        </div>
        {live.alert && (
          <div className="active-alert">
            <span>{live.alert.text}</span>
            <button className="icon" aria-label="Прибрати повідомлення" onClick={() => update({ alert: null })}><X size={16} /></button>
          </div>
        )}
        <h2>Далі</h2>
        <div className="thumb big next">{live.next && <Thumb slide={live.next} />}</div>
      </aside>

      {dialog?.kind === 'song' && <SongDialog song={dialog.song} lib={lib} onSave={saveSong} onDelete={deleteSong} onClose={close} />}
      {dialog?.kind === 'text' && <TextDialog item={dialog.item} onSave={saveText} onClose={close} />}
      {dialog?.kind === 'themes' && <ThemesDialog lib={lib} save={save} onClose={close} />}
      {dialog?.kind === 'timer' && <TimerDialog timer={live.timer} updateLive={update} onClose={close} />}
      {dialog?.kind === 'alert' && <AlertDialog live={live} updateLive={update} onClose={close} />}
      {dialog?.kind === 'outputs' && <OutputsDialog outputs={outputs} onClose={close} />}
      {dialog?.kind === 'settings' && <SettingsDialog lib={lib} save={save} importFolder={() => void importFrom('folder')} onClose={close} />}
      {dialog?.kind === 'imported' && <ImportedDialog result={dialog.result} added={dialog.added} onClose={close} />}
      {error && <div className="toast" role="alert"><span>{error}</span><button className="icon" aria-label="Закрити" onClick={() => setError('')}><X size={16} /></button></div>}
    </div>
  )
}

void Promise.all([window.svitlo.loadLibrary(), window.svitlo.getLive(), window.svitlo.getOutputs()]).then(([lib, live, outputs]) =>
  createRoot(document.getElementById('root')!).render(<App initial={lib} initialLive={live} initialOutputs={outputs} />)
)
