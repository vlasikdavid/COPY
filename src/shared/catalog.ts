import { normalize } from './text'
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

/** Переклади, які майстер першого запуску чекає в теці VisioBible. */
export const EXPECTED = ['ohienko', 'turkoniak', 'kulish', 'khomenko', 'hyzha', 'cuv', 'synodal', 'rst', 'kjv'] as const

/** Основи назв, за якими проповідник називає переклад: «у Огієнка», «в Турконяка», «за Хоменком». */
const SPOKEN: [string, RegExp][] = [
  ['ohienko', /^огі[єе]н/], ['turkoniak', /^турконяк/], ['kulish', /^куліш/], ['khomenko', /^хоменк/], ['hyzha', /^гиж/], ['derkach', /^деркач/],
  ['cuv', /^(кув|сучасн)/], ['synodal', /^синодальн/], ['kjv', /^(кінг|джеймс)/]
]
/** Слово перед назвою, без якого прізвище може означати просто людину. */
const BEFORE = /^(у|в|за|переклад\p{L}*|перекладі|текст\p{L}*|по)$/u

/** Ключ перекладу, названого у фразі, або null. */
export function spokenTranslation(phrase: string): string | null {
  const words = normalize(phrase).split(' ')
  for (let i = words.length - 1; i > 0; i--) {
    if (!BEFORE.test(words[i - 1])) continue
    // «сучасний» сам по собі не назва: потрібне слово «переклад» поруч.
    if (/^сучасн/.test(words[i]) && !words.slice(Math.max(0, i - 2), i + 2).some((w) => w.startsWith('переклад'))) continue
    const hit = SPOKEN.find(([, re]) => re.test(words[i]))
    if (hit) return hit[0]
  }
  return null
}

export const inCatalog = (source: string, name: string): CatalogEntry | undefined =>
  CATALOG.find((c) => c.match.test(source)) ?? CATALOG.find((c) => c.match.test(name))

/** Усе в каталозі, крім KJV, це переклади, які вибрала церква: під час імпорту вони позначені наперед. */
export const isWanted = (source: string, name: string): boolean => {
  const c = inCatalog(source, name)
  return !!c && c.key !== 'kjv'
}

/** Псалмоспіви, ПВ та інші вибрані церквою збірники, але лише українські: мову визначено за текстом. */
export const isWantedBook = (file: string, name: string, lang: string): boolean => lang === 'uk' && (/псалмосп[иі]в|psalm|примирен|p_s_ua|primirenie/i.test(`${file} ${name}`) || /^(pv|sion)/i.test(file))
