import { existsSync, readFileSync } from 'node:fs'
import { copyFile, open, rename } from 'node:fs/promises'
import { defaultLibrary } from '../shared/defaults'
import type { Library } from '../shared/types'

const KEYS = ['songs', 'media', 'themes', 'plan', 'settings'] as const

function read(path: string): Library {
  const raw = JSON.parse(readFileSync(path, 'utf8'))
  for (const k of ['songs', 'media', 'themes', 'plan']) {
    if (raw[k] !== undefined && !Array.isArray(raw[k])) throw new Error(`Пошкоджене поле ${k}`)
  }
  return {
    ...defaultLibrary,
    ...raw,
    themes: raw.themes?.length ? raw.themes : defaultLibrary.themes,
    settings: { ...defaultLibrary.settings, ...raw.settings }
  }
}

/** Бібліотека в одному JSON-файлі. Запис атомарний, попередня версія лишається в .bak. */
export class Store {
  data: Library
  private queue: Promise<void> = Promise.resolve()

  constructor(private path: string) {
    this.data = this.load()
  }

  private load(): Library {
    for (const p of [this.path, `${this.path}.bak`]) {
      if (!existsSync(p)) continue
      try {
        return read(p)
      } catch (e) {
        console.error(`Не вдалося прочитати ${p}`, e)
        // Пошкоджений файл лишається поруч, щоб його можна було врятувати вручну.
        if (p === this.path) void rename(p, `${p}.corrupt-${Date.now()}`).catch(() => {})
      }
    }
    return structuredClone(defaultLibrary)
  }

  save(patch: Partial<Library>): Promise<void> {
    for (const k of KEYS) {
      const v = patch[k]
      if (v === undefined) continue
      if ((k === 'settings') === Array.isArray(v)) throw new Error(`Некоректне поле ${k}`)
      Object.assign(this.data, { [k]: v })
    }
    const next = this.queue.then(() => this.write())
    this.queue = next.catch(() => {})
    return next
  }

  /** Чекає, доки допишуться всі зміни. */
  flush(): Promise<void> {
    return this.queue
  }

  private async write(): Promise<void> {
    const tmp = `${this.path}.tmp`
    const f = await open(tmp, 'w')
    try {
      await f.writeFile(JSON.stringify(this.data, null, 1))
      await f.sync()
    } finally {
      await f.close()
    }
    if (existsSync(this.path)) await copyFile(this.path, `${this.path}.bak`)
    await rename(tmp, this.path)
  }
}
