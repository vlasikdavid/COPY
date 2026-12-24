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
  { key: 'turkoniak2020', match: /ubt2020|(турконяк|turkon).*2020/i, uk: 'Турконяк 2020 (УБТ)', en: 'Turkoniak 2020 (UBS)', lang: 'uk', license: 'licensed' },
  { key: 'turkoniak', match: /ua_turkon|турконяк/i, uk: 'Турконяк', en: 'Turkoniak', lang: 'uk', license: 'licensed' },
  { key: 'kulish', match: /ua_kulish|куліш/i, uk: 'Куліш', en: 'Kulish', lang: 'uk', license: 'ready' },
  { key: 'khomenko', match: /ua_[hk]+omenko|хоменк/i, uk: 'Хоменко', en: 'Khomenko', lang: 'uk', license: 'licensed' },
  { key: 'hyzha', match: /ua_gy?i?zha|гиж[аи]/i, uk: 'Гижа', en: 'Hyzha', lang: 'uk', license: 'licensed' },
  { key: 'derkach', match: /ua_derka|деркач/i, uk: 'Деркач', en: 'Derkach', lang: 'uk', license: 'licensed' },
  { key: 'cuv', match: /cuv.?'?.?23|сучасн\S* переклад|\bкув\b/i, uk: 'Сучасний переклад (CUV)', en: 'Contemporary Ukrainian Version (CUV)', lang: 'uk', license: 'licensed' },
  { key: 'rst', match: /ru_rst|синодальн/i, uk: 'РСТ, Синодальний', en: 'Russian Synodal (RST)', lang: 'ru', license: 'ready' },
  { key: 'kjv', match: /king james|\bkjv\b/i, uk: 'King James Version', en: 'King James Version', lang: 'en', license: 'ready' }
]

export const inCatalog = (source: string, name: string): CatalogEntry | undefined =>
  CATALOG.find((c) => c.match.test(source)) ?? CATALOG.find((c) => c.match.test(name))
