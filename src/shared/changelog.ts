import type { UiLang } from './i18n'

export interface Release {
  version: string
  /** Коротко й словами оператора: що змінилося і де це знайти */
  changes: Record<UiLang, string[]>
}

/**
 * Що змінилося в кожній версії, найновіша перша. Програма показує це після оновлення.
 * Новій версії в package.json потрібен запис тут: за цим стежить тест.
 */
export const CHANGELOG: Release[] = [
  {
    version: '0.8.1',
    changes: {
      uk: [
        'Різне на різних екранах: у вікні «Екрани» виберіть для екрана «Окремо від зали», а потім праворуч вибирайте, куди показувати: у залу, на цей екран чи на всі разом.',
        'Біблія: після вибору книги її розділи видно сіткою, як і книги.',
        'Кілька віршів поспіль («5 розділ, 12, 13 вірші») відкриваються й пропонуються разом, а не лише перший. Це діє і в пошуку, і під час слухання.'
      ],
      en: [
        'Different things on different screens: in “Screens” set a screen to “Separate from the hall”, then choose on the right where to show: the hall, that screen or all together.',
        'Bible: after you choose a book, its chapters are shown as a grid, like the books.',
        'Consecutive verses (“chapter 5, verses 12, 13”) are opened and suggested together, not just the first one. This works in search and while listening.'
      ]
    }
  },
  {
    version: '0.8.0',
    changes: {
      uk: [
        'У програмі з’явився штучний інтелект Claude. Він працює з вашим ключем: Налаштування → Штучний інтелект. Без ключа чи інтернету все працює, як раніше.',
        'Пісні: ШІ читає фото й скриншоти, розставляє куплети, приспів і брідж, прибирає зайве та показує слова, у яких не певен. Кнопка «Впорядкувати з ШІ» робить те саме з готовим текстом.',
        'Слухання: ШІ впізнає вірші й пісні, навіть якщо їх сказано неточно. Він лише підказує, на екран виводите ви.',
        'Біблія: кнопка «Знайти за змістом» шукає вірш, коли не пам’ятаєте точних слів.',
        'У налаштуваннях видно, скільки приблизно витрачено за місяць, і кожну частину можна вимкнути.'
      ],
      en: [
        'The app now has Claude artificial intelligence. It works with your own key: Settings → Artificial intelligence. Without a key or internet everything works as before.',
        'Songs: AI reads photos and screenshots, marks verses, chorus and bridge, removes clutter and lists the words it is not sure about. “Tidy with AI” does the same with text you already have.',
        'Listening: AI recognises verses and songs even when they are quoted loosely. It only suggests; you put things on screen.',
        'Bible: “Find by meaning” finds a verse when you do not remember the exact words.',
        'Settings show the approximate spending for the month, and each part can be turned off.'
      ]
    }
  },
  {
    version: '0.7.6',
    changes: {
      uk: [
        'Номер вірша може мати свій розмір, шрифт і колір: Налаштування → Екрани → «Біблія на екрані».',
        'У вікні пісні одна кнопка ставить приспів після кожного куплета.',
        'Усі слайди пісні заповнюють екран однаково. Кнопка «На весь слайд» над слайдами вмикає і вимикає це.',
        'Нова пісня потрапляє у відкритий пісенник і сама отримує наступний номер. Пісенник можна вибрати або створити у вікні пісні.',
        'Текст пісні з фото й скриншотів читається точніше: видно куплети, приспіви й брідж, а акорди та написи сайту відкидаються.'
      ],
      en: [
        'The verse number can have its own size, font and colour: Settings → Screens → “Bible on screen”.',
        'One button in the song window puts the chorus after every verse.',
        'All slides of a song fill the screen the same way. The “Fill the slide” button above the slides turns it on and off.',
        'A new song goes into the open songbook and gets the next number by itself. You can choose or create a songbook in the song window.',
        'Song text from photos and screenshots is read more accurately: verses, choruses and the bridge are recognised, chords and website captions are left out.'
      ]
    }
  },
  {
    version: '0.7.5',
    changes: {
      uk: ['Після оновлення програма показує, що в ній змінилося. Побачити це знову: Налаштування → Загальне → «Що нового».'],
      en: ['After an update the app shows what has changed. To see it again: Settings → General → “What’s new”.']
    }
  },
  {
    version: '0.7.4',
    changes: {
      uk: [
        'Увесь вигляд екранів в одному місці: Налаштування → Екрани. Там пісні, Біблія, екран для ведучих, теми й фон.',
        'Номер стоїть перед кожним віршем. Можна лишити його тільки для кількох віршів або прибрати.',
        'Праворуч у пульті видно вибраний слайд і наступний.'
      ],
      en: [
        'Everything about how the screens look is in one place: Settings → Screens. Songs, the Bible, the presenter screen, themes and backgrounds.',
        'There is a number before every verse. You can keep it only for several verses or turn it off.',
        'The right panel shows both the selected slide and the next one.'
      ]
    }
  },
  {
    version: '0.7.3',
    changes: {
      uk: ['Місце Писання стоїть над віршем. Його вигляд, розмір, колір і назву перекладу можна змінити.'],
      en: ['The Scripture reference stands above the verse. You can change its form, size, colour and the translation name.']
    }
  },
  {
    version: '0.7.2',
    changes: {
      uk: ['На екрані для ведучих можна вибрати, скільки показувати з наступного слайда: рядки, слова або букви.'],
      en: ['On the presenter screen you can choose how much of the next slide to show: lines, words or letters.']
    }
  },
  {
    version: '0.7.1',
    changes: {
      uk: ['У кінці кожної пісні стоять три зірочки. Їх можна вимкнути.'],
      en: ['Every song ends with three asterisks. You can turn them off.']
    }
  }
]

/** «0.10.0» новіша за «0.9.3». Нечислове вважаємо старішим: краще не запропонувати, ніж запропонувати зайве. */
export function newer(a: string, b: string): boolean {
  const parts = (v: string): number[] | null => (/^v?\d+(\.\d+)*$/.test(v) ? v.replace(/^v/, '').split('.').map(Number) : null)
  const x = parts(a)
  const y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** Нове після версії, яку оператор уже бачив. Невідомо, яка була: лише зміни цієї версії. */
export function whatsNew(seen: string, current: string): Release[] {
  const known = CHANGELOG.filter((r) => !newer(r.version, current))
  return seen ? known.filter((r) => newer(r.version, seen)) : known.filter((r) => r.version === current)
}
