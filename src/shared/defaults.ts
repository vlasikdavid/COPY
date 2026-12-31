import { stagePreset } from './stage'
import { defaultTimer } from './timer'
import type { Library, LiveState, Settings, Theme } from './types'

const base: Omit<Theme, 'id' | 'name' | 'background'> = {
  dim: 0,
  textColor: '#ffffff',
  font: 'sans',
  size: 9,
  bold: true,
  uppercase: false,
  align: 'center',
  position: 'center'
}

export const defaultThemes: Theme[] = [
  { ...base, id: 'black', name: 'Чорна', background: { kind: 'color', color: '#000000' } },
  { ...base, id: 'dawn', name: 'Світанок', background: { kind: 'gradient', from: '#2b1b3d', to: '#a4502f' } },
  { ...base, id: 'river', name: 'Ріка', background: { kind: 'gradient', from: '#08283b', to: '#1c6a6b' } },
  { ...base, id: 'field', name: 'Поле', background: { kind: 'gradient', from: '#17301f', to: '#6d7a2c' } },
  {
    ...base,
    id: 'page',
    name: 'Сторінка',
    background: { kind: 'color', color: '#f4efe4' },
    textColor: '#2a2320',
    font: 'serif',
    bold: false
  },
  {
    ...base,
    id: 'scripture',
    name: 'Писання',
    background: { kind: 'gradient', from: '#14182c', to: '#33406b' },
    font: 'serif',
    bold: false,
    size: 8,
    align: 'left'
  }
]

export const defaultSettings: Settings = {
  lang: 'uk',
  transition: 'fade',
  transitionMs: 400,
  songThemeId: 'dawn',
  bibleThemeId: 'scripture',
  idleThemeId: null,
  idleMediaId: null,
  translation: 'kp',
  safeMode: false,
  outputs: [],
  secondTranslation: null,
  secondLayout: 'rows',
  maxLines: 8,
  maxChars: 320,
  speechMode: 'suggest',
  speechEngine: 'deepgram',
  speechDevice: '',
  speechNoise: false,
  quoteSuggest: false,
  songSuggest: false,
  aiSongs: true,
  aiSearch: true,
  aiListen: true,
  aiListenModel: 'best',
  allChannels: false,
  recordDir: '',
  holdDuringSong: true,
  detectionSeconds: 60,
  obs: false,
  obsPort: 8765,
  keys: {},
  digits: false,
  view: 'slides',
  welcomed: false,
  seenVersion: '',
  uiScale: 1,
  thumbSize: 230,
  restoreOutputs: true,
  layout: { margin: 3.5, maxSize: 24, lineHeight: 1.22 },
  stage: stagePreset('standard'),
  showReference: true,
  refPlace: 'top',
  refFormat: 'full',
  refSize: 7,
  refColor: '',
  showTranslation: true,
  verseNumbers: true,
  verseNumberSingle: true,
  numberSize: 100,
  numberFont: '',
  numberColor: '',
  songCredits: false,
  songEnd: true,
  hiddenTranslations: ['kjv'],
  speechGain: 1,
  checkUpdates: true,
  speechConfidence: 0.85,
  voiceCommands: false,
  savedAlerts: []
}

export const defaultLibrary: Library = {
  songs: [
    {
      id: 'seed-bozhe-velykyi',
      title: 'Боже великий, єдиний',
      author: 'Олександр Кониський, муз. Микола Лисенко (1885)',
      themeId: null,
      text: `[Куплет 1]
Боже великий, єдиний,
Нам Україну храни,
Волі і світу промінням
Ти її осіни.

[Куплет 2]
Світлом науки і знання
Нас, дітей, просвіти,
В чистій любові до краю,
Ти нас, Боже, зрости.

[Куплет 3]
Молимось, Боже єдиний,
Нам Україну храни,
Всі свої ласки й щедроти
Ти на люд наш зверни.

[Закінчення]
Дай йому волю, дай йому долю,
Дай доброго світу, щастя,
Дай, Боже, народу
І многая, многая літа.`
    },
    {
      id: 'seed-amazing-grace',
      title: 'Amazing Grace',
      author: 'John Newton (1779)',
      themeId: null,
      text: `[Verse 1]
Amazing grace! how sweet the sound,
That saved a wretch like me!
I once was lost, but now am found,
Was blind, but now I see.

[Verse 2]
'Twas grace that taught my heart to fear,
And grace my fears relieved;
How precious did that grace appear
The hour I first believed!

[Verse 3]
Through many dangers, toils and snares,
I have already come;
'Tis grace hath brought me safe thus far,
And grace will lead me home.`
    }
  ],
  media: [],
  themes: defaultThemes,
  plan: [],
  decks: [],
  history: [],
  settings: defaultSettings
}

export const emptyLive: LiveState = {
  feeds: {},
  key: null,
  slide: null,
  backdrop: null,
  next: null,
  black: false,
  blackout: false,
  alert: null,
  timer: defaultTimer,
  transition: defaultSettings.transition,
  transitionMs: defaultSettings.transitionMs,
  layout: defaultSettings.layout,
  stage: defaultSettings.stage
}
