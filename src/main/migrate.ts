import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { mergeSongs } from '../shared/songs'
import type { Song } from '../shared/types'

/** Теки, де могли лишитися дані після перейменування програми. */
const OLD_NAMES = ['PresentFlow', 'presentflow', 'present-flow', 'Svitlo', 'Світло']
const MARKER = 'migration.json'

export interface Migration {
  from: string[]
  bibles: number
  songs: number
  library: boolean
  errors: string[]
}

const json = (path: string): any => {
  try {
    const v = JSON.parse(readFileSync(path, 'utf8'))
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}
const real = (p: string): string => {
  try {
    return realpathSync.native(p)
  } catch {
    return p
  }
}
/** Пише через тимчасовий файл: перерваний перенос не лишить пів бібліотеки. */
const put = (path: string, data: unknown): void => {
  writeFileSync(`${path}.tmp`, JSON.stringify(data))
  renameSync(`${path}.tmp`, path)
}
const isSong = (s: any): s is Song => typeof s?.title === 'string' && typeof s?.text === 'string'

/**
 * Одноразово переносить дані зі старих тек. Старі теки лише читаються.
 * Наявне в новій теці не перезаписується: бракуючі файли копіюються, пісні додаються без дублів.
 */
export function migrate(userData: string, parent = dirname(userData)): Migration | null {
  const marker = join(userData, MARKER)
  if (existsSync(marker)) return null
  const result: Migration = { from: [], bibles: 0, songs: 0, library: false, errors: [] }
  mkdirSync(userData, { recursive: true })
  const seen = new Set([real(userData)])
  for (const name of OLD_NAMES) {
    const dir = join(parent, name)
    // На Mac і Windows «PresentFlow» і «presentflow» це та сама тека.
    if (!existsSync(dir) || seen.has(real(dir))) continue
    seen.add(real(dir))
    try {
      if (copyFrom(dir, userData, result)) result.from.push(dir)
    } catch (e) {
      result.errors.push(`${dir}: ${e instanceof Error ? e.message : e}`)
    }
  }
  const line = `${new Date().toISOString()} ${JSON.stringify(result)}\n`
  console.log('Міграція даних:', line.trim())
  appendFileSync(join(userData, 'migration.log'), line)
  // Після помилки спробуємо ще раз під час наступного запуску.
  if (!result.errors.length) writeFileSync(marker, JSON.stringify({ at: Date.now(), ...result }))
  return result.from.length || result.errors.length ? result : null
}

function copyFrom(old: string, dir: string, result: Migration): boolean {
  let found = false
  const oldLibrary = json(join(old, 'library.json'))
  // Чужий library.json іншої будови не беремо.
  const valid = oldLibrary && ['songs', 'plan', 'themes', 'settings', 'media'].some((k) => k in oldLibrary) ? oldLibrary : null

  const bibles = join(old, 'bibles')
  if (existsSync(bibles)) {
    mkdirSync(join(dir, 'bibles'), { recursive: true })
    for (const f of readdirSync(bibles)) {
      const to = join(dir, 'bibles', f)
      if (!f.endsWith('.json') || existsSync(to) || !Array.isArray(json(join(bibles, f))?.books)) continue
      cpSync(join(bibles, f), `${to}.tmp`)
      renameSync(`${to}.tmp`, to)
      result.bibles++
      found = true
    }
  }

  if (valid && !existsSync(join(dir, 'library.json'))) {
    // Медіафайли потрібні разом із бібліотекою: вона посилається на них за назвою.
    if (existsSync(join(old, 'media'))) cpSync(join(old, 'media'), join(dir, 'media'), { recursive: true, force: false })
    const { songs: _songs, ...rest } = valid
    put(join(dir, 'library.json'), rest)
    result.library = true
    found = true
  }

  const songs = [json(join(old, 'songs.json'))?.songs, valid?.songs].find((s) => Array.isArray(s) && s.some(isSong))?.filter(isSong) as Song[] | undefined
  if (songs) {
    const own = json(join(dir, 'songs.json'))?.songs ?? json(join(dir, 'library.json'))?.songs
    const { added } = Array.isArray(own) ? mergeSongs(own, songs, randomUUID) : { added: songs }
    if (added.length) {
      put(join(dir, 'songs.json'), { songs: [...(Array.isArray(own) ? own : []), ...added] })
      result.songs += added.length
      found = true
    }
  }
  return found
}
