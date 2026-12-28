import { t } from '../shared/i18n'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import type { MediaItem } from '../shared/types'

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/mp4',
  '.webm': 'video/webm',
  '.gz': 'application/gzip'
}

export const MEDIA_EXTENSIONS = Object.keys(TYPES).filter((e) => e !== '.gz').map((e) => e.slice(1))

export async function importFile(dir: string, source: string): Promise<MediaItem> {
  const ext = extname(source).toLowerCase()
  const type = TYPES[ext]
  if (!type) throw new Error(t('media.unsupportedFormat', { p0: ext }))
  await mkdir(dir, { recursive: true })
  const id = randomUUID()
  const file = id + ext
  await copyFile(source, join(dir, file))
  return { id, file, name: basename(source, extname(source)), kind: type.startsWith('image') ? 'image' : 'video' }
}

export async function removeFile(dir: string, file: string): Promise<void> {
  await rm(join(dir, basename(file)), { force: true })
}

/** Віддає файл із підтримкою Range: без неї відео не перемотується і не зациклюється. */
export async function serve(dir: string, request: Request): Promise<Response> {
  const file = basename(decodeURIComponent(new URL(request.url).pathname))
  const type = TYPES[extname(file).toLowerCase()]
  if (!type) return new Response(null, { status: 404 })
  const path = join(dir, file)
  let size: number
  try {
    size = (await stat(path)).size
  } catch {
    return new Response(null, { status: 404 })
  }
  let start = 0
  let end = size - 1
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
  const partial = !!m && !!(m[1] || m[2])
  if (partial) {
    if (m[1]) {
      start = Number(m[1])
      if (m[2]) end = Math.min(end, Number(m[2]))
    } else {
      start = Math.max(0, size - Number(m[2]))
    }
    if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1)
  }
  if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream
  return new Response(body, { status: partial ? 206 : 200, headers })
}
