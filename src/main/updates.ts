import { t } from '../shared/i18n'
import type { UpdateState } from '../shared/types'

const REPO = 'vlasikdavid/COPY'
export const PAGE = `https://github.com/${REPO}/releases/latest`

/** «0.10.0» новіша за «0.9.3». Нечислове вважаємо старішим: краще не запропонувати, ніж запропонувати зайве. */
export function newer(a: string, b: string): boolean {
  const parts = (v: string): number[] | null => (/^v?\d+(\.\d+)*$/.test(v) ? v.replace(/^v/, '').split('.').map(Number) : null)
  const x = parts(a)
  const y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** На GitHub ще немає жодного випуску. Для electron-updater це помилка, для оператора ні: новішої версії просто немає. */
export const noReleases = (e: unknown): boolean => e instanceof Error && e.message.startsWith('No published versions on GitHub')

/**
 * Оновлення з GitHub Releases. Нічого не завантажується і не перезапускається без натискання оператора:
 * посеред служіння програма не має жити власним життям.
 * Windows оновлюється сама. macOS дозволяє це лише програмам із платним підписом Apple, там відкриваємо сторінку.
 */
export class Updates {
  state: UpdateState = { status: 'idle' }
  private updater: import('electron-updater').AppUpdater | null = null

  constructor(
    private version: string,
    /** Чи вміє ця збірка замінити саму себе */
    readonly automatic: boolean,
    private changed: (s: UpdateState) => void,
    /** Адреса тестового сервера; приймається лише локальна */
    private testUrl = ''
  ) {
    if (testUrl && !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(testUrl)) this.testUrl = ''
  }

  private set(state: UpdateState): UpdateState {
    this.state = state
    this.changed(state)
    return state
  }

  private async load(): Promise<import('electron-updater').AppUpdater> {
    if (!this.updater) {
      const m = await import('electron-updater')
      const u = (m.autoUpdater ?? m.default.autoUpdater) as import('electron-updater').AppUpdater
      u.autoDownload = false
      u.autoInstallOnAppQuit = false
      u.logger = null
      if (this.testUrl) u.setFeedURL({ provider: 'generic', url: this.testUrl })
      u.on('error', (e) => console.error('Оновлення:', e.message))
      u.on('download-progress', (p) => this.set({ status: 'downloading', version: this.state.version, progress: p.percent / 100 }))
      this.updater = u
    }
    return this.updater
  }

  /** quiet: перевірка після запуску, про невдачу мовчимо. */
  async check(quiet = false): Promise<UpdateState> {
    if (['checking', 'downloading', 'ready'].includes(this.state.status)) return this.state
    this.set({ status: 'checking' })
    try {
      let version: string | null
      if (this.automatic) version = (await (await this.load()).checkForUpdates())?.updateInfo.version ?? null
      else {
        const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) })
        // 404: жодного випуску ще немає
        if (!r.ok && r.status !== 404) throw new Error(String(r.status))
        version = r.ok ? String(((await r.json()) as { tag_name: string }).tag_name).replace(/^v/, '') : null
      }
      return this.set(version && newer(version, this.version) ? { status: 'available', version } : { status: 'none' })
    } catch (e) {
      if (noReleases(e)) return this.set({ status: 'none' })
      console.error('Оновлення:', e instanceof Error ? e.message : e)
      return this.set(quiet ? { status: 'idle' } : { status: 'error', message: t('update.noConnection') })
    }
  }

  async download(): Promise<UpdateState> {
    const { version } = this.state
    if (!this.automatic || this.state.status !== 'available') return this.state
    this.set({ status: 'downloading', version, progress: 0 })
    try {
      // Файл звіряється з контрольною сумою SHA-512 з опису випуску.
      await (await this.load()).downloadUpdate()
      return this.set({ status: 'ready', version })
    } catch (e) {
      console.error('Оновлення:', e instanceof Error ? e.message : e)
      return this.set({ status: 'error', message: t('update.failed') })
    }
  }

  /** Закриває програму, замінює файли без питань інсталятора й відкриває знову. */
  install(): void {
    if (this.state.status === 'ready') this.updater?.quitAndInstall(true, true)
  }
}
