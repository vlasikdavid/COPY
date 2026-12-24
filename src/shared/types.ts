export interface Song {
  id: string
  title: string
  author: string
  /** Слайди розділені порожнім рядком; перший рядок блоку може бути міткою: [Куплет 1] */
  text: string
  themeId: string | null
  /** Номер у пісеннику та назва пісенника */
  number?: string
  book?: string
}

export type ImportedSong = Omit<Song, 'id' | 'themeId'>

export interface ImportResult {
  songs: ImportedSong[]
  translations: TranslationInfo[]
  /** Файли, які не вдалося прочитати, з поясненням */
  failed: string[]
}

export interface MediaItem {
  id: string
  name: string
  file: string
  kind: 'image' | 'video'
}

export type Background =
  | { kind: 'color'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  | { kind: 'media'; mediaId: string }

export interface Theme {
  id: string
  name: string
  background: Background
  /** Затемнення фону, 0..0.9 */
  dim: number
  textColor: string
  font: 'sans' | 'serif'
  /** Збільшувати текст на весь слайд. У темах зі старих версій поля немає: вважаємо ввімкненим */
  fill?: boolean
  /** Без fill: висота шрифту у відсотках від висоти екрана */
  size: number
  bold: boolean
  uppercase: boolean
  align: 'left' | 'center'
  position: 'top' | 'center' | 'bottom'
}

export type PlanItem =
  | { id: string; kind: 'song'; songId: string }
  | { id: string; kind: 'bible'; translation: string; book: number; chapter: number; from: number; to: number }
  | { id: string; kind: 'media'; mediaId: string }
  | { id: string; kind: 'text'; title: string; text: string }

export type Transition = 'cut' | 'fade' | 'slide' | 'zoom'
export type OutputRole = 'main' | 'stage'

export interface SavedOutput {
  displayId: number
  label: string
  role: OutputRole
}

export interface Settings {
  transition: Transition
  transitionMs: number
  songThemeId: string
  bibleThemeId: string
  translation: string
  safeMode: boolean
  outputs: SavedOutput[]
}

export interface Library {
  songs: Song[]
  media: MediaItem[]
  themes: Theme[]
  plan: PlanItem[]
  settings: Settings
}

/** Тема з уже знайденим файлом фону: вікно виводу не читає бібліотеку. */
export interface ResolvedTheme extends Omit<Theme, 'background'> {
  background: Exclude<Background, { kind: 'media' }> | { kind: 'media'; file: string; mediaKind: 'image' | 'video' }
}

export type Slide =
  | { type: 'text'; text: string; footer: string; theme: ResolvedTheme }
  | { type: 'media'; file: string; mediaKind: 'image' | 'video'; name: string }

export interface Alert {
  text: string
  style: 'bar' | 'card'
  position: 'top' | 'middle' | 'bottom'
  scroll: boolean
  textColor: string
  background: string
  /** 0: показувати, доки оператор не прибере */
  seconds: number
}

export interface Timer {
  kind: 'countdown' | 'until' | 'elapsed'
  durationMs: number
  /** Для «до часу»: ГГ:ХХ */
  until: string
  overrun: boolean
  onScreen: boolean
  running: boolean
  /** Скільки вже пройшло до останнього запуску */
  accumulatedMs: number
  startedAt: number
  /** Для «до часу»: абсолютний момент, обчислений під час запуску */
  targetAt: number
}

export interface LiveState {
  key: string | null
  slide: Slide | null
  next: Slide | null
  black: boolean
  alert: Alert | null
  timer: Timer
  transition: Transition
  transitionMs: number
}

export interface DisplayInfo {
  id: number
  label: string
  width: number
  height: number
  /** На цьому екрані відкрито вікно оператора */
  operator: boolean
  role: OutputRole | null
}

export interface OutputsState {
  displays: DisplayInfo[]
  windowOpen: boolean
}

export interface TranslationInfo {
  id: string
  short: string
  name: string
  lang: string
  custom: boolean
}

export interface BibleFile {
  id: string
  short: string
  name: string
  lang: string
  /** книга → розділ → вірш; порожній рядок означає, що вірша в перекладі немає */
  books: string[][][]
}

export interface BibleHit {
  book: number
  chapter: number
  verse: number
  text: string
}

export interface SvitloApi {
  loadLibrary(): Promise<Library>
  saveLibrary(patch: Partial<Library>): Promise<void>
  /** songs і bible: вибір файлів; folder: тека з модулями VisioBible */
  importModules(source: 'songs' | 'bible' | 'folder'): Promise<ImportResult | null>
  importMedia(): Promise<MediaItem[]>
  deleteMedia(file: string): Promise<void>
  translations(): Promise<TranslationInfo[]>
  removeTranslation(id: string): Promise<void>
  chapter(translation: string, book: number, chapter: number): Promise<string[]>
  searchBible(translation: string, query: string): Promise<BibleHit[]>
  /** Системне вікно «Так / Скасувати» */
  confirm(message: string, action: string): Promise<boolean>
  getLive(): Promise<LiveState>
  updateLive(patch: Partial<LiveState>): Promise<void>
  onLive(cb: (state: LiveState) => void): () => void
  getOutputs(): Promise<OutputsState>
  setOutput(displayId: number, role: OutputRole | null): Promise<void>
  toggleOutputWindow(): Promise<void>
  onOutputs(cb: (state: OutputsState) => void): () => void
}
