import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { t } from '../shared/i18n'
import type { BibleFile, Library } from '../shared/types'
import { writeSafe } from './files'

const MARK = 'svitlo.json'

/** Усе, крім медіафайлів і ключа Deepgram. */
export async function writeBackup(path: string, data: Library, bibles: string): Promise<void> {
  const files: Record<string, Uint8Array> = {
    [MARK]: strToU8(JSON.stringify({ format: 1, at: new Date().toISOString() })),
    'library.json': strToU8(JSON.stringify(data))
  }
  if (existsSync(bibles)) for (const f of readdirSync(bibles)) if (f.endsWith('.json')) files[`bibles/${f}`] = readFileSync(join(bibles, f))
  await writeFile(path, zipSync(files, { level: 6 }))
}

/** Перевіряє весь файл, перш ніж щось змінити. */
export function readBackup(path: string): { library: Partial<Library>; bibles: Map<string, string> } {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(readFileSync(path))
  } catch {
    throw new Error(t('backup.notBackup'))
  }
  if (!files[MARK] || !files['library.json']) throw new Error(t('backup.notBackup'))
  const library = JSON.parse(strFromU8(files['library.json'])) as Partial<Library>
  if (!Array.isArray(library.songs) || !library.settings) throw new Error(t('backup.notBackup'))
  const bibles = new Map<string, string>()
  for (const [name, data] of Object.entries(files)) {
    const id = /^bibles\/(own-[\w-]+)\.json$/.exec(name)?.[1]
    if (!id) continue
    const text = strFromU8(data)
    if (!Array.isArray((JSON.parse(text) as BibleFile).books)) throw new Error(t('backup.notBackup'))
    bibles.set(id, text)
  }
  return { library, bibles }
}

export async function restoreBibles(dir: string, bibles: Map<string, string>): Promise<void> {
  mkdirSync(dir, { recursive: true })
  for (const [id, text] of bibles) await writeSafe(join(dir, `${id}.json`), text)
}
