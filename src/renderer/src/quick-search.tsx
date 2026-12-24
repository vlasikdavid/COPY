import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { formatRef, parseRef } from '../../shared/bible'
import { t } from '../../shared/i18n'
import { searchSongs } from '../../shared/search'
import type { BibleHit, Song } from '../../shared/types'
import type { Open } from './deck'
import { Empty, Modal } from './ui'

interface Row {
  key: string
  title: string
  detail: string
  open: Open
  line?: string
}

export function QuickSearch({ songs, translation, onPick, onClose, fail }: {
  songs: Song[]
  translation: string
  onPick: (open: Open, live: boolean, line?: string) => void
  onClose: () => void
  fail: (e: unknown) => void
}) {
  const [query, setQuery] = useState('')
  const [verses, setVerses] = useState<BibleHit[]>([])
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const ref = useMemo(() => parseRef(query), [query])

  useEffect(() => {
    setAt(0)
    if (ref || query.trim().length < 3) return setVerses([])
    let alive = true
    const timer = setTimeout(() => {
      window.svitlo.searchBible(translation, query).then((h) => alive && setVerses(h.slice(0, 40)), fail)
    }, 80)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, translation])

  const rows = useMemo<Row[]>(() => {
    if (!query.trim()) return []
    return [
      ...(ref
        ? [{
            key: 'ref', title: formatRef(ref.book, ref.chapter, ref.from, ref.to), detail: t('search.reference'),
            open: { kind: 'bible' as const, translation, ...ref, together: !!ref.from && !!ref.to && ref.to > ref.from }
          }]
        : []),
      ...searchSongs(songs, query, 25).map(({ song, line }) => ({
        key: song.id, title: `${song.number ? `${song.number}. ` : ''}${song.title}`, detail: line || song.book || song.author, line,
        open: { kind: 'song' as const, songId: song.id }
      })),
      ...verses.map((h) => ({
        key: `${h.translation}:${h.book}:${h.chapter}:${h.verse}`, title: `${formatRef(h.book, h.chapter, h.verse)} · ${h.short}`, detail: h.text,
        open: { kind: 'bible' as const, translation: h.translation, book: h.book, chapter: h.chapter, from: h.verse, to: h.verse }
      }))
    ]
  }, [query, ref, songs, verses, translation])
  const selected = Math.min(at, rows.length - 1)

  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setAt(Math.max(0, Math.min(rows.length - 1, selected + (e.key === 'ArrowDown' ? 1 : -1))))
    } else if (e.key === 'Enter' && rows[selected]) {
      e.preventDefault()
      onPick(rows[selected].open, e.shiftKey, rows[selected].line)
    }
  }
  return (
    <Modal wide title={t('search.title')} onClose={onClose}>
      <input
        autoFocus type="search" role="combobox" aria-expanded={rows.length > 0} aria-controls="search-results" aria-activedescendant={rows[selected] && `result-${selected}`}
        aria-label={t('search.title')} placeholder={t('search.placeholder')} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys}
      />
      {query.trim() && rows.length === 0 && <Empty title={t('library.nothingFound')} />}
      <ul className="search-results" id="search-results" role="listbox" ref={list}>
        {rows.map((r, i) => (
          <li key={r.key} id={`result-${i}`} role="option" aria-selected={i === selected} onClick={(e) => onPick(r.open, e.shiftKey, r.line)}>
            <b>{r.title}</b>
            <small>{r.detail}</small>
          </li>
        ))}
      </ul>
      <p className="hint">{t('search.hint')}</p>
    </Modal>
  )
}
