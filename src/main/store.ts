import { existsSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { writeSafe } from './files'
import { defaultLibrary } from '../shared/defaults'
import { t } from '../shared/i18n'
import type { Library } from '../shared/types'

type Key = keyof Library

/** Пісень бувають тисячі, а змінюються вони рідко: тримаємо окремо, щоб кожен клік не переписував мегабайти. */
const FILES: Record<string, Key[]> = {
  'songs.json': ['songs'],
  'library.json': ['media', 'themes', 'plan', 'decks', 'history', 'settings']
}

function check(raw: any): Partial<Library> {
  if (!raw || typeof raw !== 'object') throw new Error(t('store.damaged'))
  for (const [k, v] of Object.entries(raw)) {
    if (k in defaultLibrary && (k === 'settings') === Array.isArray(v)) throw new Error(t('store.damagedField', { p0: k }))
  }
  return raw
}

/** Запис атомарний, попередня версія кожного файлу лишається в .bak. */
export class Store {
  data: Library
  private queue: Promise<void> = Promise.resolve()

  /** Пісні ще не мають власного файлу: доки його не записано, library.json чіпати не можна. */
  private songsPending = false
  /** Скільки пісень повернуто з резервної копії; 0, якщо відновлювати не довелося */
  recovered = 0

  constructor(private dir: string) {
    const library = this.read('library.json')
    const songs = this.read('songs.json')
    if (!songs.songs) {
      // До 0.2 пісні лежали в library.json. Версії 0.2.0–0.2.1 могли переписати його без них, тоді вони ще є в .bak.
      const old = library.songs ? library : this.peek('library.json.bak')
      if (old.songs) {
        songs.songs = old.songs
        this.songsPending = true
        if (old !== library) this.recovered = old.songs.length
      }
    }
    const raw = { ...library, ...songs }
    this.data = {
      ...structuredClone(defaultLibrary),
      ...raw,
      themes: raw.themes?.length ? raw.themes : structuredClone(defaultLibrary.themes),
      settings: { ...defaultLibrary.settings, ...raw.settings }
    }
  }

  private peek(name: string): Partial<Library> {
    try {
      return check(JSON.parse(readFileSync(join(this.dir, name), 'utf8')))
    } catch {
      return {}
    }
  }

  private read(name: string): Partial<Library> {
    const path = join(this.dir, name)
    for (const p of [path, `${path}.bak`]) {
      if (!existsSync(p)) continue
      try {
        return check(JSON.parse(readFileSync(p, 'utf8')))
      } catch (e) {
        console.error(`Не вдалося прочитати ${p}`, e)
        // Пошкоджений файл лишається поруч, щоб його можна було врятувати вручну.
        if (p === path) renameSync(p, `${p}.corrupt-${Date.now()}`)
      }
    }
    return {}
  }

  save(patch: Partial<Library>): Promise<void> {
    check(patch)
    const files = Object.keys(FILES).filter((f) => FILES[f].some((k) => patch[k] !== undefined))
    for (const k of Object.keys(defaultLibrary) as Key[]) if (patch[k] !== undefined) Object.assign(this.data, { [k]: patch[k] })
    const next = this.queue.then(async () => {
      for (const f of files) await this.write(f)
    })
    this.queue = next.catch(() => {})
    return next
  }

  /** Одразу переносить пісні в окремий файл, не чекаючи на першу зміну. */
  settle(): Promise<void> {
    return this.songsPending ? this.save({ songs: this.data.songs }) : Promise.resolve()
  }

  /** Чекає, доки допишуться всі зміни. */
  flush(): Promise<void> {
    return this.queue
  }

  private async write(name: string): Promise<void> {
    if (name !== 'songs.json' && this.songsPending) await this.write('songs.json')
    const part = Object.fromEntries(FILES[name].map((k) => [k, this.data[k]]))
    await writeSafe(join(this.dir, name), JSON.stringify(part), true)
    if (name === 'songs.json') this.songsPending = false
  }
}
