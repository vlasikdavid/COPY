import { getLang, t } from '../../shared/i18n'
import { Camera, Copy, FolderInput, ImagePlus, Monitor, Plus, Repeat, Sparkles, SplitSquareVertical, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EXPECTED } from '../../shared/catalog'
import { lostWords } from '../../shared/ai'
import { whatsNew, type Release } from '../../shared/changelog'
import { chorusAfterVerses, chorusChoices, looksLikeSong, structureSong } from '../../shared/songtext'
import { nextNumber } from '../../shared/songs'
import { parseSong } from '../../shared/text'
import { pauseTimer, resetTimer, startTimer } from '../../shared/timer'
import type { Alert, BibleStats, ImportResult, ImportScan, Library, License, LiveState, MediaItem, OutputRole, OutputsState, PlanItem, Song, Theme, Timer, TranslationInfo } from '../../shared/types'
import { resolveTheme, themeName } from './deck'
import { AlertView, Thumb, TimerText } from './slides'
import { preparePhoto } from './photo'
import type { ScreenSection } from './settings'
import { ThemeStyle } from './textstyle'
import { Check, Empty, Field, Modal, Segmented } from './ui'

type Save = (patch: Partial<Library>) => void
type Update = (patch: Partial<LiveState>) => void

export function SongDialog({ song, start, lib, onSave, onDelete, onClose }: {
  song: Song | null
  /** Початковий вміст нової пісні, наприклад із презентації */
  start?: Partial<Pick<Song, 'title' | 'text' | 'book'>>
  lib: Library
  onSave: (s: Song) => void
  onDelete: (s: Song) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Song>(song ?? { id: crypto.randomUUID(), title: '', author: '', text: '', themeId: null, number: nextNumber(lib.songs, start?.book), ...start })
  const set = (p: Partial<Song>): void => setDraft((d) => ({ ...d, ...p }))
  const books = useMemo(() => [...new Set(lib.songs.flatMap((s) => (s.book ? [s.book] : [])))].sort((a, b) => a.localeCompare(b)), [lib.songs])
  const [newBook, setNewBook] = useState(false)
  const setBook = (book: string | undefined): void => {
    // Номер, який вписав оператор, не чіпаємо; підставлений або номер зі старого пісенника замінюємо.
    const own = draft.number && draft.number !== nextNumber(lib.songs, draft.book, draft.id) && draft.number !== song?.number
    set({ book, ...(own ? {} : { number: song && book === song.book ? song.number : nextNumber(lib.songs, book, draft.id) }) })
  }
  const taken = draft.book && draft.number ? lib.songs.find((s) => s.id !== draft.id && s.book === draft.book && s.number === draft.number) : undefined
  const [photos, setPhotos] = useState<string[]>([])
  const [reading, setReading] = useState<[done: number, all: number] | null>(null)
  const [photoNote, setPhotoNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [ai, setAi] = useState(false)
  useEffect(() => void window.svitlo.aiState().then((s) => setAi(s.hasKey && lib.settings.aiSongs)), [lib.settings.aiSongs])
  const [tidying, setTidying] = useState(false)
  /** Текст до впорядкування: ШІ може помилитися, тоді оператор повертає свій */
  const [undo, setUndo] = useState<Song | null>(null)
  const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
  const unsure = (words: string[]): string => (words.length ? ` ${t('ai.unsure', { p0: words.slice(0, 12).join(', ') })}` : '')
  const firstLine = (text: string): string => text.split('\n').find((x) => x && !/^\[/.test(x))?.replace(/[\s,;:–—-]+$/, '') ?? ''
  const tidy = async (): Promise<void> => {
    const before = draft
    setTidying(true)
    setPhotoNote(null)
    try {
      const r = await window.svitlo.aiTidySong(before.text)
      if (!r.text) return setPhotoNote({ text: t('ai.noSong'), bad: true })
      const lost = lostWords(before.text, r.text)
      setUndo(before)
      setDraft((d) => ({ ...d, title: d.title.trim() || r.title || firstLine(r.text), author: d.author || r.author, text: structureSong(r.text) }))
      setPhotoNote({ text: `${t('ai.tidied')}${lost.length ? ` ${t('ai.lost', { p0: lost.slice(0, 12).join(', ') })}` : ''}${unsure(r.unsure)}`, bad: false })
    } catch (e) {
      setPhotoNote({ text: reason(e), bad: true })
    } finally {
      setTidying(false)
    }
  }
  /** Текст із кожного фото додається в кінець: довга пісня часто займає кілька скриншотів. */
  const readPhotos = async (blobs: Blob[]): Promise<void> => {
    if (!blobs.length || busy) return
    setPhotoNote(null)
    setUndo(null)
    let empty = 0
    try {
      const ready: Awaited<ReturnType<typeof preparePhoto>>[] = []
      for (const [i, blob] of blobs.entries()) {
        setReading([i, blobs.length])
        const p = await preparePhoto(blob)
        ready.push(p)
        setPhotos((l) => [...l, p.preview])
      }
      let failed = ''
      if (ai) {
        try {
          const r = await window.svitlo.aiReadSong(ready.map((p) => p.photo))
          if (!r.text) return setPhotoNote({ text: t('ai.noSong'), bad: true })
          setDraft((d) => ({ ...d, title: d.title.trim() ? d.title : r.title || firstLine(r.text), author: d.author || r.author, text: structureSong([d.text.trim(), r.text].filter(Boolean).join('\n\n'), true) }))
          return setPhotoNote({ text: `${t('photo.check')}${unsure(r.unsure)}`, bad: false })
        } catch (e) {
          // Без ШІ пісню все одно прочитає сам комп'ютер.
          failed = `${reason(e)} ${t('ai.readLocally')} `
        }
      }
      for (const [i, { image }] of ready.entries()) {
        setReading([i, blobs.length])
        const { title, text } = await window.svitlo.readPhoto(image)
        if (!text) {
          empty++
          continue
        }
        setDraft((d) => ({ ...d, title: d.title.trim() ? d.title : title || firstLine(text), text: structureSong([d.text.trim(), text].filter(Boolean).join('\n\n'), true) }))
      }
      setPhotoNote(empty ? { text: failed + t('photo.empty', { p0: empty }), bad: true } : { text: failed + t('photo.check'), bad: !!failed })
    } catch (e) {
      setPhotoNote({ text: (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), bad: true })
    } finally {
      setReading(null)
    }
  }
  const pickPhotos = (): void => void window.svitlo.pickPhotos().then(
    (l) => readPhotos(l.map((x) => new Blob([x.data as Uint8Array<ArrayBuffer>]))),
    (e: Error) => setPhotoNote({ text: e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), bad: true })
  )
  // Скриншот із буфера можна вставити будь-де в цьому вікні.
  const readRef = useRef(readPhotos)
  readRef.current = readPhotos
  useEffect(() => {
    const paste = (e: ClipboardEvent): void => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'))
      if (!images.length || e.clipboardData!.getData('text/plain')) return
      e.preventDefault()
      void readRef.current(images)
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [])
  const [picked, setPicked] = useState('')
  const { options, guess } = useMemo(() => chorusChoices(draft.text), [draft.text])
  const chorus = options.includes(picked) ? picked : guess
  const busy = !!reading || tidying
  const ready = !busy && draft.title.trim() !== '' && parseSong(draft.text).length > 0
  const dirty = JSON.stringify(draft) !== JSON.stringify(song) && (!!song || !!draft.title || !!draft.text)
  const close = async (): Promise<void> => { if (!dirty || (await window.svitlo.confirm(t('dialogs.closeWithoutSaving'), t('main.close')))) onClose() }
  return (
    <Modal
      wide
      title={song ? t('dialogs.editSong') : t('library.newSong')}
      onClose={close}
      footer={
        <>
          {song && <button className="danger" onClick={async () => (await window.svitlo.confirm(t('dialogs.deleteTheSong', { p0: song.title }), t('main.delete'))) && onDelete(song)}>{t('main.delete')}</button>}
          <button className="end" onClick={close}>{t('dialogs.cancel')}</button>
          <button className="primary" disabled={!ready} onClick={() => onSave({ ...draft, title: draft.title.trim(), book: draft.book?.trim() || undefined })}>{t('dialogs.save')}</button>
        </>
      }
    >
      <div className="columns">
        <Field label={t('dialogs.title')}><input autoFocus value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label={t('song.book')}>
          <select aria-label={t('song.book')} value={newBook ? '+' : (draft.book ?? '')} onChange={(e) => { const v = e.target.value; setNewBook(v === '+'); setBook(v === '+' ? undefined : v || undefined) }}>
            <option value="">{t('song.noBook')}</option>
            {books.map((b) => <option key={b} value={b}>{b}</option>)}
            <option value="+">{t('song.newBook')}</option>
          </select>
        </Field>
        {newBook && <Field label={t('song.newBookName')}><input autoFocus value={draft.book ?? ''} onChange={(e) => setBook(e.target.value || undefined)} /></Field>}
        <Field label={t('dialogs.number')}><input value={draft.number ?? ''} onChange={(e) => set({ number: e.target.value.trim() || undefined })} /></Field>
        <Field label={t('dialogs.author')}><input value={draft.author} onChange={(e) => set({ author: e.target.value })} /></Field>
        <Field label={t('dialogs.theme')}>
          <select value={draft.themeId ?? ''} onChange={(e) => set({ themeId: e.target.value || null })}>
            <option value="">{t('dialogs.defaultForSongs')}</option>
            {lib.themes.map((t) => <option key={t.id} value={t.id}>{themeName(t)}</option>)}
          </select>
        </Field>
      </div>
      {taken && <p role="status" className="key-note">{t('song.numberTaken', { p0: draft.number, p1: taken.title })}</p>}
      <div className="tools">
        <button disabled={busy} onClick={pickPhotos}><Camera size={16} />{t('photo.button')}</button>
        <span className="hint">{reading ? t('photo.reading', { p0: reading[0] + 1, p1: reading[1] }) : t(ai ? 'ai.photoHint' : 'photo.hint')}</span>
      </div>
      {photoNote && <p role="status" className={photoNote.bad ? 'speech-error' : 'key-note'}>{photoNote.text}</p>}
      <div className={photos.length ? 'with-photos' : undefined}>
      <Field label={t('library.text')}>
        <textarea rows={16} value={draft.text} placeholder={t('dialogs.verse1FirstLineSecond')} onChange={(e) => set({ text: e.target.value })}
          onPaste={(e) => {
            // Цілу пісню, вставлену в порожнє поле, розбиваємо одразу. Вставку посеред тексту не чіпаємо.
            const el = e.currentTarget
            const raw = e.clipboardData.getData('text/plain')
            if (el.value.slice(0, el.selectionStart).trim() || el.value.slice(el.selectionEnd).trim() || !looksLikeSong(raw)) return
            e.preventDefault()
            set({ text: structureSong(raw) })
          }}
        />
      </Field>
      {photos.length > 0 && <div className="song-photos">{photos.map((src, i) => <img key={i} src={src} alt={t('photo.source', { p0: i + 1 })} />)}</div>}
      </div>
      {ai && (
        <div className="tools">
          <button disabled={busy || !draft.text.trim()} onClick={() => void tidy()}><Sparkles size={16} />{t('ai.tidy')}</button>
          {undo && <button onClick={() => { setDraft(undo); setUndo(null); setPhotoNote(null) }}><Undo2 size={16} />{t('ai.undo')}</button>}
          <span className="hint">{t(tidying ? 'ai.working' : 'ai.tidyHint')}</span>
        </div>
      )}
      <div className="tools"><button disabled={busy || !draft.text.trim()} onClick={() => set({ text: structureSong(draft.text) })}><SplitSquareVertical size={16} />{t('song.split')}</button><span className="hint">{t('song.splitHint')}</span></div>
      {options.length > 1 && (
        <div className="tools chorus-tools">
          <button onClick={() => set({ text: chorusAfterVerses(draft.text, chorus) })}><Repeat size={16} />{t('song.chorusAfter')}</button>
          <label>{t('song.chorusIs')}
            <select value={chorus} onChange={(e) => setPicked(e.target.value)}>
              {options.map((x) => <option key={x} value={x}>{x.split('\n')[0]}</option>)}
            </select>
          </label>
        </div>
      )}
      <p className="hint">{t('dialogs.anEmptyLineStartsA', { p0: parseSong(draft.text).length })}</p>
    </Modal>
  )
}

export function TextDialog({ item, onSave, onClose }: {
  item: Extract<PlanItem, { kind: 'text' }> | null
  onSave: (i: Extract<PlanItem, { kind: 'text' }>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [text, setText] = useState(item?.text ?? '')
  return (
    <Modal
      title={item ? t('dialogs.editText') : t('dialogs.textInThePlan')}
      onClose={onClose}
      footer={
        <>
          <button className="end" onClick={onClose}>{t('dialogs.cancel')}</button>
          <button
            className="primary"
            disabled={!text.trim()}
            onClick={() => onSave({ id: item?.id ?? crypto.randomUUID(), kind: 'text', title: title.trim() || text.trim().split('\n')[0], text })}
          >
            {t('dialogs.save')}
          </button>
        </>
      }
    >
      <Field label={t('dialogs.nameInThePlan')}><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label={t('dialogs.textOnScreen')}><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <p className="hint">{t('dialogs.anEmptyLineStartsA2')}</p>
    </Modal>
  )
}

const sample = (): string => t('dialogs.amazingGraceHowSweetThe')

export function ThemesDialog({ lib, save, addImages, onClose }: { lib: Library; save: Save; addImages: () => Promise<MediaItem[]>; onClose: () => void }) {
  const [id, setId] = useState(lib.settings.songThemeId)
  const theme = lib.themes.find((t) => t.id === id) ?? lib.themes[0]
  const set = (p: Partial<Theme>): void => save({ themes: lib.themes.map((t) => (t.id === theme.id ? { ...t, ...p } : t)) })
  const add = (source: Theme, name: string): void => {
    const copy = { ...source, id: crypto.randomUUID(), name }
    save({ themes: [...lib.themes, copy] })
    setId(copy.id)
  }
  const inUse = theme.id === lib.settings.idleThemeId || theme.id === lib.settings.songThemeId || theme.id === lib.settings.bibleThemeId
  return (
    <Modal wide title={t('main.themes')} onClose={onClose}>
      <div className="themes">
        <div>
          <ul className="theme-list">
            {lib.themes.map((t) => (
              <li key={t.id}>
                <button aria-pressed={t.id === theme.id} onClick={() => setId(t.id)}>
                  <span className="thumb"><Thumb slide={{ type: 'text', text: 'Aa', footer: '', theme: resolveTheme({ ...t, fill: false, size: 34, align: 'center', position: 'center' }, lib.media) }} /></span>
                  {themeName(t)}
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => add(theme, t('dialogs.newTheme'))}><Plus size={16} />{t('dialogs.newTheme')}</button>
        </div>
        <div className="theme-form">
          <div className="thumb big"><Thumb slide={{ type: 'text', text: sample(), footer: '', theme: resolveTheme(theme, lib.media) }} /></div>
          <div className="columns">
            <Field label={t('dialogs.title')}><input value={themeName(theme)} onChange={(e) => set({ name: e.target.value })} /></Field>
          </div>
          <ThemeStyle theme={theme} set={set} media={lib.media} addImages={addImages} />
          <div className="tools">
            <button disabled={theme.id === lib.settings.songThemeId} onClick={() => save({ settings: { ...lib.settings, songThemeId: theme.id } })}>{theme.id === lib.settings.songThemeId ? t('dialogs.defaultForSongs') : t('dialogs.useForSongs')}</button>
            <button disabled={theme.id === lib.settings.bibleThemeId} onClick={() => save({ settings: { ...lib.settings, bibleThemeId: theme.id } })}>{theme.id === lib.settings.bibleThemeId ? t('dialogs.defaultForBible') : t('dialogs.useForBible')}</button>
            <button aria-pressed={theme.id === lib.settings.idleThemeId} title={t('dialogs.theBackgroundShownWhenThere')} onClick={() => save({ settings: { ...lib.settings, idleMediaId: null, idleThemeId: theme.id === lib.settings.idleThemeId ? null : theme.id } })}>{theme.id === lib.settings.idleThemeId ? t('dialogs.stopUsingAsIdleBackground') : t('dialogs.useAsIdleBackground')}</button>
            <button className="icon end" aria-label={t('dialogs.duplicate')} title={t('dialogs.duplicate')} onClick={() => add(theme, t('dialogs.copy', { p0: themeName(theme) }))}><Copy size={16} /></button>
            <button
              className="icon"
              aria-label={t('dialogs.deleteTheme')}
              title={inUse ? t('dialogs.aDefaultThemeCannotBe') : t('dialogs.deleteTheme')}
              disabled={inUse}
              onClick={async () => (await window.svitlo.confirm(t('dialogs.deleteTheTheme', { p0: themeName(theme) }), t('main.delete'))) && save({ themes: lib.themes.filter((t) => t.id !== theme.id) })}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <p className="hint">{t('dialogs.aSlideThatIsAlready')}</p>
        </div>
      </div>
    </Modal>
  )
}

export function TimerDialog({ timer, updateLive, onClose }: { timer: Timer; updateLive: Update; onClose: () => void }) {
  const update = (t: Timer): void => updateLive({ timer: t })
  const set = (p: Partial<Timer>): void => update({ ...timer, ...p })
  const minutes = Math.floor(timer.durationMs / 60_000)
  const seconds = Math.round((timer.durationMs % 60_000) / 1000)
  const num = (v: string, max: number): number => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)))
  return (
    <Modal title={t('main.timer')} onClose={onClose}>
      <Segmented
        label={t('dialogs.timerType')}
        value={timer.kind}
        onChange={(kind) => update({ ...resetTimer(timer), kind })}
        options={[['countdown', t('dialogs.countdown')], ['until', t('dialogs.untilATime')], ['elapsed', t('dialogs.stopwatch')]]}
      />
      <div className="timer-value"><TimerText timer={timer} /></div>
      {timer.kind === 'countdown' && (
        <div className="columns">
          <Field label={t('dialogs.minutes')}><input type="number" min={0} max={600} disabled={timer.running} value={minutes} onChange={(e) => set({ durationMs: (num(e.target.value, 600) * 60 + seconds) * 1000, accumulatedMs: 0 })} /></Field>
          <Field label={t('dialogs.seconds')}><input type="number" min={0} max={59} disabled={timer.running} value={seconds} onChange={(e) => set({ durationMs: (minutes * 60 + num(e.target.value, 59)) * 1000, accumulatedMs: 0 })} /></Field>
        </div>
      )}
      {timer.kind === 'until' && <Field label={t('dialogs.time')}><input type="time" disabled={timer.running} value={timer.until} onChange={(e) => e.target.value && set({ until: e.target.value })} /></Field>}
      {timer.kind !== 'elapsed' && <Check label={t('dialogs.keepCountingAfterTimeRuns')} checked={timer.overrun} onChange={(overrun) => set({ overrun })} />}
      <Check label={t('dialogs.showToTheHall')} checked={timer.onScreen} onChange={(onScreen) => set({ onScreen })} />
      <div className="tools">
        <button className="primary" onClick={() => update(timer.running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()))}>{timer.running ? t('dialogs.pause') : t('dialogs.start')}</button>
        <button onClick={() => update(resetTimer(timer))}>{t('dialogs.reset')}</button>
      </div>
      <p className="hint">{t('dialogs.whenThereIsTextOn')}</p>
    </Modal>
  )
}

export function AlertDialog({ live, saved, onSaved, updateLive, onClose }: {
  live: LiveState
  saved: Alert[]
  onSaved: (a: Alert[]) => void
  updateLive: Update
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Alert>(
    live.alert ?? { text: '', style: 'bar', position: 'bottom', scroll: false, textColor: '#ffffff', background: '#b3261e', seconds: 0 }
  )
  const set = (p: Partial<Alert>): void => setDraft((d) => ({ ...d, ...p }))
  const { size = 4.6, opacity = 1, speed = 1, align = 'center', target = 'all' } = draft
  const text = draft.text.trim()
  return (
    <Modal
      wide
      title={t('dialogs.messageOverTheScreen')}
      onClose={onClose}
      footer={
        <>
          {live.alert && <button className="danger" onClick={() => updateLive({ alert: null })}>{t('dialogs.removeFromScreen')}</button>}
          <button className="end" disabled={!text} onClick={() => onSaved([{ ...draft, text }, ...saved.filter((x) => x.text !== text)].slice(0, 30))}>{t('alert.save')}</button>
          <button className="primary" disabled={!text} onClick={() => { updateLive({ alert: { ...draft, text } }); onClose() }}>{t('dialogs.show')}</button>
        </>
      }
    >
      <div className="alert-form">
        <div className="thumb big"><div className="stage"><AlertView key={`${draft.style}${draft.scroll}`} alert={{ ...draft, text: draft.text || t('main.message') }} /></div></div>
        <Field label={t('main.message')}><textarea autoFocus rows={4} value={draft.text} onChange={(e) => set({ text: e.target.value })} /></Field>
      </div>
      <div className="columns">
        <Segmented label={t('dialogs.style')} value={draft.style} onChange={(style) => set({ style, scroll: style === 'bar' && draft.scroll })} options={[['bar', t('dialogs.bar')], ['card', t('dialogs.card')], ['pill', t('alert.pill')]]} />
        <Segmented label={t('dialogs.position')} value={draft.position} onChange={(position) => set({ position })} options={[['top', t('dialogs.top')], ['middle', t('dialogs.middle')], ['bottom', t('dialogs.bottom')]]} />
        {draft.style !== 'bar' && <Segmented label={t('alert.align')} value={align} onChange={(v) => set({ align: v })} options={[['left', t('dialogs.left')], ['center', t('dialogs.centre')], ['right', t('editor.right')]]} />}
      </div>
      <div className="columns">
        <Field label={t('alert.size', { p0: size })}><input type="range" min={2.5} max={14} step={0.1} value={size} onChange={(e) => set({ size: Number(e.target.value) })} /></Field>
        <Field label={t('alert.opacity', { p0: Math.round(opacity * 100) })}><input type="range" min={0.2} max={1} step={0.05} value={opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} /></Field>
        {draft.scroll && <Field label={t('alert.speed', { p0: speed })}><input type="range" min={0.5} max={4} step={0.5} value={speed} onChange={(e) => set({ speed: Number(e.target.value) })} /></Field>}
      </div>
      {draft.style === 'bar' && <Check label={t('dialogs.scrollingText')} checked={draft.scroll} onChange={(scroll) => set({ scroll })} />}
      <div className="columns">
        <Field label={t('dialogs.textColour')}><input type="color" value={draft.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
        <Field label={t('dialogs.backgroundColour')}><input type="color" value={draft.background} onChange={(e) => set({ background: e.target.value })} /></Field>
        <Field label={t('dialogs.removeAfter')}>
          <select value={draft.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })}>
            <option value={0}>{t('dialogs.manually')}</option>
            <option value={10}>{t('dialogs.10Seconds')}</option>
            <option value={30}>{t('dialogs.30Seconds')}</option>
            <option value={60}>{t('dialogs.1Minute')}</option>
            <option value={300}>{t('dialogs.5Minutes')}</option>
          </select>
        </Field>
        <Field label={t('alert.target')}>
          <select value={target} onChange={(e) => set({ target: e.target.value as Alert['target'] })}>
            <option value="all">{t('alert.all')}</option>
            <option value="main">{t('dialogs.hall')}</option>
            <option value="stage">{t('dialogs.stageTextForPresenters')}</option>
          </select>
        </Field>
      </div>
      {saved.length > 0 && (
        <div>
          <h3>{t('alert.saved')}</h3>
          <ul className="pick">
            {saved.map((a) => (
              <li key={a.text}>
                <button className="quiet" onClick={() => setDraft(a)}>{a.text}</button>
                <button className="icon end" aria-label={t('alert.forget', { p0: a.text })} onClick={() => onSaved(saved.filter((x) => x !== a))}><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}

export function OutputsDialog({ outputs, setup, onClose }: { outputs: OutputsState; setup: (screen: ScreenSection) => void; onClose: () => void }) {
  const others = outputs.displays.filter((d) => !d.operator)
  return (
    <Modal title={t('main.screens')} onClose={onClose}>
      {others.length === 0 && (
        <Empty title={t('dialogs.noSecondScreenConnected')}>
          <p>
            {t('dialogs.connectAProjectorOrTv')}{' '}
            {navigator.userAgent.includes('Windows')
              ? t('dialogs.pressWinPAndChoose')
              : t('dialogs.systemSettingsDisplaysUseAs')}
          </p>
        </Empty>
      )}
      <ul className="displays">
        {outputs.displays.map((d) => (
          <li key={d.id}>
            <Monitor size={22} />
            <div><b>{d.label}</b><small>{d.width} × {d.height}</small></div>
            {d.operator ? (
              <span className="muted">{t('dialogs.operatorHere')}</span>
            ) : (
              <select
                aria-label={t('dialogs.whatToShowOn', { p0: d.label })}
                value={d.role ?? ''}
                onChange={(e) => void window.svitlo.setOutput(d.id, (e.target.value || null) as OutputRole | null)}
              >
                <option value="">{t('dialogs.off')}</option>
                <option value="main">{t('dialogs.hall')}</option>
                <option value="own">{t('feeds.role')}</option>
                <option value="stage">{t('dialogs.stageTextForPresenters')}</option>
              </select>
            )}
          </li>
        ))}
      </ul>
      {others.length > 0 && <p className="hint">{t('feeds.hint')}</p>}
      <div className="tools">
        <button onClick={() => setup('screens')}>{t('set.mainSetup')}</button>
        <button onClick={() => setup('stage')}>{t('stage.setup')}</button>
      </div>
      <button onClick={() => void window.svitlo.toggleOutputWindow()}>{outputs.windowOpen ? t('dialogs.closeTheOutputWindow') : t('dialogs.openOutputInAWindow')}</button>
      <p className="hint">{t('dialogs.theOutputWindowIsHandy')}</p>
    </Modal>
  )
}

const langs = (): Record<string, string> => ({
  uk: t('dialogs.ukrainian'), ru: t('dialogs.russian'), be: t('dialogs.belarusian'), bg: t('dialogs.bulgarian'), ky: t('dialogs.kyrgyz'), pl: t('dialogs.polish'), de: t('dialogs.german'), en: t('dialogs.english'), other: t('dialogs.languageNotDetected')
})
export const langName = (code: string): string => langs()[code] ?? code
const licenses = (): Record<License, [string, string]> => ({
  ready: ['Ready', t('dialogs.freeTranslationPublicDomain')],
  licensed: ['Licensed', t('dialogs.protectedByCopyrightTheRights')],
  unknown: [t('dialogs.statusUnknown'), t('dialogs.checkTheTermsOfUse')]
})
const LicenseBadge = ({ license }: { license: License }) => <span className={`badge ${license}`} title={licenses()[license][1]}>{licenses()[license][0]}</span>
const size = (b: BibleStats): string => t('dialogs.booksChaptersVerses', { p0: b.books, p1: b.chapters, p2: b.verses })

/** Спершу показує знайдене, записує лише після підтвердження. Наперед вибрано українське. */
export function ImportDialog({ scan, commit, translations, onClose }: { scan: ImportScan; translations: TranslationInfo[]; commit: (ids: string[]) => Promise<ImportResult>; onClose: () => void }) {
  const [chosen, setChosen] = useState(() => new Set([...scan.books, ...scan.bibles].filter((x) => x.wanted).map((x) => x.id)))
  const [state, setState] = useState<'choose' | 'busy' | ImportResult>('choose')
  const [error, setError] = useState('')
  const toggle = (id: string): void => setChosen((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n })
  const run = async (): Promise<void> => {
    setState('busy')
    setError('')
    try {
      setState(await commit([...chosen]))
    } catch (e) {
      setState('choose')
      setError(t('dialogs.couldNotWriteTheData', { p0: (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
    }
  }
  // Решту не ховаємо зовсім: список згорнуто, але його можна розгорнути й позначити потрібне.
  const [all, setAll] = useState(![...scan.books, ...scan.bibles].some((x) => x.wanted))
  const bibles = scan.bibles.filter((b) => all || b.wanted)
  const books = scan.books.filter((b) => all || b.wanted)
  const others = scan.books.length + scan.bibles.length - bibles.length - books.length
  const done = typeof state === 'object' ? state : null
  const skipped = [...scan.books, ...scan.bibles].filter((x) => !chosen.has(x.id))
  const empty = scan.books.length + scan.bibles.length === 0
  return (
    <Modal
      wide
      title={t('library.import')}
      onClose={onClose}
      footer={
        done || empty ? (
          <button className="primary end" onClick={onClose}>{t('dialogs.done')}</button>
        ) : (
          <>
            <button className="end" disabled={state === 'busy'} onClick={onClose}>{t('dialogs.cancel')}</button>
            <button className="primary" disabled={state === 'busy' || !chosen.size} onClick={() => void run()}>{state === 'busy' ? t('dialogs.saving') : t('dialogs.importSelected', { p0: chosen.size })}</button>
          </>
        )
      }
    >
      {error && <p className="speech-error" role="alert">{error}</p>}
      {empty && <p>{t('dialogs.noSongbooksOrBibleTranslations')}</p>}
      {done && (
        <>
          {scan.books.length > 0 && <p>{t('dialogs.songsAddedAlreadyInThe', { p0: done.added, p1: done.duplicates })}</p>}
          {done.translations.length > 0 && <div><h3>{t('dialogs.translationsAdded')}</h3><ul>{done.translations.map((t) => <li key={t.id}>{t.name}: {size(t)}</li>)}</ul></div>}
          {scan.bibles.length > 0 && <TranslationStatus translations={translations} />}
          {skipped.length > 0 && <div><h3>{t('dialogs.skippedBecauseNotSelected')}</h3><ul className="hint">{skipped.map((x) => <li key={x.id}>{x.name} ({x.file}), {langName(x.lang)}</li>)}</ul></div>}
        </>
      )}
      {!done && bibles.length > 0 && (
        <div>
          <h3>{t('dialogs.bibleTranslations')}</h3>
          <ul className="pick">
            {bibles.map((b) => (
              <li key={b.id}>
                <Check label={getLang() === 'en' ? b.nameEn : b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <LicenseBadge license={b.license} />
                <small>{b.file}, {langName(b.lang)}, {size(b)}{b.partial && t('dialogs.partial')}{b.exists && t('dialogs.willUpdateTheExistingOne')}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!done && books.length > 0 && (
        <div>
          <h3>{t('dialogs.songbooks')}</h3>
          <ul className="pick">
            {books.map((b) => (
              <li key={b.id}>
                <Check label={b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <small>{t('dialogs.songbookLine', { p0: b.file, p1: langName(b.lang), p2: b.count })}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!done && others > 0 && <div><button onClick={() => setAll(true)}>{t('imp.others', { p0: others })}</button></div>}
      {scan.failed.length > 0 && <div><h3>{t('dialogs.couldNotRead')}</h3><ul className="hint">{scan.failed.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
    </Modal>
  )
}

export function TranslationsDialog({ translations, add, remove, onClose }: {
  translations: TranslationInfo[]
  add: () => void
  remove: (t: TranslationInfo) => void
  onClose: () => void
}) {
  return (
    <Modal wide title={t('dialogs.bibleTranslations')} onClose={onClose} footer={<button className="primary" onClick={add}>{t('dialogs.addTranslation')}</button>}>
      <ul className="pick">
        {translations.map((x) => (
          <li key={x.id}>
            <b>{getLang() === 'en' ? x.nameEn : x.name}</b>
            <LicenseBadge license={x.license} />
            <small>{langName(x.lang)}, {size(x)}{x.partial && t('dialogs.partial')}</small>
            {x.custom && <button className="icon end" aria-label={t('dialogs.deleteTranslation', { p0: x.name })} onClick={() => remove(x)}><Trash2 size={16} /></button>}
          </li>
        ))}
      </ul>
      <p className="hint">{t('dialogs.biblequoteZipOrBibleqtIni')}</p>
    </Modal>
  )
}

/** Які з потрібних церкві перекладів уже є. Кілька модулів з однією назвою показуємо всі, не вибираючи за оператора. */
export function TranslationStatus({ translations }: { translations: TranslationInfo[] }) {
  return (
    <div>
      <h3>{t('welcome.status')}</h3>
      <ul className="pick status-list">
        {EXPECTED.map((c) => {
          const own = translations.filter((x) => x.key === c.key)
          return (
            <li key={c.key} data-translation={c.key}>
              <b>{getLang() === 'en' ? c.en : c.uk}</b>
              <span className={`badge ${own.length ? 'ready' : ''}`}>{t(own.length ? 'welcome.installed' : 'welcome.missing')}</span>
              {own.length > 1 ? <small>{t('welcome.several', { p0: own.map((x) => x.source ?? x.id).join(', ') })}</small> : own[0]?.source && <small>{own[0].source}</small>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Перший запуск: захищені переклади в програму не вбудовано, їх бере з теки сам користувач. */
export function WelcomeDialog({ translations, choose, onClose }: { translations: TranslationInfo[]; choose: () => void; onClose: () => void }) {
  return (
    <Modal
      wide title={t('welcome.title')} onClose={onClose}
      footer={<><button className="end" onClick={onClose}>{t('welcome.later')}</button><button className="primary" onClick={choose}><FolderInput size={16} />{t('dialogs.chooseTheVisiobibleFolder')}</button></>}
    >
      <p>{t('welcome.text')}</p>
      <TranslationStatus translations={translations} />
    </Modal>
  )
}

/** Зміни після оновлення. seen: з якої версії оновилися; без нього (з налаштувань) найновіша вгорі, решта згорнута. */
export function WhatsNewDialog({ version, seen, onClose }: { version: string; seen: string; onClose: () => void }) {
  const known = whatsNew('0', version)
  const fresh = whatsNew(seen, version)
  const top = fresh.length ? fresh : known.slice(0, 1)
  const older = known.filter((r) => !top.includes(r))
  const list = (releases: Release[]): ReactNode => releases.map((r) => (
    <section key={r.version}>
      <h3>{t('news.version', { p0: r.version })}</h3>
      <ul>{r.changes[getLang()].map((x) => <li key={x}>{x}</li>)}</ul>
    </section>
  ))
  return (
    <Modal title={t('news.title')} onClose={onClose} footer={<button className="primary end" onClick={onClose}>{t('news.ok')}</button>}>
      <div className="news">
        {list(top)}
        {older.length > 0 && <details><summary>{t('news.older')}</summary>{list(older)}</details>}
      </div>
    </Modal>
  )
}

export function PlanTimerDialog({ item, onSave, onClose }: {
  item: Extract<PlanItem, { kind: 'timer' }> | null
  onSave: (i: Extract<PlanItem, { kind: 'timer' }>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [timer, setTimer] = useState(item?.timer ?? { kind: 'countdown' as const, durationMs: 5 * 60_000, until: '10:00' })
  return (
    <Modal
      title={t('plan.timer')} onClose={onClose}
      footer={
        <>
          <button className="end" onClick={onClose}>{t('dialogs.cancel')}</button>
          <button className="primary" onClick={() => onSave({ id: item?.id ?? crypto.randomUUID(), kind: 'timer', title: title.trim() || t('main.timer'), timer })}>{t('dialogs.save')}</button>
        </>
      }
    >
      <Field label={t('dialogs.nameInThePlan')}><input autoFocus value={title} placeholder={t('main.timer')} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Segmented label={t('dialogs.timerType')} value={timer.kind} onChange={(kind) => setTimer({ ...timer, kind })} options={[['countdown', t('dialogs.countdown')], ['until', t('dialogs.untilATime')], ['elapsed', t('dialogs.stopwatch')]]} />
      {timer.kind === 'countdown' && <Field label={t('dialogs.minutes')}><input type="number" min={1} max={600} value={timer.durationMs / 60_000} onChange={(e) => setTimer({ ...timer, durationMs: Math.min(600, Math.max(1, Math.floor(Number(e.target.value) || 1))) * 60_000 })} /></Field>}
      {timer.kind === 'until' && <Field label={t('dialogs.time')}><input type="time" value={timer.until} onChange={(e) => e.target.value && setTimer({ ...timer, until: e.target.value })} /></Field>}
      <p className="hint">{t('plan.timerHint')}</p>
    </Modal>
  )
}

/** Загальний фон: те, що бачить зала, коли тексту немає. Можна поставити просто фотографію. */
export function IdleDialog({ lib, save, addImages, onClose }: { lib: Library; save: Save; addImages: () => Promise<MediaItem[]>; onClose: () => void }) {
  const { idleMediaId, idleThemeId } = lib.settings
  const set = (p: Partial<Library['settings']>): void => save({ settings: { ...lib.settings, ...p } })
  const media = lib.media.some((m) => m.id === idleMediaId) ? idleMediaId : null
  return (
    <Modal wide title={t('idle.title')} onClose={onClose} footer={<button className="primary end" onClick={onClose}>{t('dialogs.done')}</button>}>
      <p className="hint">{t('idle.hint')}</p>
      <div className="tools">
        <button className="primary" onClick={() => void addImages().then((items) => items[0] && set({ idleMediaId: items[0].id }))}><ImagePlus size={16} />{t('idle.add')}</button>
        <button aria-pressed={!media && !idleThemeId} className="toggle" onClick={() => set({ idleMediaId: null, idleThemeId: null })}>{t('set.idleNone')}</button>
      </div>
      {lib.media.length > 0 && <h3>{t('idle.media')}</h3>}
      <ul className="idle-grid">
        {lib.media.map((m) => (
          <li key={m.id}>
            <button aria-pressed={media === m.id} onClick={() => set({ idleMediaId: m.id })}>
              <span className="thumb"><Thumb slide={{ type: 'canvas', background: { kind: 'media', file: m.file, mediaKind: m.kind }, elements: [] }} /></span>{m.name}
            </button>
          </li>
        ))}
      </ul>
      <h3>{t('idle.themes')}</h3>
      <ul className="idle-grid">
        {lib.themes.map((x) => (
          <li key={x.id}>
            <button aria-pressed={!media && idleThemeId === x.id} onClick={() => set({ idleMediaId: null, idleThemeId: x.id })}>
              <span className="thumb"><Thumb slide={{ type: 'canvas', background: resolveTheme(x, lib.media).background, elements: [] }} /></span>{themeName(x)}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
