import type { AiQuality, AiState, SongDraft } from './ai'
import type { KeyMap } from './keys'
import type { NumberSpan } from './paging'
import type { StageOptions } from './stage'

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
  /** sans і serif вбудовані; інакше назва шрифту цього комп'ютера */
  font: string
  /** Збільшувати текст на весь слайд. У темах зі старих версій поля немає: вважаємо ввімкненим */
  fill?: boolean
  /** Без fill: висота шрифту у відсотках від висоти екрана */
  size: number
  bold: boolean
  /** Жирність 300–900. Немає: за полем bold */
  weight?: number
  /** Тінь під текстом. Немає або 0: без тіні */
  shadow?: number
  shadowColor?: string
  uppercase: boolean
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
  | { id: string; kind: 'media'; mediaId: string }
  | { id: string; kind: 'text'; title: string; text: string }
  | { id: string; kind: 'timer'; title: string; timer: Pick<Timer, 'kind' | 'durationMs' | 'until'> }

export type Transition = 'cut' | 'fade' | 'slide' | 'up' | 'zoom' | 'zoomOut' | 'blur' | 'wipe'
/** own: екран показує своє, окремо від зали */
export type OutputRole = 'main' | 'stage' | 'own'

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
  /** Звичайна картинка або відео як фон очікування; важливіша за idleThemeId */
  idleMediaId: string | null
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
  /** deepgram: через інтернет; vosk: на цьому комп'ютері */
  speechEngine: 'deepgram' | 'vosk'
  speechDevice: string
  speechNoise: boolean
  quoteSuggest: boolean
  /** Пропонувати пісні за почутими словами */
  songSuggest: boolean
  /** Штучний інтелект працює лише з власним ключем оператора. Кожна частина вимикається окремо */
  aiSongs: boolean
  aiSearch: boolean
  aiListen: boolean
  aiListenModel: AiQuality
  /** Слухати всі канали мікшера, а не лише перші два */
  allChannels: boolean
  /** Куди писати звук. Порожньо: ще не вибрано */
  recordDir: string
  /** Не пропонувати вірші, доки на екрані пісня */
  holdDuringSong: boolean
  /** Через скільки секунд пропозиція зникає сама. 0: висить, доки не приберуть */
  detectionSeconds: number
  /** Титри для OBS на http://localhost:порт */
  obs: boolean
  obsPort: number
  /** Призначені клавіші; дії, яких тут немає, мають типові */
  keys: KeyMap
  /** Цифри 1–9 показують слайд із цим номером */
  digits: boolean
  /** Як показувати слайди в центрі пульта */
  view: 'slides' | 'lines'
  /** Майстер першого запуску вже показано */
  welcomed: boolean
  /** Версія, зміни якої оператор уже бачив */
  seenVersion: string
  /** Масштаб пульта */
  uiScale: number
  /** Ширина мініатюри слайда в пікселях */
  thumbSize: number
  /** Вмикати минулі екрани під час запуску */
  restoreOutputs: boolean
  layout: SlideLayout
  stage: StageOptions
  showReference: boolean
  /** Місце Писання над віршем чи під ним */
  refPlace: 'top' | 'bottom'
  refFormat: 'full' | 'short' | 'verse'
  /** Висота шрифту, % екрана */
  refSize: number
  /** Порожньо: колір тексту слайда */
  refColor: string
  showTranslation: boolean
  verseNumbers: boolean
  /** Номер і тоді, коли на слайді один вірш */
  verseNumberSingle: boolean
  /** Розмір номера, % від розміру тексту */
  numberSize: number
  /** Порожньо: як у тексту вірша */
  numberFont: string
  numberColor: string
  /** Назва й автор на першому слайді пісні */
  songCredits: boolean
  /** Три зірочки після останнього рядка пісні */
  songEnd: boolean
  /** Приховані переклади: файли лишаються, у списках їх немає */
  hiddenTranslations: string[]
  speechGain: number
  /** Чутливість підбирає система. Немає (до 0.7): так, якщо speechGain не змінювали */
  autoGain?: boolean
  /** Перевіряти після запуску, чи є нова версія */
  checkUpdates: boolean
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
  /** Не розривати рядки пісні, навіть якщо через це літери менші */
  keepLines?: boolean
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
      second?: { text: string; footer: string; layout: 'rows' | 'columns'; numbers?: NumberSpan[] }
      /** Номери віршів у тексті та їхній вигляд. size: частка від розміру тексту; font і color порожні: як у тексті */
      numbers?: NumberSpan[]
      number?: { size: number; font: string; color: string }
      /** Вигляд підпису. Без нього: дрібно під текстом */
      ref?: { place: 'top' | 'bottom'; size: number; color: string }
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
  /** Колір цифр на весь екран: на світлому фоні білих не видно */
  color?: string
}

/** Те, що в кожного екрана своє */
export type Feed = Pick<LiveState, 'key' | 'title' | 'slide' | 'backdrop' | 'next' | 'black'>

export interface LiveState {
  /** Вміст окремих екранів за номером екрана; решта полів це зала */
  feeds: Record<number, Feed>
  key: string | null
  /** Назва відкритого: для екрана ведучих */
  title?: string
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
  id: string
  /** Ключ у каталозі відомих перекладів */
  key?: string
  /** Файл або тека, звідки імпортовано */
  source?: string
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
  /** Місце підказав ШІ за змістом */
  ai?: boolean
}

/** Пісня, слова якої почуто */
export interface AiHeard {
  verses: QuoteMatch[]
  songs: SongMatch[]
  error?: string
  /** false: помилка не мине сама (ключ, кошти) */
  retry?: boolean
}

export interface SongMatch {
  songId: string
  /** Рядок, з якого показувати */
  line: string
  score: number
}

/** Стан української моделі для розпізнавання без інтернету */
export interface OfflineModel {
  installed: boolean
  /** Чи є в збірці бібліотека розпізнавання для цієї системи */
  supported: boolean
  /** 0..1 під час завантаження */
  progress: number | null
}

/** Текст слайдів із файлу презентації */
export interface Presentation {
  title: string
  slides: string[]
  /** Скільки сторінок без тексту: вони зроблені картинкою */
  empty: number
  /** Файли зображень стають слайдами-картинками */
  images: MediaItem[]
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error'
  version?: string
  /** 0..1 */
  progress?: number
  message?: string
}

export interface SpeechEvent {
  status: 'off' | 'connecting' | 'listening' | 'reconnecting' | 'error'
  message?: string
  text?: string
  final?: boolean
}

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
  /** Кількість розділів книги */
  chapters(translation: string, book: number): Promise<number>
  searchBible(translation: string, query: string): Promise<BibleHit[]>
  /** Ті самі вірші в іншому перекладі, узгоджені за нумерацією */
  parallel(translation: string, second: string, book: number, chapter: number): Promise<{ text: string; chapter: number; verse: number }[]>
  /** Вірші, які цитують, не називаючи місця. Шукає в усіх перекладах; fresh: скільки слів у кінці text нові */
  findQuotes(translation: string, text: string, fresh: number, place?: { book: number; chapter: number | null }): Promise<QuoteMatch[]>
  /** Пісні, слова яких прозвучали */
  findSongs(text: string, fresh: number): Promise<SongMatch[]>
  offlineModel(): Promise<OfflineModel>
  /** download: завантажити; file: вибрати вже завантажений архів .zip */
  installOffline(source: 'download' | 'file'): Promise<OfflineModel>
  removeOffline(): Promise<OfflineModel>
  onOffline(cb: (m: OfflineModel) => void): () => void
  chooseRecordDir(): Promise<string | null>
  /** Повертає шлях до файлу */
  startRecording(rate: number, channels: number): Promise<string>
  recordAudio(pcm: ArrayBuffer): void
  /** Запис перервався сам: диск повний або його від'єднано */
  onRecordFailed(cb: (message: string) => void): () => void
  stopRecording(): Promise<{ path: string; seconds: number } | null>
  /** Презентація PPTX або PDF, чи зображення слайдів. null: скасовано */
  /** automatic: false, коли оновлення треба завантажити вручну (Mac) */
  updateInfo(): Promise<{ current: string; automatic: boolean; state: UpdateState }>
  checkUpdate(): Promise<UpdateState>
  downloadUpdate(): Promise<UpdateState>
  installUpdate(): Promise<void>
  openUpdatePage(): Promise<void>
  onUpdate(cb: (s: UpdateState) => void): () => void
  /** Esc у вікні виводу */
  onEscape(cb: () => void): () => void
  /** Вибір фото чи скриншотів. Порожньо: скасовано */
  pickPhotos(): Promise<{ name: string; data: Uint8Array }[]>
  /** Текст із підготовленого зображення PNG */
  readPhoto(png: ArrayBuffer): Promise<{ title: string; text: string }>
  importPresentation(): Promise<Presentation | null>
  exportKeys(keys: KeyMap): Promise<string | null>
  importKeys(): Promise<KeyMap | null>
  aiState(): Promise<AiState>
  /** Перевіряє ключ і зберігає; порожній рядок видаляє */
  setAiKey(key: string): Promise<{ stored: boolean }>
  /** Пісня з кількох знімків JPEG */
  aiReadSong(photos: ArrayBuffer[]): Promise<SongDraft>
  aiTidySong(text: string): Promise<SongDraft>
  /** Місця Писання за змістом */
  aiFind(translation: string, query: string): Promise<QuoteMatch[]>
  aiListen(translation: string, before: string, fresh: string): Promise<AiHeard>
  hasSpeechKey(): Promise<boolean>
  /** Порожній рядок видаляє ключ */
  setSpeechKey(key: string): Promise<{ stored: boolean }>
  startSpeech(): Promise<boolean>
  stopSpeech(): Promise<void>
  speechAudio(pcm: ArrayBuffer): void
  onSpeech(cb: (e: SpeechEvent) => void): () => void
  /** Зберігає пісні, плани, налаштування і власні переклади в один файл. null: скасовано */
  backup(): Promise<string | null>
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
