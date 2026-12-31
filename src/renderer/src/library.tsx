import { getLang, t } from '../../shared/i18n'
import { AlarmClock, ChevronLeft, ChevronRight, FileUp, ImagePlus, LayoutList, LibraryBig as Library2, Pencil, Plus, Presentation, Sparkles, StickyNote, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { BOOKS, bookName, bookShort, formatRef, parseRef } from '../../shared/bible'
import { lineOf, searchSongs, SHOWN } from '../../shared/search'
import { normalize } from '../../shared/text'
import type { BibleHit, CustomDeck, Library, PlanItem, Song, TranslationInfo } from '../../shared/types'
import { planTitle, type Open } from './deck'
import { mediaUrl } from './slides'
import { Empty, Segmented } from './ui'

export type ImportFrom = (source: 'songs' | 'bible' | 'folder') => void
export type Tab = 'plan' | 'songs' | 'bible' | 'decks' | 'media'

interface Props {
  lib: Library
  save: (patch: Partial<Library>) => void
  open: Open | null
  setOpen: (o: Open, planId?: string) => void
  fail: (e: unknown) => void
}

const order = new Intl.Collator('uk', { numeric: true })

/** Висота рядка пісні: з підписом і без нього. Ті самі числа в CSS (.songs li) */
const TALL = 54
const SHORT = 36
const SPARE = 12

/** Повний список будь-якої довжини: малюються лише видимі рядки, решту місця тримають відступи першого й останнього. */
function useWindow(total: number, row: number, reset: unknown[]) {
  const ref = useRef<HTMLUListElement>(null)
  const [[from, to], setRange] = useState<[number, number]>([0, 40])
  const measure = (): void => {
    const e = ref.current
    if (!e) return
    const first = Math.max(0, Math.floor(e.scrollTop / row) - SPARE)
    const last = Math.ceil((e.scrollTop + e.clientHeight) / row) + SPARE
    setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]))
  }
  useLayoutEffect(() => {
    ref.current?.scrollTo(0, 0)
    measure()
  }, reset)
  useEffect(() => {
    const ro = new ResizeObserver(measure)
    ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  const start = Math.min(from, total)
  const end = Math.min(to, total)
  return { ref, start, end, onScroll: measure, before: start * row, after: (total - end) * row }
}

const kinds = () => ({ song: t('library.song'), bible: t('main.bible'), media: t('main.media'), text: t('library.text'), deck: t('main.slides'), timer: t('main.timer') })

const optionName = (x: TranslationInfo): string => (getLang() === 'en' ? x.nameEn : x.name)

export function PlanTab({ lib, save, open, setOpen, planId, editText, editTimer, addDeck, addPictures, editItem }: Props & {
  planId: string | null
  editText: (item: Extract<PlanItem, { kind: 'text' }> | null) => void
  editTimer: () => void
  addDeck: () => void
  addPictures: () => void
  /** Відкриває редактор пісні, слайдів, тексту або таймера */
  editItem: (item: PlanItem) => void
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const move = (from: number, to: number): void => {
    if (from === to || to < 0 || to >= lib.plan.length) return
    const plan = [...lib.plan]
    plan.splice(to, 0, ...plan.splice(from, 1))
    save({ plan })
  }
  const show = (item: PlanItem): void => setOpen(item, item.id)
  return (
    <>
      <div className="tools">
        <button onClick={() => editText(null)}><StickyNote size={16} />{t('library.addText')}</button>
        <button onClick={addDeck}><Presentation size={16} />{t('main.slides')}</button>
        <button onClick={editTimer}><AlarmClock size={16} />{t('main.timer')}</button>
        <button onClick={addPictures}><ImagePlus size={16} />{t('plan.pictures')}</button>
        {lib.plan.length > 0 && <button aria-pressed={open?.kind === 'plan'} className="toggle" onClick={() => setOpen({ kind: 'plan' })}><LayoutList size={16} />{t('plan.all')}</button>}
        {lib.plan.length > 0 && (
          <button
            className="quiet end"
            onClick={async () => (await window.svitlo.confirm(t('library.removeEverythingFromThePlan'), t('main.clear'))) && save({ plan: [] })}
          >
            {t('library.emptyThePlan')}
          </button>
        )}
      </div>
      {lib.plan.length > 0 && <p className="hint">{t(planId ? 'plan.insertAfter' : 'plan.insertEnd')}</p>}
      {lib.plan.length === 0 && (
        <Empty title={t('library.thePlanIsEmpty')}>
          <p>{t('library.openASongVerseOr')}</p>
        </Empty>
      )}
      <ol className="list plan">
        {lib.plan.map((item, i) => (
          <li
            key={item.id}
            draggable
            onDragStart={() => setDrag(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => { if (drag !== null) move(drag, i); setDrag(null) }}
            className={planId === item.id ? 'selected' : ''}
          >
            <button
              className="row"
              onClick={() => show(item)}
              onDoubleClick={() => editItem(item)}
              onKeyDown={(e) => {
                if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
                e.preventDefault()
                e.stopPropagation()
                move(i, i + (e.key === 'ArrowUp' ? -1 : 1))
              }}
            >
              <b>{planTitle(lib, item)}</b>
              <small>{kinds()[item.kind]}</small>
            </button>
            {item.kind !== 'bible' && item.kind !== 'media' && <button className="icon" aria-label={t('plan.edit', { p0: planTitle(lib, item) })} onClick={() => editItem(item)}><Pencil size={15} /></button>}
            <button
              className="icon"
              aria-label={t('library.removeFromPlan', { p0: planTitle(lib, item) })}
              onClick={() => save({ plan: lib.plan.filter((p) => p.id !== item.id) })}
            >
              <Trash2 size={15} />
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

export function SongsTab({ lib, open, setOpen, editSong, importFrom, presentation }: Props & { presentation: () => void; editSong: (s: Song | null, book?: string) => void; importFrom: ImportFrom }) {
  const [query, setQuery] = useState('')
  const [book, setBook] = useState('')
  const sorted = useMemo(
    () => [...lib.songs].sort((a, b) => order.compare(a.book ?? '', b.book ?? '') || order.compare(a.number ?? '', b.number ?? '') || order.compare(a.title, b.title)),
    [lib.songs]
  )
  const list = useMemo(() => (book ? sorted.filter((s) => s.book === book) : sorted), [sorted, book])
  const books = useMemo(() => [...new Set(lib.songs.map((s) => s.book).filter((b) => b !== undefined))].sort(order.compare), [lib.songs])
  const q = normalize(query)
  const found = useMemo(() => searchSongs(list, query), [list, query])
  // В одному пісеннику підпис під кожною назвою однаковий: без нього видно в півтора раза більше пісень.
  const compact = !!book && !q
  const view = useWindow(found.length, compact ? SHORT : TALL, [query, book])
  return (
    <>
      <input type="search" placeholder={t('library.searchSongsOrLyrics')} aria-label={t('library.searchSongs')} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="tools">
        <button onClick={() => editSong(null, book)}><Plus size={16} />{t('library.newSong')}</button>
        <button className="quiet" title={t('pres.hint')} onClick={presentation}><Presentation size={16} />{t('pres.import')}</button>
        <button className="quiet" title={t('library.visiobibleVbmSongbooksAZip')} onClick={() => importFrom('songs')}><FileUp size={16} />{t('library.import')}</button>
      </div>
      {books.length > 0 && (
        <select aria-label={t('library.songbook')} value={book} onChange={(e) => setBook(e.target.value)}>
          <option value="">{t('library.allSongbooks')}</option>
          {books.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      )}
      {found.length === 0 && <Empty title={q ? t('library.nothingFound') : t('library.noSongsYet')} />}
      {found.length > 0 && <p className="hint">{t('library.songCount', { p0: found.length })}</p>}
      <ul className={`list songs ${compact ? 'compact' : ''}`} ref={view.ref} onScroll={view.onScroll}>
        {found.slice(view.start, view.end).map(({ song, line }, i) => (
          <li
            key={song.id}
            // Не padding списку: він не дав би списку стиснутися до висоти панелі.
            style={{ marginTop: i === 0 ? view.before : undefined, marginBottom: i === view.end - view.start - 1 ? view.after : undefined }}
            className={open?.kind === 'song' && open.songId === song.id ? 'selected' : ''}>
            <button className="row" onClick={() => setOpen({ kind: 'song', songId: song.id })} onDoubleClick={() => editSong(song)}>
              <b>{song.number && <span className="num">{song.number}</span>}{song.title}</b>
              {!compact && <small>{line || (view.start + i >= SHOWN && lineOf(song, query)) || [song.author, !book && song.book].filter(Boolean).join(', ')}</small>}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function BibleTab({ lib, save, open, setOpen, fail, translations, manage, goLive }: Props & {
  goLive: (o: Open) => void
  translations: TranslationInfo[]
  manage: () => void
}) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<(BibleHit & { to?: number })[] | null>(null)
  const [history, setHistory] = useState(false)
  /** Книгу вибрано: замість книг видно її розділи */
  const [inBook, setInBook] = useState(false)
  const [count, setCount] = useState(0)
  const translation = lib.settings.translation
  const ref = parseRef(query)
  const at = open?.kind === 'bible' ? open : null
  useEffect(() => {
    if (!inBook || !at) return
    let alive = true
    window.svitlo.chapters(at.translation, at.book).then((n) => alive && setCount(n), fail)
    return () => {
      alive = false
    }
  }, [inBook, at?.book, at?.translation])
  const [ai, setAi] = useState(false)
  /** Пошук за змістом: '' не питали, busy шукає, none нічого, інакше причина помилки */
  const [meaning, setMeaning] = useState('')
  useEffect(() => void window.svitlo.aiState().then((s) => setAi(s.hasKey && lib.settings.aiSearch)), [lib.settings, query === ''])
  const asked = useRef('')
  asked.current = `${translation}:${query}`
  const byMeaning = (): void => {
    const mine = asked.current
    setMeaning('busy')
    window.svitlo.aiFind(translation, query).then(
      (l) => {
        if (asked.current !== mine) return
        setMeaning(l.length ? '' : 'none')
        if (l.length) setHits(l.map((h) => ({ ...h, verse: h.from })))
      },
      (e: Error) => asked.current === mine && setMeaning(e.message.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, ''))
    )
  }

  useEffect(() => {
    setHits(null)
    setMeaning('')
    if (ref || query.trim().length < 3) return
    let alive = true
    const t = setTimeout(() => {
      window.svitlo.searchBible(translation, query).then((h) => alive && setHits(h), fail)
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [query, translation])

  const go = (book: number, chapter: number, from: number | null = null, to: number | null = null, tr = translation): void =>
    setOpen({ kind: 'bible', translation: tr, book, chapter, from, to, together: !!from && !!to && to > from })
  /** Enter відкриває місце, другий Enter на тому самому запиті показує його залі. */
  const opened = useRef('')
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    const first = hits?.[0]
    const target = ref ?? (first && { book: first.book, chapter: first.chapter, from: first.verse, to: first.to ?? first.verse })
    if (!target) return
    const o: Open = {
      kind: 'bible', translation: ref ? translation : first!.translation, book: target.book, chapter: target.chapter, from: target.from, to: target.to,
      together: !!target.from && !!target.to && target.to > target.from
    }
    if (opened.current === query && target.from) return goLive(o)
    opened.current = query
    setOpen(o)
  }
  return (
    <>
      <form onSubmit={submit}>
        <input type="search" placeholder={t('library.john316OrWords')} aria-label={t('library.searchTheBible')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </form>
      {ref && (
        <button className="suggest" onClick={() => go(ref.book, ref.chapter, ref.from, ref.to)}>{t('library.open', { p0: formatRef(ref.book, ref.chapter, ref.from, ref.to) })}</button>
      )}
      {ai && !ref && query.trim().length > 5 && (
        <button className="suggest" disabled={meaning === 'busy'} onClick={byMeaning}><Sparkles size={16} />{t(meaning === 'busy' ? 'ai.working' : 'ai.find')}</button>
      )}
      {meaning && meaning !== 'busy' && <p role="status" className="hint">{meaning === 'none' ? t('ai.foundNone') : meaning}</p>}
      <div className="tools">
        <select
          aria-label={t('library.translation')}
          value={translation}
          onChange={(e) => {
            save({ settings: { ...lib.settings, translation: e.target.value } })
            if (at) setOpen({ ...at, translation: e.target.value })
          }}
        >
          {translations.map((t) => <option key={t.id} value={t.id}>{optionName(t)}</option>)}
        </select>
        <button className="icon" aria-label={t('library.manageTranslations')} title={t('library.manageTranslations')} onClick={manage}><Library2 size={16} /></button>
      </div>
      <select
        aria-label={t('library.secondTranslation')}
        value={lib.settings.secondTranslation ?? ''}
        onChange={(e) => save({ settings: { ...lib.settings, secondTranslation: e.target.value || null } })}
      >
        <option value="">{t('library.noSecondTranslation')}</option>
        {translations.filter((t) => t.id !== translation).map((t) => <option key={t.id} value={t.id}>+ {optionName(t)}</option>)}
      </select>
      <Segmented label={t('library.view')} value={history ? 'history' : 'books'} onChange={(v) => { setHistory(v === 'history'); setInBook(false) }} options={[['books', t('library.books')], ['history', t('library.showHistory')]]} />
      {hits ? (
        <>
          {hits.length === 0 && <Empty title={t('library.nothingFound')}><p>{t('library.tryAnotherWordOrThe')}</p></Empty>}
          {hits.length > 0 && <p className="hint">{t('search.enterAgain')}</p>}
          <ul className="list">
            {hits.map((h) => (
              <li key={`${h.translation}:${h.book}:${h.chapter}:${h.verse}`}>
                <button className="row" onClick={() => go(h.book, h.chapter, h.verse, h.to ?? h.verse, h.translation)}>
                  <b>{formatRef(h.book, h.chapter, h.verse, h.to)} · {h.short}</b>
                  <small className="wrap">{h.text}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : history ? (
        lib.history.length ? (
          <ul className="list">
            {lib.history.map((h) => (
              <li key={h.id}>
                <button className="row" onClick={() => setOpen(h.open)}>
                  <b>{h.title}</b>
                  <small>{new Date(h.at).toLocaleString(getLang(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title={t('library.nothingHasBeenShownYet')} />
        )
      ) : inBook && at ? (
        <>
          <div className="tools book-head">
            <button onClick={() => setInBook(false)}><ChevronLeft size={16} />{t('library.books')}</button>
            <b>{bookName(at.book)}</b>
          </div>
          <div className="books" key={at.book}>
            {Array.from({ length: count }, (_, i) => (
              <button key={i} aria-label={t('library.chapter', { p0: bookName(at.book), p1: i + 1 })} aria-pressed={at.chapter === i + 1} onClick={() => go(at.book, i + 1)}>{i + 1}</button>
            ))}
          </div>
        </>
      ) : (
        <div className="books">
          {BOOKS.map((b, i) => (
            <button key={b.name} title={bookName(i)} aria-label={bookName(i)} aria-pressed={at?.book === i} className={i === 39 ? 'nt' : ''} onClick={() => { go(i, 1); setInBook(true) }}>
              {bookShort(i)}
            </button>
          ))}
        </div>
      )}
      {at && !hits && (
        <div className="chapter">
          <button className="icon" aria-label={t('library.previousChapter')} disabled={at.chapter <= 1} onClick={() => go(at.book, at.chapter - 1)}><ChevronLeft size={18} /></button>
          <span>{t('library.chapter', { p0: bookName(at.book), p1: at.chapter })}</span>
          <button className="icon" aria-label={t('library.nextChapter')} disabled={inBook && at.chapter >= count} onClick={() => go(at.book, at.chapter + 1)}><ChevronRight size={18} /></button>
        </div>
      )}
    </>
  )
}

export function DecksTab({ lib, open, setOpen, edit, addPictures }: Props & { edit: (d: CustomDeck | null) => void; addPictures: () => void }) {
  return (
    <>
      <div className="tools"><button onClick={() => edit(null)}><Plus size={16} />{t('library.newSlides')}</button><button onClick={addPictures}><ImagePlus size={16} />{t('image.add')}</button></div>
      {lib.decks.length === 0 && <Empty title={t('library.noCustomSlidesYet')}><p>{t('library.createSlidesWithTextPhotos')}</p></Empty>}
      <ul className="list">
        {lib.decks.map((d) => (
          <li key={d.id} className={open?.kind === 'deck' && open.deckId === d.id ? 'selected' : ''}>
            <button className="row" onClick={() => setOpen({ kind: 'deck', deckId: d.id })} onDoubleClick={() => edit(d)}>
              <b>{d.title}</b>
              <small>{t('library.slides', { p0: d.slides.length })}</small>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

export function MediaTab({ lib, save, open, setOpen, fail }: Props) {
  const add = async (): Promise<void> => {
    try {
      const items = await window.svitlo.importMedia()
      if (!items.length) return
      save({ media: [...lib.media, ...items] })
      setOpen({ kind: 'media', mediaId: items[0].id })
    } catch (e) {
      fail(e)
    }
  }
  return (
    <>
      <div className="tools">
        <button onClick={() => void add()}><FileUp size={16} />{t('library.addFiles')}</button>
      </div>
      {lib.media.length === 0 && (
        <Empty title={t('library.noFilesYet')}><p>{t('library.addImagesOrVideosShow')}</p></Empty>
      )}
      <ul className="media">
        {lib.media.map((m) => (
          <li key={m.id}>
            <button aria-pressed={open?.kind === 'media' && open.mediaId === m.id} onClick={() => setOpen({ kind: 'media', mediaId: m.id })}>
              {m.kind === 'image' ? <img src={mediaUrl(m.file)} alt="" /> : <video src={mediaUrl(m.file)} preload="metadata" muted />}
              <span>{m.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
