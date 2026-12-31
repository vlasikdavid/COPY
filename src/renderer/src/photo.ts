import { t } from '../../shared/i18n'

const MAX = 2600
const MIN = 1400
/** Більше ШІ не потрібно, а фото важчає */
const FOR_AI = 2000

/**
 * Готує фото до розпізнавання: враховує поворот з камери, збільшує дрібне, прибирає колір,
 * темне тло робить світлим. preview: маленька копія, щоб звірити текст. photo: кольорова копія для ШІ, без змін яскравості.
 */
export async function preparePhoto(blob: Blob): Promise<{ image: ArrayBuffer; preview: string; photo: ArrayBuffer }> {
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
  const color = await new Promise<Blob | null>((r) => draw(Math.min(1, FOR_AI / long)).toBlob(r, 'image/jpeg', 0.9))
  const c = draw(scale)
  const g = c.getContext('2d')!
  const px = g.getImageData(0, 0, c.width, c.height)
  const d = px.data
  for (let i = 0; i < d.length; i += 4) d[i] = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11
  if (lightText(d, c.width, c.height)) for (let i = 0; i < d.length; i += 4) d[i] = 255 - d[i]
  evenLight(d, c.width, c.height)
  g.putImageData(px, 0, 0)
  bitmap.close()
  const png = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
  if (!png || !color) throw new Error(t('photo.unreadable'))
  return { image: await png.arrayBuffer(), preview, photo: await color.arrayBuffer() }
}

/**
 * Вирівнює освітлення: тінь від руки чи темний край сторінки стають білими, текст лишається чорним.
 * У кожній клітинці шукаємо яскравість паперу і ділимо на неї, між клітинками плавно.
 */
function evenLight(d: Uint8ClampedArray, w: number, h: number): void {
  const cell = Math.max(24, Math.round(Math.max(w, h) / 40))
  const cols = Math.ceil(w / cell) + 1
  const rows = Math.ceil(h / cell) + 1
  const paper = new Float32Array(cols * rows)
  const hist = new Uint32Array(256)
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      hist.fill(0)
      let n = 0
      // Вікно більше за клітинку, щоб у нього завжди потрапляв папір, а не лише літери.
      for (let y = Math.max(0, (r - 1) * cell); y < Math.min(h, (r + 1) * cell); y += 2) {
        for (let x = Math.max(0, (q - 1) * cell); x < Math.min(w, (q + 1) * cell); x += 2) {
          hist[d[(y * w + x) * 4]]++
          n++
        }
      }
      let v = 255
      for (let left = n * 0.15; v > 0 && (left -= hist[v]) > 0; v--);
      paper[r * cols + q] = Math.max(60, v)
    }
  }
  for (let y = 0; y < h; y++) {
    const r = Math.floor(y / cell)
    const fy = y / cell - r
    for (let x = 0; x < w; x++) {
      const q = Math.floor(x / cell)
      const fx = x / cell - q
      const at = r * cols + q
      const light = (paper[at] * (1 - fx) + paper[at + 1] * fx) * (1 - fy) + (paper[at + cols] * (1 - fx) + paper[at + cols + 1] * fx) * fy
      const i = (y * w + x) * 4
      // Сірі літери темнішають, папір лишається білим.
      const v = Math.min(1, d[i] / light)
      d[i] = d[i + 1] = d[i + 2] = 255 * v ** 1.8
    }
  }
}

/**
 * Чи світліші літери за тло. Середня яскравість тут обманює: білий текст буває й на яскравому фото.
 * У кожній клітинці більшість точок це тло, а літери відхиляються від нього в один бік.
 */
function lightText(d: Uint8ClampedArray, w: number, h: number): boolean {
  const cell = Math.max(24, Math.round(Math.max(w, h) / 40))
  const hist = new Uint32Array(256)
  let light = 0
  let dark = 0
  for (let top = 0; top + cell <= h; top += cell) {
    for (let left = 0; left + cell <= w; left += cell) {
      hist.fill(0)
      let n = 0
      for (let y = top; y < top + cell; y += 2) {
        for (let x = left; x < left + cell; x += 2) {
          hist[d[(y * w + x) * 4]]++
          n++
        }
      }
      const at = (part: number): number => {
        let v = 0
        for (let seen = hist[0]; seen < n * part && v < 255; seen += hist[++v]);
        return v
      }
      const middle = at(0.5)
      const up = at(0.96) - middle
      const down = middle - at(0.04)
      if (Math.max(up, down) < 40) continue
      light += up
      dark += down
    }
  }
  return light > dark
}
