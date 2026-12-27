import type { License } from './types'

export interface CatalogEntry {
  key: string
  /** Збігається з назвою теки модуля або з назвою перекладу */
  match: RegExp
  uk: string
  en: string
  lang: string
  license: License
}

/**
 * Відомі переклади. ready: суспільне надбання; licensed: права належать видавцеві чи спадкоємцям,
 * тож потрібен їхній дозвіл. Переклад, якого тут немає, лишається зі статусом unknown.
 */
export const CATALOG: CatalogEntry[] = [
  { key: 'ohienko', match: /ua_ogien?ko|ог[іи][єе]нк/i, uk: 'Огієнко', en: 'Ohienko', lang: 'uk', license: 'licensed' },
  { key: 'turkoniak2022', match: /ubt2022|(турконяк|turkon).*2022/i, uk: 'Турконяк 2022', en: 'Turkoniak 2022', lang: 'uk', license: 'licensed' },
  { key: 'turkoniak2020', match: /ubt2020|(турконяк|turkon).*2020/i, uk: 'Турконяк 2020 (УБТ)', en: 'Turkoniak 2020 (UBS)', lang: 'uk', license: 'licensed' },
  { key: 'turkoniak', match: /ua_turkon|турконяк/i, uk: 'Турконяк', en: 'Turkoniak', lang: 'uk', license: 'licensed' },
  { key: 'kulish', match: /ua_kulish|куліш/i, uk: 'Куліш', en: 'Kulish', lang: 'uk', license: 'ready' },
  { key: 'khomenko', match: /ua_[hk]+omenko|хоменк/i, uk: 'Хоменко', en: 'Khomenko', lang: 'uk', license: 'licensed' },
  { key: 'hyzha', match: /ua_gy?i?zha|гиж[аи]/i, uk: 'Гижа', en: 'Hyzha', lang: 'uk', license: 'licensed' },
  { key: 'derkach', match: /ua_derka|деркач/i, uk: 'Деркач', en: 'Derkach', lang: 'uk', license: 'licensed' },
  { key: 'modern', match: /сучасною мовою/i, uk: 'Свята Біблія сучасною мовою', en: 'Holy Bible in Modern Ukrainian', lang: 'uk', license: 'licensed' },
  { key: 'cuv', match: /cuv.?'?.?23|сучасн\S* переклад|(^|[^\p{L}])кув([^\p{L}]|$)/iu, uk: 'Сучасний переклад (CUV)', en: 'Contemporary Ukrainian Version (CUV)', lang: 'uk', license: 'licensed' },
  { key: 'kulych', match: /ua_kul[iy]+ch|кул[иі]ч/i, uk: 'Куліч', en: 'Kulich', lang: 'uk', license: 'unknown' },
  { key: 'rst', match: /ru_rst|(^|[^\p{L}])рст([^\p{L}]|$)/iu, uk: 'РСТ', en: 'Russian RST', lang: 'ru', license: 'ready' },
  { key: 'synodal', match: /синодальн|synodal/i, uk: 'Синодальний', en: 'Russian Synodal', lang: 'ru', license: 'ready' },
  { key: 'kjv', match: /king james|\bkjv\b/i, uk: 'King James Version', en: 'King James Version', lang: 'en', license: 'ready' }
]

/**
 * lang: мова самого тексту. Український модуль зі словом «Синодальний» у назві не є російським Синодальним:
 * без цієї перевірки різні переклади отримували однакову назву.
 */
export const inCatalog = (source: string, name: string, lang = 'other'): CatalogEntry | undefined => {
  const list = lang === 'other' ? CATALOG : CATALOG.filter((c) => c.lang === lang)
  return list.find((c) => c.match.test(source)) ?? list.find((c) => c.match.test(name))
}

/** Переклади, про які майстер першого запуску каже, чи їх установлено. */
export const EXPECTED = ['ohienko', 'turkoniak', 'kulish', 'khomenko', 'hyzha', 'cuv', 'synodal', 'rst', 'kjv'].map((k) => CATALOG.find((c) => c.key === k)!)

/** Усе в каталозі, крім KJV, це переклади, які вибрала церква: під час імпорту вони позначені наперед. */
export const isWanted = (source: string, name: string, lang = 'other'): boolean => {
  const c = inCatalog(source, name, lang)
  return !!c && c.key !== 'kjv'
}

/** Пісенники, які вибрала церква. Мову визначено з тексту: російські видання ПВ сюди не потрапляють. */
const BOOKS = /^(psalm|pv|p_s_ua|primirenie|sion)/i
export const isWantedBook = (file: string, name: string, lang: string): boolean => lang === 'uk' && (BOOKS.test(file) || /псалмосп[иі]в/i.test(name))
