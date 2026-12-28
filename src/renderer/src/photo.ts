import { t } from '../../shared/i18n'

const MAX = 2600
const MIN = 1400

/**
 * Готує фото до розпізнавання: враховує поворот з камери, збільшує дрібне, прибирає колір,
 * темне тло робить світлим. preview: маленька копія, щоб звірити текст.
 */
export async function preparePhoto(blob: Blob): Promise<{ image: ArrayBuffer; preview: string }> {
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(t('photo.unreadable'))
  })
  const long = Math.max(bitmap.width, bitmap.height)
  const scale = long > MAX ? MAX / long : long < MIN ? MIN / long : 1
  const draw = (k: number): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bitmap.width * k))
    c.height = Math.max(1, Math.round(bitmap.height * k))
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.imageSmoothingQuality = 'high'
    g.drawImage(bitmap, 0, 0, c.width, c.height)
    return c
  }
  const preview = draw(Math.min(1, 700 / long)).toDataURL('image/jpeg', 0.8)
  const c = draw(scale)
  const g = c.getContext('2d')!
  const px = g.getImageData(0, 0, c.width, c.height)
  const d = px.data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) sum += d[i] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11
  const dark = sum / (d.length / 4) < 115
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = dark ? 255 - d[i] : d[i]
  g.putImageData(px, 0, 0)
  bitmap.close()
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
  if (!png) throw new Error(t('photo.unreadable'))
  return { image: await png.arrayBuffer(), preview }
}
