import { onLangChange, setLang, t } from '../shared/i18n'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, protocol, session, shell, systemPreferences } from 'electron'
import { isWanted, isWantedBook } from '../shared/catalog'
import { defaultSettings, emptyLive } from '../shared/defaults'
import type { AiHeard, BibleFile, ImportedSong, ImportResult, ImportScan, Library, LiveState, MediaItem, OutputRole, Presentation, ScannedBible, SpeechEvent, TranslationInfo } from '../shared/types'
import { parseKeyFile, type KeyMap } from '../shared/keys'
import { mergeSongs } from '../shared/songs'
import { readBackup, restoreBibles, writeBackup } from './backup'
import { Bibles, describe } from './bibles'
import { importPaths } from './import'
import { importFile, MEDIA_EXTENSIONS, removeFile, serve } from './media'
import { closeOwner, lockOwner, markInstance, ownerAnswers } from './instance'
import { migrate } from './migrate'
import { ObsServer } from './obs'
import { Ocr } from './ocr'
import { Ai, AiError } from './ai'
import { KeyFile } from './key'
import { Outputs } from './outputs'
import { HeardSongs } from './heard-songs'
import { readPresentation } from './import/presentation'
import { OfflineModels, OfflineSpeech } from './offline'
import { Recorder } from './recorder'
import { Speech, type SpeechEngine } from './speech'
import { Store } from './store'
import { PAGE, Updates } from './updates'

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
    () => store.data.settings.restoreOutputs,
    () => operator?.webContents.send('escape')
  )

  protocol.handle('svitlo-media', (request) => serve(mediaDir, request))
  // Єдиний дозвіл: звук для вікна оператора, щоб слухати проповідь.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const types = (details as Electron.MediaAccessPermissionRequest).mediaTypes ?? []
    // Список шрифтів комп'ютера потрібен для вибору шрифту в темі.
    if ((permission as string) === 'local-fonts') return cb(wc === operator?.webContents)
    cb(permission === 'media' && wc === operator?.webContents && types.every((t) => t === 'audio'))
  })

  const speechKey = new KeyFile(join(userData, 'speech.key'))
  const aiKey = new KeyFile(join(userData, 'ai.key'))
  const say = (e: SpeechEvent): void => operator?.webContents.send('speech', e)
  const online = new Speech(() => speechKey.get(), say, process.env.SVITLO_SPEECH_URL)
  const models = new OfflineModels(
    join(userData, 'vosk'),
    app.isPackaged ? join(process.resourcesPath, 'vosk') : join(app.getAppPath(), 'vendor/vosk', { darwin: 'mac', win32: 'win' }[process.platform as string] ?? 'linux'),
    (m) => operator?.webContents.send('offline', m)
  )
  const offline = new OfflineSpeech(models, join(__dirname, 'vosk-worker.js'), say)
  let speech: SpeechEngine = online
  const recorder = new Recorder()
  const heardSongs = new HeardSongs()
  ipcMain.handle('speech:has-key', () => speechKey.has())
  ipcMain.handle('speech:set-key', (_e, key: string) => speechKey.set(key))

  const ai = new Ai(() => aiKey.get(), join(userData, 'ai-spent.json'), process.env.SVITLO_AI_URL)
  ipcMain.handle('ai:state', () => ({ hasKey: aiKey.has(), spent: ai.spent() }))
  ipcMain.handle('ai:set-key', async (_e, raw: string) => {
    const key = String(raw).trim()
    // Неправильний ключ не зберігаємо: оператор дізнається одразу, а не на служінні.
    if (key) await ai.check(key)
    return aiKey.set(key)
  })
  ipcMain.handle('ai:read-song', (_e, photos: ArrayBuffer[]) => ai.readSong(photos.map((p) => new Uint8Array(p))))
  ipcMain.handle('ai:tidy-song', (_e, text: string) => ai.tidySong(String(text)))
  ipcMain.handle('ai:find', async (_e, translation: string, query: string) => {
    const list = await Promise.all((await ai.find(String(query))).map((p) => bibles.placed(translation, p, p.sure ? 0.9 : 0.7)))
    return list.filter((x, i) => x !== null && list.findIndex((y) => y?.book === x.book && y.chapter === x.chapter && y.from === x.from) === i)
  })
  ipcMain.handle('ai:listen', async (_e, translation: string, before: string, fresh: string): Promise<AiHeard> => {
    try {
      const near = await heardSongs.near(store.data.songs, `${before} ${fresh}`, 8)
      const r = await ai.listen(store.data.settings.aiListenModel, before, fresh, near.map(({ song, block }) => ({ id: song.id, title: song.title, text: block })))
      const verses = await Promise.all(r.places.map((p) => bibles.placed(translation, p, p.sure ? 0.9 : 0.7)))
      const songs = r.songs.map((id) => ({ songId: id, line: near.find((x) => x.song.id === id)!.block.split('\n')[0], score: 0.8 }))
      return { verses: verses.filter((x) => x !== null), songs }
    } catch (e) {
      // Слухання триває й без ШІ, тому причина йде відповіддю, а не помилкою.
      return { verses: [], songs: [], error: e instanceof Error ? e.message : String(e), retry: !(e instanceof AiError) || e.retry }
    }
  })
  const allowMicrophone = async (): Promise<void> => {
    const fake = app.commandLine.hasSwitch('use-fake-device-for-media-stream')
    if (process.platform === 'darwin' && !fake && !(await systemPreferences.askForMediaAccess('microphone'))) {
      throw new Error(t('app.macosDoesNotAllowListening'))
    }
  }
  ipcMain.handle('speech:start', async () => {
    await allowMicrophone()
    if (store.data.settings.quoteSuggest) void bibles.warmQuotes().catch(console.error)
    speech.stop()
    speech = store.data.settings.speechEngine === 'vosk' ? offline : online
    return speech.start()
  })
  ipcMain.handle('speech:stop', () => speech.stop())
  ipcMain.on('speech:audio', (_e, pcm: ArrayBuffer) => speech.audio(pcm))

  ipcMain.handle('offline:state', () => models.state())
  ipcMain.handle('offline:install', async (_e, source: 'download' | 'file') => {
    if (source === 'download') return models.install()
    const [file] = await pick(t('offline.archive'), ['zip'], false)
    return file ? models.install(file) : models.state()
  })
  ipcMain.handle('offline:remove', () => {
    if (speech === offline) offline.stop()
    return models.remove()
  })
  ipcMain.handle('record:dir', async (): Promise<string | null> => {
    if (!operator) return null
    const r = await dialog.showOpenDialog(operator, { properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })
  ipcMain.handle('record:start', async (_e, rate: number, channels: number) => {
    await allowMicrophone()
    const { recordDir } = store.data.settings
    if (!recordDir) throw new Error(t('audio.chooseFolder'))
    return recorder.start(recordDir, rate, channels)
  })
  ipcMain.on('record:audio', (_e, pcm: ArrayBuffer) => {
    if (!recorder.active) return
    try {
      recorder.write(new Uint8Array(pcm))
    } catch (e) {
      console.error('Запис зупинено', e)
      try {
        recorder.stop()
      } catch {
        // Диск від'єднано: файл уже закрито, решту зробити не можна.
      }
      operator?.webContents.send('record-failed', t('audio.failed', { p0: e instanceof Error ? e.message : e }))
    }
  })
  ipcMain.handle('record:stop', () => recorder.stop())
  ipcMain.handle('songs:heard', (_e, text: string, fresh: number) => heardSongs.find(store.data.songs, text, fresh))
  ipcMain.handle('presentation:import', async (): Promise<Presentation | null> => {
    const images = MEDIA_EXTENSIONS.filter((x) => !['mp4', 'm4v', 'mov', 'webm'].includes(x))
    const files = await pick(t('pres.files'), ['pptx', 'pdf', ...images], true)
    if (!files.length) return null
    const out: Presentation = { title: basename(files[0], extname(files[0])), slides: [], empty: 0, images: [] }
    for (const f of files) {
      if (images.includes(extname(f).slice(1).toLowerCase())) {
        out.images.push(await importFile(mediaDir, f))
        continue
      }
      const { slides, empty } = await readPresentation(f)
      out.slides.push(...slides)
      out.empty += empty
    }
    return out
  })
  const ocr = new Ocr(app.isPackaged ? join(process.resourcesPath, 'ocr') : join(app.getAppPath(), 'vendor/ocr'))
  ipcMain.handle('photo:read', (_e, png: ArrayBuffer) => ocr.read(new Uint8Array(png)))
  ipcMain.handle('photo:pick', async () => {
    const files = await pick(t('app.photos'), ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'gif', 'bmp'], true)
    // Порядок фото це порядок куплетів.
    files.sort((a, b) => a.localeCompare(b, 'uk', { numeric: true }))
    const out: { name: string; data: Uint8Array }[] = []
    for (const f of files) {
      // Фото з iPhone (HEIC) Chromium не читає, а система вміє.
      const data = /\.hei[cf]$/i.test(f)
        ? await nativeImage.createThumbnailFromPath(f, { width: 2600, height: 2600 }).then((x) => x.toPNG(), () => { throw new Error(t('app.noHeic')) })
        : readFileSync(f)
      out.push({ name: basename(f, extname(f)), data })
    }
    return out
  })
  const updates = new Updates(app.getVersion(), app.isPackaged && process.platform === 'win32', (s) => operator?.webContents.send('update', s), process.env.SVITLO_UPDATE_URL)
  ipcMain.handle('update:info', () => ({ current: app.getVersion(), automatic: updates.automatic, state: updates.state }))
  ipcMain.handle('update:check', () => updates.check())
  ipcMain.handle('update:download', () => updates.download())
  ipcMain.handle('update:install', async () => {
    await store.flush()
    updates.install()
  })
  ipcMain.handle('update:page', () => shell.openExternal(PAGE))
  if (app.isPackaged && store.data.settings.checkUpdates) setTimeout(() => void updates.check(true), 10_000)
  ipcMain.handle('keys:export', async (_e, keys: KeyMap): Promise<string | null> => {
    if (!operator) return null
    const r = await dialog.showSaveDialog(operator, { defaultPath: join(app.getPath('documents'), 'svitlo-keys.json'), filters: [{ name: 'JSON', extensions: ['json'] }] })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, JSON.stringify({ svitloKeys: keys }, null, 2))
    return r.filePath
  })
  ipcMain.handle('keys:import', async (): Promise<KeyMap | null> => {
    const [file] = await pick('JSON', ['json'], false)
    if (!file) return null
    let keys: KeyMap | null = null
    try {
      keys = parseKeyFile(JSON.parse(readFileSync(file, 'utf8')))
    } catch {
      // Нижче повідомимо, що це не той файл.
    }
    if (!keys) throw new Error(t('keys.badFile'))
    return keys
  })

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
      list.push({ id: `t${i}`, file: b.source, name, nameEn, lang, license, books: n, chapters, verses, partial, wanted: isWanted(b.source, b.name, b.lang), exists: !!(await bibles.existing(b)) })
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
  ipcMain.handle('bible:chapters', (_e, t: string, b: number) => bibles.chapters(t, b))
  ipcMain.handle('bible:search', (_e, t: string, q: string) => bibles.searchAll(t, q))
  ipcMain.handle('bible:parallel', (_e, t: string, s: string, b: number, c: number) => bibles.parallel(t, s, b, c))
  ipcMain.handle('bible:quotes', (_e, t: string, text: string, fresh: number, place?: { book: number; chapter: number | null }) => bibles.findQuotes(t, text, fresh, place))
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
      recorder.stop()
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
    // На Mac програма живе й без вікна: повторний запуск має відкрити його, а не мовчки закритися.
    if (!operator) return createOperator()
    if (operator.isMinimized()) operator.restore()
    operator.focus()
  })

  // Допис бібліотеки перед виходом. Повторний app.quit() звідси Electron ігнорує, тому exit.
  app.on('will-quit', (e) => {
    e.preventDefault()
    speech.stop()
    try {
      recorder.stop()
    } catch (e) {
      // Диск із записом від'єднано: вихід це не має зупинити.
      console.error(e)
    }
    obs.close()
    void store.flush().finally(() => app.exit(0))
  })
}

/** Замок тримає інша копія. Нова версія відповість сама, а стара може працювати без вікна: тоді мовчати не можна. */
async function alreadyRunning(): Promise<void> {
  const userData = app.getPath('userData')
  if (ownerAnswers(userData)) return app.exit(0)
  const pid = lockOwner(userData)
  const { response } = process.env.SVITLO_TAKEOVER
    ? { response: 0 }
    : await dialog.showMessageBox({
        type: 'warning', message: t('app.oldRunning'), detail: t(pid ? 'app.oldRunningClose' : 'app.oldRunningManual'),
        buttons: pid ? [t('app.closeOld'), t('dialogs.cancel')] : [t('main.close')], defaultId: 0, cancelId: pid ? 1 : 0, noLink: true
      })
  if (pid && response === 0) {
    if (await closeOwner(pid)) app.relaunch()
    else dialog.showErrorBox(t('app.oldRunning'), t('app.oldRunningManual'))
  }
  app.exit(0)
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
  void app.whenReady().then(() => {
    markInstance(app.getPath('userData'))
    start()
  })
} else {
  void app.whenReady().then(alreadyRunning)
}
