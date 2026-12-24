import { t } from '../shared/i18n'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { LiveState } from '../shared/types'

/** Те, що бачить зала, у вигляді тексту: для титрів і сторонніх програм. */
export function liveText(live: LiveState): { text: string; reference: string; second: string; secondReference: string } {
  const s = live.black || live.blackout ? null : live.slide
  if (s?.type === 'text') return { text: s.text, reference: s.footer, second: s.second?.text ?? '', secondReference: s.second?.footer ?? '' }
  if (s?.type === 'canvas') {
    const text = s.elements.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('\n')
    return { text, reference: '', second: '', secondReference: '' }
  }
  return { text: '', reference: '', second: '', secondReference: '' }
}

const PAGE = `<!doctype html><html lang="uk"><meta charset="utf-8"><title>Титри</title><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden}
#b{position:absolute;left:5vw;right:5vw;bottom:6vh;padding:2.4vh 3vw;text-align:center;color:#fff;background:rgb(0 0 0/.62);border-radius:1.4vh;
font:600 4.6vh/1.25 "Segoe UI","Helvetica Neue",sans-serif;opacity:0;transition:opacity .3s;box-sizing:border-box}
#b.on{opacity:1} #b.top{bottom:auto;top:6vh} #b.plain{background:none;text-shadow:0 0 .8vh #000,0 .2vh .6vh #000}
.t{white-space:pre-line}.r{font-size:.62em;font-weight:500;opacity:.85;margin-top:.4em}.s{margin-top:.6em;font-weight:500;opacity:.92}
</style><div id="b"><div class="t"></div><div class="r"></div><div class="t s"></div><div class="r"></div></div><script>
const b=document.getElementById('b'),p=new URLSearchParams(location.search);if(p.has('top'))b.classList.add('top');if(p.has('plain'))b.classList.add('plain')
const show=d=>{b.classList.toggle('on',!!d.text);if(!d.text)return;[d.text,d.reference,d.second,d.secondReference].forEach((t,i)=>{b.children[i].textContent=t;b.children[i].hidden=!t})
let s=4.6;b.style.fontSize=s+'vh';while(s>1.6&&b.offsetHeight>innerHeight*.42)b.style.fontSize=(s-=.2)+'vh'}
new EventSource('/events').onmessage=e=>show(JSON.parse(e.data))
</script></html>`

/** Локальний сервер для OBS: приймає з'єднання лише з цього комп'ютера. */
export class ObsServer {
  private server: Server | null = null
  private clients = new Set<ServerResponse>()
  private port = 0
  private last = ''

  constructor(private live: () => LiveState) {}

  async set(enabled: boolean, port: number): Promise<void> {
    if (this.server && enabled && port === this.port) return
    this.close()
    if (!enabled) return
    const server = createServer((req, res) => {
      // Захист від чужих сайтів, які підміняють адресу на 127.0.0.1.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return void res.writeHead(403).end()
      const path = new URL(req.url ?? '/', 'http://localhost').pathname
      if (path === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE)
      } else if (path === '/api/live') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(liveText(this.live())))
      } else if (path === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
        res.write(`data: ${JSON.stringify(liveText(this.live()))}\n\n`)
        this.clients.add(res)
        req.on('close', () => this.clients.delete(res))
      } else res.writeHead(404).end()
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', (e: NodeJS.ErrnoException) =>
        reject(new Error(e.code === 'EADDRINUSE' ? t('obs.portIsUsedByAnother', { p0: port }) : t('obs.couldNotTurnOnObs')))
      )
      server.listen(port, '127.0.0.1', resolve)
    })
    this.server = server
    this.port = port
  }

  push(): void {
    if (!this.clients.size) return
    const data = JSON.stringify(liveText(this.live()))
    if (data === this.last) return
    this.last = data
    for (const c of this.clients) c.write(`data: ${data}\n\n`)
  }

  close(): void {
    for (const c of this.clients) c.end()
    this.clients.clear()
    this.last = ''
    this.server?.close()
    this.server = null
  }
}
