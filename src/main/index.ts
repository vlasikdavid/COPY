import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session } from 'electron'
import { emptyLive } from '../shared/defaults'
import type { ImportResult, Library, LiveState, MediaItem, OutputRole, TranslationInfo } from '../shared/types'
import { Bibles } from './bibles'
import { importPaths } from './import'
import { importFile, MEDIA_EXTENSIONS, removeFile, serve } from './media'
import { Outputs } from './outputs'
import { Store } from './store'

protocol.registerSchemesAsPrivileged([
  { scheme: 'svitlo-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
])

let operator: BrowserWindow | null = null

function load(win: BrowserWindow, page: 'index' | 'output', role?: OutputRole): void {
  const dev = process.env.ELECTRON_RENDERER_URL
  const hash = role ? `#${role}` : ''
  if (dev && !app.isPackaged) void win.loadURL(`${dev}/${page}.html${hash}`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`), role ? { hash: role } : undefined)
}

function start(): void {
  const userData = app.getPath('userData')
  const mediaDir = join(userData, 'media')
  const store = new Store(join(userData, 'library.json'))
  const bibles = new Bibles(
    app.isPackaged ? join(process.resourcesPath, 'bibles') : join(app.getAppPath(), 'resources/bibles'),
    join(userData, 'bibles')
  )
  const preload = join(__dirname, '../preload/index.js')

  let live: LiveState = {
    ...emptyLive,
    transition: store.data.settings.transition,
    transitionMs: store.data.settings.transitionMs
  }
  let alertTimeout: NodeJS.Timeout | undefined

  const broadcast = (channel: string, payload: unknown): void => {
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, payload)
  }

  const updateLive = (patch: Partial<LiveState>): void => {
    live = { ...live, ...patch }
    if ('alert' in patch) {
      clearTimeout(alertTimeout)
      if (live.alert && live.alert.seconds > 0) {
        alertTimeout = setTimeout(() => updateLive({ alert: null }), live.alert.seconds * 1000)
      }
    }
    broadcast('live', live)
  }

  const outputs = new Outputs(
    () => operator,
    preload,
    (win, role) => load(win, 'output', role),
    () => store.data.settings.outputs,
    (list) => void store.save({ settings: { ...store.data.settings, outputs: list } }),
    () => broadcast('outputs', outputs.state())
  )

  protocol.handle('svitlo-media', (request) => serve(mediaDir, request))
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, cb) => cb(false))

  const pick = async (name: string, extensions: string[], multi: boolean): Promise<string[]> => {
    if (!operator) return []
    const r = await dialog.showOpenDialog(operator, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name, extensions }]
    })
    return r.canceled ? [] : r.filePaths
  }

  ipcMain.handle('library:load', () => store.data)
  ipcMain.handle('library:save', (_e, patch: Partial<Library>) => {
    // Список екранів веде головний процес, інтерфейс не має його перезаписувати.
    if (patch.settings) patch.settings = { ...patch.settings, outputs: store.data.settings.outputs }
    return store.save(patch)
  })
  ipcMain.handle('modules:import', async (_e, source: 'songs' | 'bible' | 'folder'): Promise<ImportResult | null> => {
    let paths: string[] = []
    if (source === 'songs') paths = await pick('Пісні та пісенники', ['vbm', 'txt', 'zip'], true)
    else if (source === 'bible') paths = await pick('Переклади Біблії', ['sqlite3', 'SQLite3', 'zip', 'ini', 'json'], true)
    else if (operator) {
      const r = await dialog.showOpenDialog(operator, { properties: ['openDirectory'], message: 'Виберіть теку VisioBible або її теку Modules' })
      paths = r.canceled ? [] : r.filePaths
    }
    if (!paths.length) return null
    const found = await importPaths(paths)
    const translations: TranslationInfo[] = []
    for (const b of found.bibles) translations.push(await bibles.add(b))
    return { songs: found.songs, translations, failed: found.failed }
  })
  ipcMain.handle('bible:remove', (_e, id: string) => bibles.remove(id))
  ipcMain.handle('media:import', async () => {
    const out: MediaItem[] = []
    for (const f of await pick('Зображення та відео', MEDIA_EXTENSIONS, true)) out.push(await importFile(mediaDir, f))
    return out
  })
  ipcMain.handle('media:delete', (_e, file: string) => removeFile(mediaDir, file))
  ipcMain.handle('bible:list', () => bibles.list())
  ipcMain.handle('bible:chapter', (_e, t: string, b: number, c: number) => bibles.chapter(t, b, c))
  ipcMain.handle('bible:search', (_e, t: string, q: string) => bibles.search(t, q))
  // Не window.confirm: у Windows після нього поля вводу в Electron втрачають фокус.
  ipcMain.handle('confirm', async (_e, message: string, action: string) => {
    if (!operator) return false
    const r = await dialog.showMessageBox(operator, {
      type: 'question', message, buttons: [action, 'Скасувати'], defaultId: 1, cancelId: 1, noLink: true
    })
    return r.response === 0
  })
  ipcMain.handle('live:get', () => live)
  ipcMain.handle('live:update', (_e, patch: Partial<LiveState>) => updateLive(patch))
  ipcMain.handle('outputs:get', () => outputs.state())
  ipcMain.handle('outputs:set', (_e, id: number, role: OutputRole | null) => outputs.set(id, role))
  ipcMain.handle('outputs:window', () => outputs.togglePreview())

  const createOperator = (): void => {
    operator = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 1080,
      minHeight: 680,
      title: 'Світло',
      autoHideMenuBar: true,
      backgroundColor: '#1a1922',
      // Поза Mac перевірка правопису завантажує словники з мережі.
      webPreferences: { preload, sandbox: true, backgroundThrottling: false, spellcheck: process.platform === 'darwin' }
    })
    operator.on('moved', () => broadcast('outputs', outputs.state()))
    operator.on('closed', () => {
      operator = null
      outputs.closeAll()
    })
    load(operator, 'index')
    outputs.restore()
  }

  createOperator()
  app.on('activate', () => {
    if (!operator) createOperator()
  })
  app.on('second-instance', () => {
    if (operator?.isMinimized()) operator.restore()
    operator?.focus()
  })

  // Допис бібліотеки перед виходом. Повторний app.quit() звідси Electron ігнорує, тому exit.
  app.on('will-quit', (e) => {
    e.preventDefault()
    void store.flush().finally(() => app.exit(0))
  })
}

app.on('web-contents-created', (_e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', (e) => e.preventDefault())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

if (app.requestSingleInstanceLock()) {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu', label: 'Редагування' },
      {
        label: 'Вигляд',
        submenu: [
          { role: 'zoomIn', label: 'Збільшити' },
          { role: 'zoomOut', label: 'Зменшити' },
          { role: 'resetZoom', label: 'Звичайний розмір' },
          { role: 'togglefullscreen', label: 'На весь екран' }
        ]
      },
      { role: 'windowMenu', label: 'Вікно' }
    ])
  )
  app.setAppUserModelId('ua.svitlo.app')
  void app.whenReady().then(start)
} else {
  app.quit()
}
