import { copyFileSync, existsSync } from 'node:fs'
import { open, rename } from 'node:fs/promises'

/** Атомарний запис: або файл повний, або лишається попередній. */
export async function writeSafe(path: string, content: string, backup = false): Promise<void> {
  const tmp = `${path}.tmp`
  const f = await open(tmp, 'w')
  try {
    await f.writeFile(content)
    await f.sync()
  } finally {
    await f.close()
  }
  if (backup && existsSync(path)) copyFileSync(path, `${path}.bak`)
  await rename(tmp, path)
}
