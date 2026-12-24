import { existsSync, readFileSync, renameSync } from 'node:fs'
import { copyFile, open, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { defaultLibrary } from '../shared/defaults'
import type { Library } from '../shared/types'

type Key = keyof Library

/** Пісень бувають тисячі, а змінюються вони рідко: тримаємо окремо, щоб кожен клік не переписував мегабайти. */
const FILES: Record<string, Key[]> = {
  'songs.json': ['songs'],
  'library.json': ['media', 'themes', 'plan', 'decks', 'history', 'settings']
}

function check(raw: any): Partial<Library> {
  if (!raw || typeof raw !== 'object') throw new Error('Пошкоджений файл')
  for (const [k, v] of Object.entries(raw)) {
    if (k in defaultLibrary && (k === 'settings') === Array.isArray(v)) throw new Error(`Пошкоджене поле ${k}`)
  }
  return raw
}

/** Запис атомарний, попередня версія кожного файлу лишається в .bak. */
export class Store {
  data: Library
  private queue: Promise<void> = Promise.resolve()

  constructor(private dir: string) {
    // Порядок важливий: у версії 0.1 пісні лежали в library.json.
    const library = this.read('library.json')
    const songs = this.read('songs.json')
    const raw = { ...library, ...songs }
    this.data = {
      ...structuredClone(defaultLibrary),
      ...raw,
      themes: raw.themes?.length ? raw.themes : structuredClone(defaultLibrary.themes),
      settings: { ...defaultLibrary.settings, ...raw.settings }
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

  /** Чекає, доки допишуться всі зміни. */
  flush(): Promise<void> {
    return this.queue
  }

  private async write(name: string): Promise<void> {
    const path = join(this.dir, name)
    const tmp = `${path}.tmp`
    const part = Object.fromEntries(FILES[name].map((k) => [k, this.data[k]]))
    const f = await open(tmp, 'w')
    try {
      await f.writeFile(JSON.stringify(part))
      await f.sync()
    } finally {
      await f.close()
    }
    if (existsSync(path)) await copyFile(path, `${path}.bak`)
    await rename(tmp, path)
  }
}
