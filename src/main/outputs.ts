import { t } from '../shared/i18n'
import { BrowserWindow, powerSaveBlocker, screen } from 'electron'
import type { DisplayInfo, OutputRole, OutputsState, SavedOutput } from '../shared/types'

type Load = (win: BrowserWindow, view: string) => void

/** Вікна для зали та сцени: по одному на екран, плюс звичайне вікно, коли екран лише один. */
export class Outputs {
  private windows = new Map<number, { win: BrowserWindow; role: OutputRole }>()
  private preview: BrowserWindow | null = null
  private blocker: number | null = null

  constructor(
    private operator: () => BrowserWindow | null,
    private preload: string,
    private load: Load,
    private saved: () => SavedOutput[],
    private persist: (s: SavedOutput[]) => void,
    private changed: () => void,
    /** Чи вмикати вивід на щойно під'єднаному екрані самостійно */
    private auto: () => boolean = () => true,
    /** Esc у вікні зали прибирає текст, а не вимикає проєктор посеред служіння */
    private escape: () => void = () => {}
  ) {
    screen.on('display-added', () => (this.auto() ? this.restore() : this.changed()))
    screen.on('display-removed', (_e, d) => {
      this.close(d.id)
      this.changed()
    })
    screen.on('display-metrics-changed', (_e, d) => {
      this.windows.get(d.id)?.win.setBounds(d.bounds)
      this.changed()
    })
  }

  private operatorDisplay(): number {
    const op = this.operator()
    return op ? screen.getDisplayMatching(op.getBounds()).id : screen.getPrimaryDisplay().id
  }

  state(): OutputsState {
    const op = this.operatorDisplay()
    const displays: DisplayInfo[] = screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: d.label || t('outputs.screen', { p0: i + 1 }),
      width: d.size.width,
      height: d.size.height,
      operator: d.id === op,
      role: this.windows.get(d.id)?.role ?? null
    }))
    return { displays, windowOpen: !!this.preview }
  }

  set(displayId: number, role: OutputRole | null): void {
    const display = screen.getAllDisplays().find((d) => d.id === displayId)
    if (!display) return
    // Не закриваємо пульт повноекранним виводом: оператор втратив би керування.
    if (role && displayId === this.operatorDisplay()) return
    this.close(displayId)
    if (role) this.open(display, role)
    const rest = this.saved().filter((s) => s.displayId !== displayId && s.label !== display.label)
    this.persist(role ? [...rest, { displayId, label: display.label, role }] : rest)
    this.changed()
  }

  /** Повертає вивід на екрани, які були ввімкнені минулого разу. */
  restore(): void {
    const op = this.operatorDisplay()
    for (const d of screen.getAllDisplays()) {
      if (d.id === op || this.windows.has(d.id)) continue
      const s =
        this.saved().find((o) => o.displayId === d.id) ?? this.saved().find((o) => o.label !== '' && o.label === d.label)
      if (s) this.open(d, s.role)
    }
    this.changed()
  }

  togglePreview(): void {
    if (this.preview) {
      this.preview.close()
      return
    }
    const win = this.create({ width: 960, height: 540, title: t('outputs.output') })
    win.setAspectRatio(16 / 9)
    this.preview = win
    win.on('closed', () => {
      this.preview = null
      this.sync()
    })
    this.load(win, 'main')
    this.sync()
  }

  closeAll(): void {
    for (const id of [...this.windows.keys()]) this.close(id)
    this.preview?.close()
  }

  private create(options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
    const win = new BrowserWindow({
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      ...options,
      webPreferences: {
        preload: this.preload,
        sandbox: true,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required'
      }
    })
    // Якщо процес вікна впав під час служіння, піднімаємо його: стан зберігає головний процес.
    win.webContents.on('render-process-gone', (_e, d) => {
      if (d.reason !== 'clean-exit' && !win.isDestroyed()) win.webContents.reload()
    })
    return win
  }

  private open(display: Electron.Display, role: OutputRole): void {
    const win = this.create({
      ...display.bounds,
      show: false,
      frame: false,
      movable: false,
      resizable: false,
      minimizable: false,
      skipTaskbar: true,
      hasShadow: false,
      roundedCorners: false,
      enableLargerThanScreen: true
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setBounds(display.bounds)
    win.once('ready-to-show', () => win.showInactive())
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') this.escape()
    })
    this.windows.set(display.id, { win, role })
    win.on('closed', () => {
      if (this.windows.get(display.id)?.win === win) this.windows.delete(display.id)
      this.sync()
    })
    this.load(win, role === 'own' ? `own-${display.id}` : role)
    this.sync()
  }

  private close(displayId: number): void {
    const entry = this.windows.get(displayId)
    this.windows.delete(displayId)
    entry?.win.destroy()
  }

  private sync(): void {
    const active = this.windows.size > 0 || !!this.preview
    if (active && this.blocker === null) this.blocker = powerSaveBlocker.start('prevent-display-sleep')
    if (!active && this.blocker !== null) {
      powerSaveBlocker.stop(this.blocker)
      this.blocker = null
    }
    this.changed()
  }
}
