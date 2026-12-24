/** Мова тексту за характерними літерами. Назвам файлів не довіряємо. */
export type Lang = 'uk' | 'ru' | 'be' | 'bg' | 'ky' | 'pl' | 'de' | 'en' | 'other'

export function detectLanguage(text: string): Lang {
  const s = text.slice(0, 200_000).toLowerCase()
  const count = (re: RegExp): number => s.match(re)?.length ?? 0
  const cyrillic = count(/\p{Script=Cyrillic}/gu)
  const latin = count(/\p{Script=Latin}/gu)
  if (cyrillic + latin < 20) return 'other'
  if (cyrillic > latin) {
    const share = (re: RegExp): number => count(re) / cyrillic
    if (share(/[ңөү]/g) > 0.004) return 'ky'
    if (share(/ў/g) > 0.003) return 'be'
    const y = share(/ы/g)
    if (share(/[іїєґ]/g) > 0.02 && y < 0.006) return 'uk'
    if (y > 0.004) return 'ru'
    return share(/[ъщ]/g) > 0.01 ? 'bg' : 'other'
  }
  const share = (re: RegExp): number => count(re) / latin
  if (share(/[ąćęłńśźż]/g) > 0.015) return 'pl'
  if (share(/[äöüß]/g) > 0.005) return 'de'
  return count(/\b(the|and|of|my|you|lord)\b/g) / s.split(/\s+/).length > 0.06 ? 'en' : 'other'
}
