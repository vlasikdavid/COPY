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
  searchBible: (t, q) => ipcRenderer.invoke('bible:search', t, q),
  parallel: (t, s, b, c) => ipcRenderer.invoke('bible:parallel', t, s, b, c),
  findQuotes: (t, text, fresh, near) => ipcRenderer.invoke('bible:quotes', t, text, fresh, near),
  closest: (t, b, c, from, to, text) => ipcRenderer.invoke('bible:closest', t, b, c, from, to, text),
  findSongs: (text, fresh) => ipcRenderer.invoke('songs:heard', text, fresh),
  hasSpeechKey: () => ipcRenderer.invoke('speech:has-key'),
  setSpeechKey: (key) => ipcRenderer.invoke('speech:set-key', key),
  startSpeech: () => ipcRenderer.invoke('speech:start'),
  stopSpeech: () => ipcRenderer.invoke('speech:stop'),
  speechAudio: (pcm) => ipcRenderer.send('speech:audio', pcm),
  askMicrophone: () => ipcRenderer.invoke('mic:ask'),
  speechModels: () => ipcRenderer.invoke('models:list'),
  downloadModel: (m) => ipcRenderer.invoke('models:download', m),
  cancelModel: () => ipcRenderer.invoke('models:cancel'),
  installModel: (m) => ipcRenderer.invoke('models:install', m),
  removeModel: (m) => ipcRenderer.invoke('models:remove', m),
  onModelProgress: (cb) => listen('models:progress', cb),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  startRecording: (rate, channels) => ipcRenderer.invoke('rec:start', rate, channels),
  recordingData: (pcm) => ipcRenderer.send('rec:data', pcm),
  stopRecording: () => ipcRenderer.invoke('rec:stop'),
  onRecordingError: (cb) => listen('rec:error', cb),
  onSpeech: (cb) => listen('speech', cb),
  saveText: (name, text) => ipcRenderer.invoke('text:save', name, text),
  openText: () => ipcRenderer.invoke('text:open'),
  pickPresentation: () => ipcRenderer.invoke('presentation:pick'),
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
