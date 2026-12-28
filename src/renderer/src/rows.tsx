import { useEffect, useRef, useState } from 'react'
import { t } from '../../shared/i18n'
import { normalize } from '../../shared/text'
import type { Slide } from '../../shared/types'
import type { DeckSlide } from './deck'

const words = (s: Slide): string => (s.type === 'text' ? s.text : s.type === 'media' ? s.name : s.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join(' '))

/** Розділ або пісня списком рядків, як у каталозі: більше тексту на екрані. */
export function Rows({ slides, live, cursor, inRange, onPick, onShow, onExtend }: {
  slides: DeckSlide[]
  live: string | null
  cursor: string | null
  inRange: (s: DeckSlide) => boolean
  onPick: (i: number) => void
  onShow: (i: number) => void
  onExtend: (s: DeckSlide) => void
}) {
  const [query, setQuery] = useState('')
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    list.current?.querySelector(`[data-key="${CSS.escape(cursor ?? '')}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  const find = (q: string): number => {
    const n = normalize(q)
    if (!n) return -1
    if (/^\d+$/.test(n)) return slides.findIndex((s, i) => (s.verses ? s.verses[0] <= Number(n) && s.verses[1] >= Number(n) : i + 1 === Number(n)))
    return slides.findIndex((s) => ` ${normalize(words(s.slide))}`.includes(` ${n}`))
  }
  const type = (q: string): void => {
    setQuery(q)
    const i = find(q)
    if (i >= 0) onPick(i)
  }
  return (
    <>
      <input
        type="search" className="row-filter" aria-label={t('main.rowFilter')} placeholder={t('main.rowFilter')} value={query} onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          const i = find(query)
          if (i >= 0) onShow(i)
        }}
      />
      <ol className="rows" ref={list}>
        {slides.map((s, i) => (
          <li key={s.key}>
            <button
              data-key={s.key}
              className={`slide-row ${live === s.key ? 'live' : ''} ${cursor === s.key ? 'cursor' : ''} ${inRange(s) ? 'in-range' : ''}`}
              aria-label={t('main.show', { p0: s.label || String(i + 1) })}
              aria-current={live === s.key}
              onClick={(e) => (e.shiftKey && s.verses ? onExtend(s) : onPick(i))}
              onDoubleClick={() => onShow(i)}
            >
              <b>{s.label || i + 1}</b>
              <span>{words(s.slide).replace(/\n/g, ' / ')}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}
