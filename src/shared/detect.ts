/** Скільки останніх слів порівнюємо з віршами. Довше вікно надійніше, коротке ловить початок вірша посеред фрази. */
export const QUOTE_WINDOWS = [12, 9, 6] as const
/** Коротші фрази є майже в кожному розділі. */
export const QUOTE_MIN_WORDS = 4
/** Частка ваги слів вікна, яка має збігтися в тому самому порядку. Ключ: найменша довжина вікна. */
export const QUOTE_THRESHOLDS: readonly (readonly [words: number, share: number])[] = [[12, 0.62], [9, 0.7], [6, 0.82], [4, 0.95]]
/** Найменша сумарна вага збігу: відсіює «і сказав він їм», де всі слова часті. */
export const QUOTE_MIN_WEIGHT = 17
export const QUOTE_PER_TRANSLATION = 3
/** Той самий вірш не пропонується повторно протягом цього часу. */
export const REPEAT_MS = 60_000

export const quoteThreshold = (words: number): number => QUOTE_THRESHOLDS.find(([n]) => words >= n)?.[1] ?? 1
