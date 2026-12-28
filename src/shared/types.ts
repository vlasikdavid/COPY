import type { KeyMap, KeyTarget } from './keys'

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

/** ready: вільний переклад; licensed: захищений, потрібен дозвіл правовласника; unknown: статус невідомий */
export type License = 'ready' | 'licensed' | 'unknown'

export interface BibleStats {
  books: number
  chapters: number
  verses: number
  /** Менше ніж 66 книг */
  partial: boolean
}

export interface ScannedBook {
  id: string
  file: string
  name: string
  lang: string
  count: number
  wanted: boolean
}

export interface ScannedBible extends BibleStats {
  id: string
  file: string
  name: string
  nameEn: string
  lang: string
  license: License
  wanted: boolean
  /** Такий переклад уже є: імпорт його оновить */
  exists: boolean
}

/** Що знайшлося у вибраних файлах. Нічого ще не записано. */
export interface ImportScan {
  books: ScannedBook[]
  bibles: ScannedBible[]
  failed: string[]
}

export interface ImportResult {
  songs: Song[]
  added: number
  duplicates: number
  translations: TranslationInfo[]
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
  /** Шрифт комп'ютера замість вбудованого */
  family?: string
  /** 100..900; без нього діє bold */
  weight?: number
  /** Тінь, 0..1 */
  shadow?: number
  align: 'left' | 'center'
  position: 'top' | 'center' | 'bottom'
}

/** Елемент власного слайда. Координати й розміри у відсотках від слайда. */
export type SlideElement = { id: string; x: number; y: number; w: number; h: number; opacity: number } & (
  | {
      type: 'text'
      text: string
      color: string
      /** 0: найбільший, що вміщається */
      size: number
      font: 'sans' | 'serif'
      bold: boolean
      italic: boolean
      align: 'left' | 'center' | 'right'
      valign: 'top' | 'center' | 'bottom'
      /** Колір підкладки або порожній рядок */
      fill: string
    }
  | { type: 'image'; mediaId: string; fit: 'contain' | 'cover' }
  | { type: 'shape'; shape: 'rect' | 'round' | 'ellipse'; color: string }
)

export interface CustomSlide {
  id: string
  background: Background
  elements: SlideElement[]
}

export interface CustomDeck {
  id: string
  title: string
  slides: CustomSlide[]
}

export type BibleOpen = {
  kind: 'bible'
  translation: string
  book: number
  chapter: number
  from: number | null
  to: number | null
  /** Вибрані вірші разом на слайді */
  together?: boolean
}

export interface HistoryItem {
  id: string
  title: string
  at: number
  open: BibleOpen | { kind: 'song'; songId: string } | { kind: 'deck'; deckId: string }
}

export type PlanItem =
  | { id: string; kind: 'song'; songId: string }
  | { id: string; kind: 'bible'; translation: string; book: number; chapter: number; from: number; to: number; together?: boolean }
  | { id: string; kind: 'deck'; deckId: string }
  | { id: string; kind: 'timer'; minutes: number }
  | { id: string; kind: 'media'; mediaId: string }
  | { id: string; kind: 'text'; title: string; text: string }

export type Transition = 'cut' | 'fade' | 'slide' | 'up' | 'zoom' | 'zoomOut' | 'blur' | 'wipe'
export type OutputRole = 'main' | 'stage'

export interface SavedOutput {
  displayId: number
  label: string
  role: OutputRole
}

export interface Settings {
  /** Мова інтерфейсу */
  lang: 'uk' | 'en'
  transition: Transition
  transitionMs: number
  songThemeId: string
  bibleThemeId: string
  /** Тема, фон якої видно, коли на екрані немає тексту. null: лишається фон останнього слайда */
  idleThemeId: string | null
  translation: string
  safeMode: boolean
  outputs: SavedOutput[]
  /** Другий переклад на тому самому слайді */
  secondTranslation: string | null
  secondLayout: 'rows' | 'columns'
  /** Довші куплети діляться на кілька слайдів; 0: не ділити */
  maxLines: number
  /** Скільки знаків Біблії вміщати на слайд */
  maxChars: number
  /** Слухання проповіді */
  speechMode: 'off' | 'suggest' | 'auto'
  /** cloud: Deepgram; local: Vosk на цьому комп'ютері */
  speechEngine: 'cloud' | 'local'
  speechModel: SpeechModel
  speechDevice: string
  /** Назва входу для показу в статусі */
  speechDeviceName: string
  /** Зводити всі канали мікшера, а не лише перші два */
  allChannels: boolean
  recordFolder: string
  speechNoise: boolean
  quoteSuggest: boolean
  songSuggest: boolean
  /** Майстер імпорту перекладів уже показано */
  wizardDone: boolean
  /** Не пропонувати вірші, доки на екрані пісня */
  holdDuringSong: boolean
  /** Титри для OBS на http://localhost:порт */
  obs: boolean
  obsPort: number
  /** Призначені клавіші; дії, яких тут немає, мають типові */
  keys: KeyMap
  /** Клавіші для конкретних тем, пісень, повідомлень тощо */
  targets: KeyTarget[]
  /** Клік лише вибирає слайд для перегляду */
  previewFirst: boolean
  viewBible: 'slides' | 'rows'
  viewSongs: 'slides' | 'rows'
  /** Цифри 1–9 показують слайд із цим номером */
  digits: boolean
  /** Масштаб пульта */
  uiScale: number
  /** Ширина мініатюри слайда в пікселях */
  thumbSize: number
  /** Вмикати минулі екрани під час запуску */
  restoreOutputs: boolean
  layout: SlideLayout
  stage: StageOptions
  showReference: boolean
  showTranslation: boolean
  verseNumbers: boolean
  /** Назва й автор на першому слайді пісні */
  songCredits: boolean
  /** Приховані переклади: файли лишаються, у списках їх немає */
  hiddenTranslations: string[]
  speechGain: number
  /** Поріг певності для показу без підтвердження */
  speechConfidence: number
  voiceCommands: boolean
  savedAlerts: Alert[]
}

export interface SlideLayout {
  /** Поля, % ширини */
  margin: number
  /** Найбільший шрифт, % висоти */
  maxSize: number
  lineHeight: number
  /** Для всіх тем разом. Порожнє або відсутнє: як у темі */
  family?: string
  weight?: number
  shadow?: number
}

export interface StageOptions {
  clock: boolean
  timer: boolean
  next: boolean
}

export interface Library {
  songs: Song[]
  media: MediaItem[]
  themes: Theme[]
  plan: PlanItem[]
  decks: CustomDeck[]
  history: HistoryItem[]
  settings: Settings
}

/** Тема з уже знайденим файлом фону: вікно виводу не читає бібліотеку. */
export interface ResolvedTheme extends Omit<Theme, 'background'> {
  background: Exclude<Background, { kind: 'media' }> | { kind: 'media'; file: string; mediaKind: 'image' | 'video' }
}

export type ResolvedBackground = ResolvedTheme['background']

export interface Backdrop {
  background: ResolvedBackground
  dim: number
}

export type ResolvedElement =
  | Extract<SlideElement, { type: 'text' | 'shape' }>
  | (Omit<Extract<SlideElement, { type: 'image' }>, 'mediaId'> & { file: string; mediaKind: 'image' | 'video' })

export type Slide =
  | {
      type: 'text'
      text: string
      footer: string
      theme: ResolvedTheme
      second?: { text: string; footer: string; layout: 'rows' | 'columns' }
    }
  | { type: 'canvas'; background: ResolvedBackground; elements: ResolvedElement[] }
  | { type: 'media'; file: string; mediaKind: 'image' | 'video'; name: string }

export interface Alert {
  text: string
  style: 'bar' | 'card' | 'pill'
  position: 'top' | 'middle' | 'bottom'
  scroll: boolean
  textColor: string
  background: string
  /** 0: показувати, доки оператор не прибере */
  seconds: number
  /** Для картки: де стоїть по горизонталі */
  align?: 'left' | 'center' | 'right'
  /** Висота шрифту, % екрана */
  size?: number
  opacity?: number
  /** Швидкість рухомого рядка */
  speed?: number
  target?: 'all' | 'main' | 'stage'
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
  /** Фон, який лишається на екрані, коли тексту немає */
  backdrop: Backdrop | null
  next: Slide | null
  /** Чорний екран у залі */
  black: boolean
  /** Чорні всі екрани, разом зі сценою */
  blackout: boolean
  alert: Alert | null
  timer: Timer
  transition: Transition
  transitionMs: number
  layout: SlideLayout
  stage: StageOptions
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

export interface TranslationInfo extends BibleStats {
  /** Ключ із каталогу або порожній рядок */
  key: string
  id: string
  short: string
  name: string
  nameEn: string
  license: License
  lang: string
  custom: boolean
}

export interface BibleFile {
  id: string
  short: string
  name: string
  lang: string
  /** Назва теки або файлу, звідки імпортовано */
  source?: string
  /** книга → розділ → вірш; порожній рядок означає, що вірша в перекладі немає */
  books: string[][][]
}

export interface BibleHit {
  translation: string
  /** Коротка назва перекладу */
  short: string
  book: number
  chapter: number
  verse: number
  text: string
}

/** Вірш або кілька віршів поспіль, схожі на почуту цитату */
export interface QuoteMatch {
  translation: string
  short: string
  book: number
  chapter: number
  from: number
  to: number
  text: string
  /** Усі переклади, де знайдено це місце, від найкращого збігу */
  found: string[]
  score: number
}

/** Пісня, слова якої почуто. section: номер частини, як у parseSong */
export interface SongMatch {
  songId: string
  section: number
  score: number
}

export type SpeechModel = 'nano' | 'small'

export interface SpeechEvent {
  status: 'off' | 'connecting' | 'listening' | 'reconnecting' | 'error'
  message?: string
  text?: string
  final?: boolean
}

export type PickedPresentation =
  | { kind: 'text'; name: string; slides: string[] }
  /** Текст PDF дістає вікно: там працює PDF.js */
  | { kind: 'pdf'; name: string; data: Uint8Array }
  | { kind: 'images'; name: string; media: MediaItem[] }

export interface SvitloApi {
  loadLibrary(): Promise<Library>
  saveLibrary(patch: Partial<Library>): Promise<void>
  /** songs і bible: вибір файлів; folder: тека з модулями VisioBible */
  scanModules(source: 'songs' | 'bible' | 'folder'): Promise<ImportScan | null>
  /** Записує вибране на диск. Помилка запису відхиляє Promise. */
  commitImport(ids: string[]): Promise<ImportResult>
  /** Повідомлення про міграцію та відновлення даних під час запуску */
  notices(): Promise<string[]>
  importMedia(): Promise<MediaItem[]>
  deleteMedia(file: string): Promise<void>
  translations(): Promise<TranslationInfo[]>
  removeTranslation(id: string): Promise<void>
  chapter(translation: string, book: number, chapter: number): Promise<string[]>
  /** Пошук за словами в усіх перекладах; вірші вибраного перекладу йдуть першими */
  searchBible(translation: string, query: string): Promise<BibleHit[]>
  /** Ті самі вірші в іншому перекладі, узгоджені за нумерацією */
  parallel(translation: string, second: string, book: number, chapter: number): Promise<{ text: string; chapter: number; verse: number }[]>
  /** Вірші, які цитують, не називаючи місця. Шукає в усіх перекладах; fresh: скільки слів у кінці text нові */
  findQuotes(translation: string, text: string, fresh: number, near?: { book: number; chapter: number | null }): Promise<QuoteMatch[]>
  /** Переклад, у якому ці вірші найближчі до почутого тексту. null: жоден не ближчий за основний */
  closest(translation: string, book: number, chapter: number, from: number, to: number, text: string): Promise<string | null>
  findSongs(text: string, fresh: number): Promise<SongMatch[]>
  hasSpeechKey(): Promise<boolean>
  /** Порожній рядок видаляє ключ */
  setSpeechKey(key: string): Promise<{ stored: boolean }>
  startSpeech(): Promise<boolean>
  stopSpeech(): Promise<void>
  speechAudio(pcm: ArrayBuffer): void
  /** Дозвіл macOS на мікрофон; без нього Promise відхиляється з поясненням */
  askMicrophone(): Promise<void>
  speechModels(): Promise<Record<SpeechModel, { installed: boolean; mb: number }>>
  downloadModel(m: SpeechModel): Promise<void>
  cancelModel(): Promise<void>
  /** Архів .zip моделі з диска. false: скасовано */
  installModel(m: SpeechModel): Promise<boolean>
  removeModel(m: SpeechModel): Promise<void>
  onModelProgress(cb: (share: number) => void): () => void
  chooseFolder(): Promise<string | null>
  /** Повертає шлях файлу; null: теку не вибрано */
  startRecording(rate: number, channels: number): Promise<string | null>
  recordingData(pcm: ArrayBuffer): void
  stopRecording(): Promise<{ path: string; seconds: number } | null>
  onRecordingError(cb: (message: string) => void): () => void
  onSpeech(cb: (e: SpeechEvent) => void): () => void
  /** Зберігає пісні, плани, налаштування і власні переклади в один файл. null: скасовано */
  backup(): Promise<string | null>
  /** Текстовий файл через системне вікно. false/null: скасовано */
  saveText(name: string, text: string): Promise<boolean>
  openText(): Promise<string | null>
  /** PPTX, PDF або картинки слайдів */
  pickPresentation(): Promise<PickedPresentation | null>
  /** Замінює дані вмістом копії. Поточні спершу зберігає в теку backups */
  restore(): Promise<Library | null>
  openDataFolder(): Promise<void>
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
