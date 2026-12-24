import { get } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer, type WebSocket as Ws } from 'ws'
import { ObsServer } from '../src/main/obs'
import { Speech } from '../src/main/speech'
import { emptyLive } from '../src/shared/defaults'
import type { LiveState, SpeechEvent } from '../src/shared/types'

let server: WebSocketServer
let speech: Speech
afterEach(() => {
  speech?.stop()
  server?.close()
})
const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
  expect(ok()).toBe(true)
}

describe('розпізнавання', () => {
  it('передає ключ у заголовку, звук і текст, відновлює зв’язок', async () => {
    const events: SpeechEvent[] = []
    const clients: { ws: Ws; url: string; auth?: string; bytes: number }[] = []
    server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
    server.on('connection', (ws, req) => {
      const c = { ws, url: req.url!, auth: req.headers.authorization, bytes: 0 }
      clients.push(c)
      ws.on('message', (d, binary) => {
        if (binary) c.bytes += (d as Buffer).length
      })
    })
    await new Promise((r) => server.once('listening', r))
    speech = new Speech(() => 'test-key', (e) => events.push(e), `ws://127.0.0.1:${(server.address() as AddressInfo).port}`)
    speech.audio(new ArrayBuffer(100))
    expect(await speech.start()).toBe(true)
    expect(clients[0].auth).toBe('Token test-key')
    expect(clients[0].url).toContain('language=uk')
    expect(clients[0].url).not.toContain('test-key')
    speech.audio(new ArrayBuffer(3200))
    await until(() => clients[0].bytes === 3200)
    clients[0].ws.send(JSON.stringify({ type: 'Results', is_final: true, channel: { alternatives: [{ transcript: 'Івана 3:16' }] } }))
    await until(() => events.some((e) => e.text === 'Івана 3:16' && e.final))
    clients[0].ws.terminate()
    await until(() => clients.length === 2)
    expect(events.some((e) => e.status === 'reconnecting')).toBe(true)
    speech.stop()
    expect(events.at(-1)!.status).toBe('off')
  })
  it('пояснює, що немає ключа', async () => {
    const events: SpeechEvent[] = []
    speech = new Speech(() => null, (e) => events.push(e))
    expect(await speech.start()).toBe(false)
    expect(events.at(-1)).toMatchObject({ status: 'error', message: expect.stringContaining('ключ') })
  })
})

it('титри для OBS: лише локально, чорний екран ховає текст', async () => {
  const theme = { id: '', name: '', background: { kind: 'color' as const, color: '#000' }, dim: 0, textColor: '#fff', font: 'sans' as const, size: 9, bold: true, uppercase: false, align: 'center' as const, position: 'center' as const }
  let live: LiveState = { ...emptyLive, slide: { type: 'text', text: 'Бог є любов', footer: '1 Івана 4:8', theme } }
  const obs = new ObsServer(() => live)
  const port = 18765 + Math.floor(Math.random() * 1000)
  await obs.set(true, port)
  const api = async (): Promise<any> => (await fetch(`http://localhost:${port}/api/live`)).json()
  expect(await api()).toMatchObject({ text: 'Бог є любов', reference: '1 Івана 4:8' })
  live = { ...live, black: true }
  expect((await api()).text).toBe('')
  // Чужий сайт, що вказує своїм іменем на 127.0.0.1
  const status = await new Promise((r) => get({ port, host: '127.0.0.1', path: '/api/live', headers: { host: 'evil.example' } }, (x) => r(x.statusCode)))
  expect(status).toBe(403)
  await expect(new ObsServer(() => live).set(true, port)).rejects.toThrow('зайнятий')
  obs.close()
})
