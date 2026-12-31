import { contextBridge, ipcRenderer } from 'electron'
import type { SvitloApi } from '../shared/types'

function listen<T>(channel: string, cb: (payload: T) => void): () => void {
  const fn = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.removeListener(channel, fn)
}

const api: SvitloApi = {
  loadLibrary: () => ipcRenderer.invoke('library:load'),
  saveLibrary: (patch) => ipcRenderer.invoke('library:save', patch),
  scanModules: (source) => ipcRenderer.invoke('modules:scan', source),
  commitImport: (ids) => ipcRenderer.invoke('modules:commit', ids),
  notices: () => ipcRenderer.invoke('notices'),
  importMedia: () => ipcRenderer.invoke('media:import'),
  deleteMedia: (file) => ipcRenderer.invoke('media:delete', file),
  translations: () => ipcRenderer.invoke('bible:list'),
  removeTranslation: (id) => ipcRenderer.invoke('bible:remove', id),
  chapter: (t, b, c) => ipcRenderer.invoke('bible:chapter', t, b, c),
  chapters: (t, b) => ipcRenderer.invoke('bible:chapters', t, b),
  searchBible: (t, q) => ipcRenderer.invoke('bible:search', t, q),
  parallel: (t, s, b, c) => ipcRenderer.invoke('bible:parallel', t, s, b, c),
  findQuotes: (t, text, fresh, place) => ipcRenderer.invoke('bible:quotes', t, text, fresh, place),
  findSongs: (text, fresh) => ipcRenderer.invoke('songs:heard', text, fresh),
  offlineModel: () => ipcRenderer.invoke('offline:state'),
  installOffline: (source) => ipcRenderer.invoke('offline:install', source),
  removeOffline: () => ipcRenderer.invoke('offline:remove'),
  onOffline: (cb) => listen('offline', cb),
  chooseRecordDir: () => ipcRenderer.invoke('record:dir'),
  startRecording: (rate, channels) => ipcRenderer.invoke('record:start', rate, channels),
  recordAudio: (pcm) => ipcRenderer.send('record:audio', pcm),
  stopRecording: () => ipcRenderer.invoke('record:stop'),
  onRecordFailed: (cb) => listen('record-failed', cb),
  updateInfo: () => ipcRenderer.invoke('update:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openUpdatePage: () => ipcRenderer.invoke('update:page'),
  onUpdate: (cb) => listen('update', cb),
  onEscape: (cb) => listen('escape', cb),
  pickPhotos: () => ipcRenderer.invoke('photo:pick'),
  readPhoto: (png) => ipcRenderer.invoke('photo:read', png),
  importPresentation: () => ipcRenderer.invoke('presentation:import'),
  exportKeys: (keys) => ipcRenderer.invoke('keys:export', keys),
  importKeys: () => ipcRenderer.invoke('keys:import'),
  aiState: () => ipcRenderer.invoke('ai:state'),
  setAiKey: (key) => ipcRenderer.invoke('ai:set-key', key),
  aiReadSong: (photos) => ipcRenderer.invoke('ai:read-song', photos),
  aiTidySong: (text) => ipcRenderer.invoke('ai:tidy-song', text),
  aiFind: (t, q) => ipcRenderer.invoke('ai:find', t, q),
  aiListen: (t, before, fresh) => ipcRenderer.invoke('ai:listen', t, before, fresh),
  hasSpeechKey: () => ipcRenderer.invoke('speech:has-key'),
  setSpeechKey: (key) => ipcRenderer.invoke('speech:set-key', key),
  startSpeech: () => ipcRenderer.invoke('speech:start'),
  stopSpeech: () => ipcRenderer.invoke('speech:stop'),
  speechAudio: (pcm) => ipcRenderer.send('speech:audio', pcm),
  onSpeech: (cb) => listen('speech', cb),
  backup: () => ipcRenderer.invoke('backup:save'),
  restore: () => ipcRenderer.invoke('backup:restore'),
  openDataFolder: () => ipcRenderer.invoke('data:open'),
  confirm: (message, action) => ipcRenderer.invoke('confirm', message, action),
  getLive: () => ipcRenderer.invoke('live:get'),
  updateLive: (patch) => ipcRenderer.invoke('live:update', patch),
  onLive: (cb) => listen('live', cb),
  getOutputs: () => ipcRenderer.invoke('outputs:get'),
  setOutput: (id, role) => ipcRenderer.invoke('outputs:set', id, role),
  toggleOutputWindow: () => ipcRenderer.invoke('outputs:window'),
  onOutputs: (cb) => listen('outputs', cb)
}

contextBridge.exposeInMainWorld('svitlo', api)
