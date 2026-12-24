import { getLang, t } from '../../shared/i18n'
import { ChevronLeft, ChevronRight, FileUp, LibraryBig as Library2, Plus, StickyNote, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BOOKS, bookName, bookShort, formatRef, parseRef } from '../../shared/bible'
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

/** Більше рядків список показує помітно повільніше */
const LIMIT = 200

const kinds = () => ({ song: t('library.song'), bible: t('main.bible'), media: t('main.media'), text: t('library.text'), deck: t('main.slides') })

const optionName = (x: TranslationInfo): string => (getLang() === 'en' ? x.nameEn : x.name)

export function PlanTab({ lib, save, setOpen, planId, editText }: Props & {
  planId: string | null
  editText: (item: Extract<PlanItem, { kind: 'text' }> | null) => void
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
        {lib.plan.length > 0 && (
          <button
            className="quiet end"
            onClick={async () => (await window.svitlo.confirm(t('library.removeEverythingFromThePlan'), t('main.clear'))) && save({ plan: [] })}
          >
            {t('library.emptyThePlan')}
          </button>
        )}
      </div>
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
              onDoubleClick={() => item.kind === 'text' && editText(item)}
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

export function SongsTab({ lib, open, setOpen, editSong, importFrom }: Props & { editSong: (s: Song | null) => void; importFrom: ImportFrom }) {
  const [query, setQuery] = useState('')
  const [book, setBook] = useState('')
  const all = useMemo(
    () =>
      [...lib.songs]
        .sort((a, b) => order.compare(a.book ?? '', b.book ?? '') || order.compare(a.number ?? '', b.number ?? '') || order.compare(a.title, b.title))
        .map((song) => ({ song, title: normalize(song.title), all: normalize(`${song.title} ${song.author} ${song.text}`) })),
    [lib.songs]
  )
  const index = useMemo(() => (book ? all.filter((s) => s.song.book === book) : all), [all, book])
  const books = useMemo(() => [...new Set(lib.songs.map((s) => s.book).filter((b) => b !== undefined))].sort(order.compare), [lib.songs])
  const q = normalize(query)
  // Спершу номер пісні, далі назва, далі слова.
  const rank = (s: (typeof index)[number]): number => (s.song.number === q ? 0 : s.title.startsWith(q) ? 1 : s.title.includes(q) ? 2 : 3)
  const found = q ? index.filter((s) => s.song.number === q || s.all.includes(q)).sort((a, b) => rank(a) - rank(b)) : index
  return (
    <>
      <input type="search" placeholder={t('library.searchSongsOrLyrics')} aria-label={t('library.searchSongs')} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="tools">
        <button onClick={() => editSong(null)}><Plus size={16} />{t('library.newSong')}</button>
        <button className="quiet end" title={t('library.visiobibleVbmSongbooksAZip')} onClick={() => importFrom('songs')}><FileUp size={16} />{t('library.import')}</button>
      </div>
      {books.length > 0 && (
        <select aria-label={t('library.songbook')} value={book} onChange={(e) => setBook(e.target.value)}>
          <option value="">{t('library.allSongbooks')}</option>
          {books.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      )}
      {found.length === 0 && <Empty title={q ? t('library.nothingFound') : t('library.noSongsYet')} />}
      <ul className="list">
        {found.slice(0, LIMIT).map(({ song }) => (
          <li key={song.id} className={open?.kind === 'song' && open.songId === song.id ? 'selected' : ''}>
            <button className="row" onClick={() => setOpen({ kind: 'song', songId: song.id })} onDoubleClick={() => editSong(song)}>
              <b>{song.number && <span className="num">{song.number}</span>}{song.title}</b>
              <small>{[song.author, !book && song.book].filter(Boolean).join(', ')}</small>
            </button>
          </li>
        ))}
        {found.length > LIMIT && <li className="hint more">{t('library.showingOfTypeANumber', { p0: LIMIT, p1: found.length })}</li>}
      </ul>
    </>
  )
}

export function BibleTab({ lib, save, open, setOpen, fail, translations, manage }: Props & {
  translations: TranslationInfo[]
  manage: () => void
}) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<BibleHit[] | null>(null)
  const [history, setHistory] = useState(false)
  const translation = lib.settings.translation
  const ref = parseRef(query)
  const at = open?.kind === 'bible' ? open : null

  useEffect(() => {
    setHits(null)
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

  const go = (book: number, chapter: number, from: number | null = null, to: number | null = null): void =>
    setOpen({ kind: 'bible', translation, book, chapter, from, to, together: !!from && !!to && to > from })
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); if (ref) go(ref.book, ref.chapter, ref.from, ref.to) }}>
        <input type="search" placeholder={t('library.john316OrWords')} aria-label={t('library.searchTheBible')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </form>
      {ref && (
        <button className="suggest" onClick={() => go(ref.book, ref.chapter, ref.from, ref.to)}>{t('library.open', { p0: formatRef(ref.book, ref.chapter, ref.from, ref.to) })}</button>
      )}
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
      <Segmented label={t('library.view')} value={history ? 'history' : 'books'} onChange={(v) => setHistory(v === 'history')} options={[['books', t('library.books')], ['history', t('library.showHistory')]]} />
      {hits ? (
        <>
          {hits.length === 0 && <Empty title={t('library.nothingFound')}><p>{t('library.tryAnotherWordOrThe')}</p></Empty>}
          <ul className="list">
            {hits.map((h) => (
              <li key={`${h.book}:${h.chapter}:${h.verse}`}>
                <button className="row" onClick={() => go(h.book, h.chapter, h.verse, h.verse)}>
                  <b>{formatRef(h.book, h.chapter, h.verse)}</b>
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
      ) : (
        <div className="books">
          {BOOKS.map((b, i) => (
            <button key={b.name} title={bookName(i)} aria-label={bookName(i)} aria-pressed={at?.book === i} className={i === 39 ? 'nt' : ''} onClick={() => go(i, 1)}>
              {bookShort(i)}
            </button>
          ))}
        </div>
      )}
      {at && !hits && (
        <div className="chapter">
          <button className="icon" aria-label={t('library.previousChapter')} disabled={at.chapter <= 1} onClick={() => go(at.book, at.chapter - 1)}><ChevronLeft size={18} /></button>
          <span>{t('library.chapter', { p0: bookName(at.book), p1: at.chapter })}</span>
          <button className="icon" aria-label={t('library.nextChapter')} onClick={() => go(at.book, at.chapter + 1)}><ChevronRight size={18} /></button>
        </div>
      )}
    </>
  )
}

export function DecksTab({ lib, open, setOpen, edit }: Props & { edit: (d: CustomDeck | null) => void }) {
  return (
    <>
      <div className="tools"><button onClick={() => edit(null)}><Plus size={16} />{t('library.newSlides')}</button></div>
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
