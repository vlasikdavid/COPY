import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import koffi from 'koffi'

/**
 * Окремий процес: модель займає сотні мегабайтів, а розпізнавання завантажує процесор.
 * Якщо він впаде, пульт і екран зали працюватимуть далі.
 */
type In = { type: 'load'; lib: string; root: string; model: string } | { type: 'audio'; pcm: Uint8Array } | { type: 'end' }
export type Out = { type: 'ready' } | { type: 'error'; message: string } | { type: 'text'; text: string; final: boolean }

const port = process.parentPort
const send = (m: Out): void => port.postMessage(m)
let accept: ((pcm: Uint8Array) => void) | null = null

function load({ lib, root, model }: Extract<In, { type: 'load' }>): void {
  // На Windows libvosk шукає ці бібліотеки поруч; завантажені наперед уже є в процесі.
  const files = readdirSync(lib)
  for (const f of ['libwinpthread-1.dll', 'libgcc_s_seh-1.dll', 'libstdc++-6.dll']) if (files.includes(f)) koffi.load(join(lib, f))
  const v = koffi.load(join(lib, files.find((f) => f.startsWith('libvosk.'))!))
  v.func('void vosk_set_log_level(int level)')(-1)
  const newModel = v.func('void *vosk_model_new(str path)')
  const newRecognizer = v.func('void *vosk_recognizer_new(void *model, float rate)')
  const feed = v.func('int vosk_recognizer_accept_waveform(void *r, const uint8_t *data, int length)')
  const result = v.func('str vosk_recognizer_result(void *r)')
  const partial = v.func('str vosk_recognizer_partial_result(void *r)')
  // Vosk не розуміє кирилиці в шляху на Windows («C:\Users\Давид»): переходимо в теку й даємо відносний шлях.
  process.chdir(root)
  const m = newModel(model)
  if (!m) throw new Error('model')
  const r = newRecognizer(m, 16000)
  let last = ''
  accept = (pcm) => {
    if (feed(r, pcm, pcm.byteLength)) {
      last = ''
      const { text } = JSON.parse(result(r)) as { text: string }
      if (text) send({ type: 'text', text, final: true })
      return
    }
    const { partial: text } = JSON.parse(partial(r)) as { partial: string }
    if (text && text !== last) send({ type: 'text', text: (last = text), final: false })
  }
}

port.on('message', ({ data }: { data: In }) => {
  try {
    if (data.type === 'load') {
      load(data)
      send({ type: 'ready' })
    } else if (data.type === 'audio') accept?.(data.pcm)
    else process.exit(0)
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
})
