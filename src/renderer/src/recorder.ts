import { useEffect, useRef, useState } from 'react'
import { t } from '../../shared/i18n'
import type { Settings } from '../../shared/types'
import { openInput } from './listening'

export interface Recorder {
  /** Початок запису або null */
  since: number | null
  last: { path: string; seconds: number } | null
  toggle: () => void
}

/** Запис вибраного входу у WAV. Не залежить від розпізнавання: має власний потік звуку. */
export function useAudioRecorder(settings: Settings, fail: (e: unknown) => void): Recorder {
  const [since, setSince] = useState<number | null>(null)
  const [last, setLast] = useState<Recorder['last']>(null)
  const active = useRef<(() => void) | null>(null)
  const busy = useRef(false)

  const stop = async (): Promise<void> => {
    active.current?.()
    active.current = null
    setSince(null)
    const r = await window.svitlo.stopRecording()
    if (r) setLast(r)
  }
  const start = async (): Promise<void> => {
    await window.svitlo.askMicrophone()
    // Чистий звук без обробки: запис піде в монтаж.
    const { stream, ctx, source } = await openInput({ ...settings, speechNoise: false, speechGain: 1 }, null, false)
    try {
      await ctx.audioWorklet.addModule('./rec-worklet.js')
      const node = new AudioWorkletNode(ctx, 'rec', { numberOfOutputs: 0 })
      const path = await window.svitlo.startRecording(ctx.sampleRate, 2)
      if (!path) {
        stream.getTracks().forEach((x) => x.stop())
        return void ctx.close()
      }
      node.port.onmessage = (m: MessageEvent<ArrayBuffer>) => window.svitlo.recordingData(m.data)
      source.connect(node)
      active.current = () => {
        node.port.onmessage = null
        stream.getTracks().forEach((x) => x.stop())
        void ctx.close()
      }
      stream.getAudioTracks()[0].onended = () => {
        void stop().catch(fail)
        fail(t('listening.theSoundSourceWasDisconnected'))
      }
      setLast(null)
      setSince(Date.now())
    } catch (e) {
      stream.getTracks().forEach((x) => x.stop())
      void ctx.close()
      throw e
    }
  }
  useEffect(
    () => window.svitlo.onRecordingError((message) => {
      active.current?.()
      active.current = null
      setSince(null)
      fail(t('rec.failed', { p0: message }))
    }),
    []
  )
  const toggle = (): void => {
    if (busy.current) return
    busy.current = true
    void (active.current ? stop() : start()).catch(fail).finally(() => (busy.current = false))
  }
  return { since, last, toggle }
}
