import { onLangChange, setLang, t } from '../shared/i18n'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, safeStorage, session, shell, systemPreferences } from 'electron'
import { isWanted, isWantedBook } from '../shared/catalog'
import { defaultSettings, emptyLive } from '../shared/defaults'
import type { BibleFile, ImportedSong, ImportResult, ImportScan, Library, LiveState, MediaItem, OutputRole, PickedPresentation, ScannedBible, SpeechModel, TranslationInfo } from '../shared/types'
import { mergeSongs } from '../shared/songs'
import { readBackup, restoreBibles, writeBackup } from './backup'
import { Bibles, describe } from './bibles'
import { importPaths } from './import'
import { importFile, MEDIA_EXTENSIONS, removeFile, serve } from './media'
import { migrate } from './migrate'
import { SongQuotes, type Near } from './quotes'
import { ObsServer } from './obs'
import { writeSafe } from './files'
import { readPresentation } from './presentation'
import { Models } from './models'
import { WavWriter } from './recording'
import { Outputs } from './outputs'
import { Speech } from './speech'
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

function buildMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
      { role: 'editMenu', label: t('app.edit') },
      {
        label: t('app.viewMenu'),
        submenu: [
          { role: 'zoomIn', label: t('app.zoomIn') },
          { role: 'zoomOut', label: t('app.zoomOut') },
          { role: 'resetZoom', label: t('app.actualSize') },
          { role: 'togglefullscreen', label: t('app.fullScreen') }
        ]
      },
      { role: 'windowMenu', label: t('app.window') }
    ])
  )
}

function start(): void {
  const userData = app.getPath('userData')
  const mediaDir = join(userData, 'media')
  const notices: string[] = []
  const moved = migrate(userData)
  if (moved?.from.length) notices.push(t('app.dataFromTheOldFolder', { p0: moved.songs, p1: moved.bibles }))
  if (moved?.errors.length) notices.push(t('app.couldNotMoveDataFrom', { p0: moved.errors.join('; ') }))
  const store = new Store(userData)
  if (store.recovered) notices.push(t('app.songsRestoredFromTheBackup', { p0: store.recovered }))
  setLang(store.data.settings.lang)
  buildMenu()
  onLangChange(buildMenu)
  store.settle().catch((e) => notices.push(t('app.couldNotSaveTheSongs', { p0: e instanceof Error ? e.message : e })))
  /** Прочитане під час перегляду чекає тут на підтвердження оператора. */
  const scanned = new Map<string, { songs?: ImportedSong[]; bible?: Omit<BibleFile, 'id'> }>()
  const bibles = new Bibles(
    app.isPackaged ? join(process.resourcesPath, 'bibles') : join(app.getAppPath(), 'resources/bibles'),
    join(userData, 'bibles')
  )
  const preload = join(__dirname, '../preload/index.js')

  let live: LiveState = {
    ...emptyLive,
    transition: store.data.settings.transition,
    transitionMs: store.data.settings.transitionMs,
    layout: store.data.settings.layout,
    stage: store.data.settings.stage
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
    obs.push()
  }
  const obs = new ObsServer(() => live)

  const outputs = new Outputs(
    () => operator,
    preload,
    (win, role) => load(win, 'output', role),
    () => store.data.settings.outputs,
    (list) => void store.save({ settings: { ...store.data.settings, outputs: list } }),
    () => broadcast('outputs', outputs.state()),
    () => store.data.settings.restoreOutputs
  )

  protocol.handle('svitlo-media', (request) => serve(new URL(request.url).host === 'model' ? join(userData, 'models') : mediaDir, request))
  // Єдиний дозвіл: звук для вікна оператора, щоб слухати проповідь.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const types = (details as Electron.MediaAccessPermissionRequest).mediaTypes ?? []
    // local-fonts: перелік шрифтів комп'ютера для тем.
    cb(wc === operator?.webContents && ((permission === 'media' && types.every((t) => t === 'audio')) || (permission as string) === 'local-fonts'))
  })

  // Ключ шифрує система (Keychain на Mac, DPAPI на Windows). Якщо шифрування немає, він живе лише до закриття.
  const keyFile = join(userData, 'speech.key')
  let speechKey: string | null = null
  try {
    if (existsSync(keyFile)) speechKey = safeStorage.decryptString(readFileSync(keyFile))
  } catch (e) {
    console.error('Не вдалося розшифрувати ключ', e)
  }
  const speech = new Speech(
    () => speechKey,
    (e) => operator?.webContents.send('speech', e),
    process.env.SVITLO_SPEECH_URL
  )
  ipcMain.handle('speech:has-key', () => !!speechKey)
  ipcMain.handle('speech:set-key', (_e, key: string) => {
    speechKey = String(key).trim() || null
    if (speechKey && safeStorage.isEncryptionAvailable()) {
      writeFileSync(keyFile, safeStorage.encryptString(speechKey), { mode: 0o600 })
      return { stored: true }
    }
    rmSync(keyFile, { force: true })
    return { stored: false }
  })
  const songQuotes = new SongQuotes(() => store.data.songs)
  const askMicrophone = async (): Promise<void> => {
    const fake = app.commandLine.hasSwitch('use-fake-device-for-media-stream')
    if (process.platform === 'darwin' && !fake && !(await systemPreferences.askForMediaAccess('microphone'))) {
      throw new Error(t('app.macosDoesNotAllowListening'))
    }
  }
  const warmSearch = (): void => {
    if (store.data.settings.quoteSuggest) void bibles.warmQuotes().catch(console.error)
    if (store.data.settings.songSuggest) void songQuotes.warm().catch(console.error)
  }
  ipcMain.handle('mic:ask', async () => {
    await askMicrophone()
    warmSearch()
  })
  ipcMain.handle('speech:start', async () => {
    await askMicrophone()
    warmSearch()
    return speech.start()
  })
  const models = new Models(join(userData, 'models'))
  models.tidy()
  ipcMain.handle('models:list', () => models.list())
  ipcMain.handle('models:download', (_e, m: SpeechModel) => models.download(m, (share) => operator?.webContents.send('models:progress', share)))
  ipcMain.handle('models:cancel', () => models.cancel())
  ipcMain.handle('models:install', async (_e, m: SpeechModel) => {
    const [zip] = await pick('Vosk', ['zip'], false)
    if (zip) await models.install(m, zip)
    return !!zip
  })
  ipcMain.handle('models:remove', (_e, m: SpeechModel) => models.remove(m))

  const recording = new WavWriter()
  const chooseFolder = async (): Promise<string | null> => {
    if (!operator) return null
    const r = await dialog.showOpenDialog(operator, { properties: ['openDirectory', 'createDirectory'], message: t('rec.folder') })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  }
  ipcMain.handle('folder:choose', chooseFolder)
  ipcMain.handle('rec:start', async (_e, rate: number, channels: number) => {
    let folder = store.data.settings.recordFolder
    if (!folder) {
      folder = (await chooseFolder()) ?? ''
      if (!folder) return null
      await store.save({ settings: { ...store.data.settings, recordFolder: folder } })
      operator?.webContents.send('rec:folder', folder)
    }
    return recording.start(folder, rate, channels)
  })
  let recordingFailed = false
  ipcMain.on('rec:data', (_e, pcm: ArrayBuffer) => {
    const error = recording.write(pcm)
    if (error && !recordingFailed) {
      operator?.webContents.send('rec:error', error.message)
      void recording.stop().catch(() => {})
    }
    recordingFailed = !!error
  })
  ipcMain.handle('rec:stop', () => recording.stop())
  ipcMain.handle('speech:stop', () => speech.stop())
  ipcMain.on('speech:audio', (_e, pcm: ArrayBuffer) => speech.audio(pcm))

  const pick = async (name: string, extensions: string[], multi: boolean): Promise<string[]> => {
    if (!operator) return []
    const r = await dialog.showOpenDialog(operator, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name, extensions }]
    })
    return r.canceled ? [] : r.filePaths
  }

  ipcMain.handle('library:load', () => store.data)
  ipcMain.handle('library:save', async (_e, patch: Partial<Library>) => {
    // Список екранів веде головний процес, інтерфейс не має його перезаписувати.
    if (patch.settings) patch.settings = { ...patch.settings, outputs: store.data.settings.outputs }
    if (patch.settings) setLang(patch.settings.lang)
    await store.save(patch)
    if (patch.settings) await obs.set(patch.settings.obs, patch.settings.obsPort)
  })
  ipcMain.handle('modules:scan', async (_e, source: 'songs' | 'bible' | 'folder'): Promise<ImportScan | null> => {
    let paths: string[] = []
    if (source === 'songs') paths = await pick(t('app.songsAndSongbooks'), ['vbm', 'txt', 'zip', 'json'], true)
    else if (source === 'bible') paths = await pick(t('dialogs.bibleTranslations'), ['sqlite3', 'SQLite3', 'zip', 'ini', 'json'], true)
    else if (operator) {
      const r = await dialog.showOpenDialog(operator, { properties: ['openDirectory'], message: t('app.chooseTheVisiobibleFolderOr') })
      paths = r.canceled ? [] : r.filePaths
    }
    if (!paths.length) return null
    const found = await importPaths(paths)
    scanned.clear()
    const books = found.books.map((b, i) => {
      scanned.set(`b${i}`, { songs: b.songs })
      return { id: `b${i}`, file: b.file, name: b.name, lang: b.lang, count: b.songs.length, wanted: isWantedBook(b.file, b.name, b.lang) }
    })
    const list: ScannedBible[] = []
    for (const [i, b] of found.bibles.entries()) {
      scanned.set(`t${i}`, { bible: b })
      const { name, nameEn, lang, license, books: n, chapters, verses, partial } = describe({ id: '', ...b }, true)
      list.push({ id: `t${i}`, file: b.source, name, nameEn, lang, license, books: n, chapters, verses, partial, wanted: isWanted(b.source, b.name), exists: !!(await bibles.existing(b)) })
    }
    return { books, bibles: list, failed: found.failed }
  })
  ipcMain.handle('modules:commit', async (_e, ids: string[]): Promise<ImportResult> => {
    const chosen = ids.flatMap((id) => scanned.get(id) ?? [])
    const translations: TranslationInfo[] = []
    for (const c of chosen) if (c.bible) translations.push(await bibles.add(c.bible))
    const { added, duplicates } = mergeSongs(store.data.songs, chosen.flatMap((c) => c.songs ?? []), randomUUID)
    if (added.length) await store.save({ songs: [...store.data.songs, ...added] })
    if (translations.length) void bibles.warm().catch(console.error)
    scanned.clear()
    return { songs: store.data.songs, added: added.length, duplicates, translations }
  })
  ipcMain.handle('backup:save', async (): Promise<string | null> => {
    if (!operator) return null
    const r = await dialog.showSaveDialog(operator, {
      defaultPath: join(app.getPath('documents'), `Svitlo ${new Date().toISOString().slice(0, 10)}.svitlo`),
      filters: [{ name: 'Svitlo', extensions: ['svitlo'] }]
    })
    if (r.canceled || !r.filePath) return null
    await writeBackup(r.filePath, store.data, join(userData, 'bibles'))
    return r.filePath
  })
  ipcMain.handle('backup:restore', async (): Promise<Library | null> => {
    const [path] = await pick('Svitlo', ['svitlo'], false)
    if (!path) return null
    const copy = readBackup(path)
    // Помилково вибрану копію можна буде скасувати.
    mkdirSync(join(userData, 'backups'), { recursive: true })
    await writeBackup(join(userData, 'backups', `before-restore-${Date.now()}.svitlo`), store.data, join(userData, 'bibles'))
    await restoreBibles(join(userData, 'bibles'), copy.bibles)
    bibles.forget()
    // Екрани належать цьому комп'ютеру, а не копії.
    const settings = { ...defaultSettings, ...copy.library.settings, outputs: store.data.settings.outputs }
    await store.save({ ...copy.library, settings })
    setLang(settings.lang)
    void bibles.warm().catch(console.error)
    return store.data
  })
  ipcMain.handle('data:open', async () => {
    const error = await shell.openPath(userData)
    if (error) throw new Error(error)
  })
  ipcMain.handle('text:save', async (_e, name: string, text: string) => {
    if (!operator) return false
    const r = await dialog.showSaveDialog(operator, { defaultPath: join(app.getPath('documents'), basename(name)), filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return false
    await writeSafe(r.filePath, text)
    return true
  })
  ipcMain.handle('text:open', async () => {
    const [path] = await pick('JSON', ['json'], false)
    return path ? readFileSync(path, 'utf8') : null
  })
  ipcMain.handle('presentation:pick', async (): Promise<PickedPresentation | null> => {
    const paths = await pick(t('song.presentation'), ['pptx', 'pdf', 'png', 'jpg', 'jpeg', 'webp'], true)
    if (!paths.length) return null
    const name = basename(paths[0], extname(paths[0]))
    if (/\.pptx$/i.test(paths[0])) return { kind: 'text', name, slides: readPresentation(paths[0]) }
    if (/\.pdf$/i.test(paths[0])) return { kind: 'pdf', name, data: readFileSync(paths[0]) }
    const media: MediaItem[] = []
    for (const p of paths.sort((a, b) => a.localeCompare(b, 'uk', { numeric: true }))) if (/\.(png|jpe?g|webp)$/i.test(p)) media.push(await importFile(mediaDir, p))
    return { kind: 'images', name, media }
  })
  ipcMain.handle('notices', () => notices.splice(0))
  ipcMain.handle('bible:remove', (_e, id: string) => bibles.remove(id))
  ipcMain.handle('media:import', async () => {
    const out: MediaItem[] = []
    for (const f of await pick(t('app.imagesAndVideos'), MEDIA_EXTENSIONS, true)) out.push(await importFile(mediaDir, f))
    return out
  })
  ipcMain.handle('media:delete', (_e, file: string) => removeFile(mediaDir, file))
  ipcMain.handle('bible:list', () => bibles.list())
  ipcMain.handle('bible:chapter', (_e, t: string, b: number, c: number) => bibles.chapter(t, b, c))
  ipcMain.handle('bible:search', (_e, t: string, q: string) => bibles.searchAll(t, q))
  ipcMain.handle('bible:parallel', (_e, t: string, s: string, b: number, c: number) => bibles.parallel(t, s, b, c))
  ipcMain.handle('bible:quotes', (_e, t: string, text: string, fresh: number, near?: Near) => bibles.findQuotes(t, text, fresh, near))
  ipcMain.handle('bible:closest', (_e, t: string, b: number, c: number, from: number, to: number, text: string) => bibles.closest(t, b, c, from, to, text))
  ipcMain.handle('songs:heard', (_e, text: string, fresh: number) => songQuotes.find(text, fresh))
  // Не window.confirm: у Windows після нього поля вводу в Electron втрачають фокус.
  ipcMain.handle('confirm', async (_e, message: string, action: string) => {
    if (!operator) return false
    const r = await dialog.showMessageBox(operator, {
      type: 'question', message, buttons: [action, t('dialogs.cancel')], defaultId: 1, cancelId: 1, noLink: true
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
      speech.stop()
      void recording.stop().catch(console.error)
      outputs.closeAll()
    })
    load(operator, 'index')
    if (store.data.settings.restoreOutputs) outputs.restore()
  }

  createOperator()
  // Після того як вікно відкрилося: індекс не має затримувати запуск.
  setTimeout(() => void bibles.warm().catch(console.error), 1500)
  if (store.data.settings.obs) obs.set(true, store.data.settings.obsPort).catch((e) => console.error(e))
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
    speech.stop()
    obs.close()
    void Promise.allSettled([store.flush(), recording.stop()]).finally(() => app.exit(0))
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
  app.setAppUserModelId('ua.svitlo.app')
  void app.whenReady().then(start)
} else {
  app.quit()
}
