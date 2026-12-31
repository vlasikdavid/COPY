import { AppWindow, AudioLines, BookOpen, Database, Download, FolderInput, FolderOpen, Keyboard, Mic, MonitorUp, Music, Plus, RotateCcw, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { slideRef } from '../../shared/bible'
import { defaultSettings, emptyLive } from '../../shared/defaults'
import type { AiState } from '../../shared/ai'
import { getLang, t } from '../../shared/i18n'
import { ACTIONS, assign, comboOf, customTargets, formatCombo, isReserved, isTarget, keysOf, resetAction, TARGETS, unassign, type ActionId, type TargetKind } from '../../shared/keys'
import { detectLanguage } from '../../shared/language'
import type { Library, LiveState, MediaItem, OfflineModel, Settings, Slide, SlideLayout, Song, Transition, TranslationInfo } from '../../shared/types'
import { markEnd } from '../../shared/songtext'
import { normalize } from '../../shared/text'
import { planTitle, resolveTheme, themeFor, themeName } from './deck'
import { langName } from './dialogs'
import { captureAudio, isAutoGain } from './listening'
import { LiveView, Thumb } from './slides'
import { StageEditor } from './stage'
import { FontSelect, ThemeStyle } from './textstyle'
import { Check, Field, Modal, Segmented } from './ui'

/** Вкладка «Екрани»: пісні на екрані, Біблія на екрані, екран ведучих, спільне */
export type ScreenSection = 'screens' | 'screenBible' | 'stage' | 'screenCommon'
const SCREENS: Section[] = ['screens', 'screenBible', 'stage', 'screenCommon']
export type Section = ScreenSection | 'general' | 'bible' | 'songs' | 'speech' | 'ai' | 'audio' | 'keys' | 'data'
type Set = (p: Partial<Settings>) => void

const MAC = navigator.userAgent.includes('Mac')
const combo = (c: string): string => formatCombo(c, MAC, t('keys.space'))
export const shortcut = (s: Settings, id: ActionId): string => {
  const first = keysOf(s.keys, id)[0]
  return first ? combo(first) : ''
}

const sections = (): [Section, string, typeof Mic][] => [
  ['general', t('dialogs.tabGeneral'), SlidersHorizontal],
  ['screens', t('main.screens'), MonitorUp],
  ['bible', t('main.bible'), BookOpen],
  ['songs', t('main.songs'), Music],
  ['speech', t('set.speech'), Mic],
  ['ai', t('ai.title'), Sparkles],
  ['audio', t('set.audio'), AudioLines],
  ['keys', t('dialogs.tabKeys'), Keyboard],
  ['data', t('set.data'), Database]
]

export function SettingsDialog({ lib, live, save, section, setSection, translations, importFolder, addImages, openOutputs, openNews, openTranslations, onRestored, fail, onClose }: {
  lib: Library
  live: LiveState
  save: (patch: Partial<Library>) => void
  section: Section
  setSection: (s: Section) => void
  translations: TranslationInfo[]
  importFolder: () => void
  addImages: () => Promise<MediaItem[]>
  openOutputs: () => void
  openNews: () => void
  openTranslations: () => void
  onRestored: (l: Library) => void
  fail: (e: unknown) => void
  onClose: () => void
}) {
  const s = lib.settings
  const set: Set = (p) => save({ settings: { ...s, ...p } })
  return (
    <Modal large title={t('main.settings')} onClose={onClose}>
      <div className="settings">
        <nav aria-label={t('main.settings')}>
          {sections().map(([id, label, Icon]) => (
            <button key={id} aria-current={section === id || (id === 'screens' && SCREENS.includes(section))} onClick={() => setSection(id)}><Icon size={17} />{label}</button>
          ))}
        </nav>
        <div className="settings-body">
          {section === 'general' && <General s={s} set={set} fail={fail} openNews={openNews} />}
          {SCREENS.includes(section) && <Screens lib={lib} save={save} set={set} live={live} show={section as ScreenSection} setShow={setSection} openOutputs={openOutputs} addImages={addImages} translations={translations} />}
          {section === 'bible' && <Bible s={s} set={set} translations={translations} manage={openTranslations} look={() => setSection('screenBible')} />}
          {section === 'songs' && <Songs lib={lib} save={save} look={() => setSection('screens')} />}
          {section === 'speech' && <Speech s={s} set={set} fail={fail} />}
          {section === 'ai' && <AiSettings s={s} set={set} fail={fail} />}
          {section === 'audio' && <Audio s={s} set={set} fail={fail} />}
          {section === 'keys' && <Keys lib={lib} set={set} fail={fail} />}
          {section === 'data' && <Data importFolder={importFolder} onRestored={onRestored} fail={fail} />}
        </div>
      </div>
    </Modal>
  )
}

function UpdateSection({ s, set, fail, openNews }: { s: Settings; set: Set; fail: (e: unknown) => void; openNews: () => void }) {
  const [info, setInfo] = useState<Awaited<ReturnType<typeof window.svitlo.updateInfo>> | null>(null)
  useEffect(() => {
    void window.svitlo.updateInfo().then(setInfo)
    return window.svitlo.onUpdate((state) => setInfo((i) => i && { ...i, state }))
  }, [])
  if (!info) return null
  const { status, version, progress = 0, message } = info.state
  const percent = Math.round(progress * 100)
  return (
    <>
      <h3>{t('update.title')}</h3>
      <p>{t('update.current', { p0: info.current })}</p>
      {status === 'none' && <p role="status" className="hint">{t('update.none')}</p>}
      {status === 'error' && <p role="alert" className="speech-error">{message}</p>}
      {(status === 'available' || status === 'ready') && <p role="status" className="key-note">{t(status === 'ready' ? 'update.ready' : 'update.available', { p0: version })}</p>}
      {status === 'downloading' && <div><progress value={progress} aria-label={t('offline.loading', { p0: percent })} /> <span>{t('offline.loading', { p0: percent })}</span></div>}
      <div className="tools">
        {status === 'available' && (info.automatic
          ? <button className="primary" onClick={() => void window.svitlo.downloadUpdate().catch(fail)}><Download size={16} />{t('update.download')}</button>
          : <button className="primary" onClick={() => void window.svitlo.openUpdatePage().catch(fail)}><Download size={16} />{t('update.page')}</button>)}
        {status === 'ready' && <button className="primary" onClick={() => void window.svitlo.installUpdate().catch(fail)}>{t('update.install')}</button>}
        {['idle', 'none', 'error', 'checking'].includes(status) && <button disabled={status === 'checking'} onClick={() => void window.svitlo.checkUpdate().catch(fail)}>{t(status === 'checking' ? 'update.checking' : 'update.check')}</button>}
        <button onClick={openNews}>{t('news.title')}</button>
      </div>
      {status === 'available' && !info.automatic && <p className="hint">{t('update.macHint')}</p>}
      <Check label={t('update.auto')} checked={s.checkUpdates} onChange={(checkUpdates) => set({ checkUpdates })} />
    </>
  )
}

function General({ s, set, fail, openNews }: { s: Settings; set: Set; fail: (e: unknown) => void; openNews: () => void }) {
  return (
    <>
      <h3>{t('dialogs.language')}</h3>
      <Segmented label={t('dialogs.language')} value={s.lang} onChange={(lang) => set({ lang })} options={[['uk', 'Українська'], ['en', 'English']]} />
      <h3>{t('dialogs.control')}</h3>
      <Check label={t('dialogs.showASlideOnlyOn')} checked={s.safeMode} onChange={(safeMode) => set({ safeMode })} />
      <Field label={t('set.uiScale', { p0: Math.round(s.uiScale * 100) })}><input type="range" min={0.8} max={1.4} step={0.05} value={s.uiScale} onChange={(e) => set({ uiScale: Number(e.target.value) })} /></Field>
      <Field label={t('set.thumbSize', { p0: s.thumbSize })}><input type="range" min={140} max={420} step={10} value={s.thumbSize} onChange={(e) => set({ thumbSize: Number(e.target.value) })} /></Field>
      <UpdateSection s={s} set={set} fail={fail} openNews={openNews} />
    </>
  )
}

/** Приклад слайда вгорі видно весь час, поки гортаються налаштування. */
function Look({ children, lib, slide, n = 0 }: { children?: ReactNode; lib: Library; slide: Slide; n?: number }) {
  const s = lib.settings
  const live: LiveState = { ...emptyLive, key: String(n), slide, stage: s.stage, layout: s.layout, transition: n ? s.transition : 'cut', transitionMs: s.transitionMs }
  return <div className="preview-row look"><div className="thumb big"><LiveView live={live} sound={false} /></div>{children}</div>
}

/** Тема пісень або Біблії: вибір і весь її вигляд. */
function ThemeOf({ lib, save, target, addImages }: { lib: Library; save: (p: Partial<Library>) => void; target: 'songThemeId' | 'bibleThemeId'; addImages: () => Promise<MediaItem[]> }) {
  const s = lib.settings
  const theme = lib.themes.find((x) => x.id === s[target]) ?? lib.themes[0]
  const pick = (id: string): Partial<Library> => ({ settings: { ...s, [target]: id } })
  const add = (): void => {
    const copy = { ...theme, id: crypto.randomUUID(), name: t('dialogs.copy', { p0: themeName(theme) }) }
    save({ themes: [...lib.themes, copy], ...pick(copy.id) })
  }
  return (
    <>
      <h3>{t('look.theme')}</h3>
      <div className="theme-pick" role="radiogroup" aria-label={t('look.theme')}>
        {lib.themes.map((x) => (
          <button key={x.id} role="radio" aria-checked={x.id === theme.id} onClick={() => save(pick(x.id))}>
            <span className="thumb"><Thumb slide={{ type: 'text', text: 'Aa', footer: '', theme: resolveTheme({ ...x, fill: false, size: 34, align: 'center', position: 'center' }, lib.media) }} /></span>
            {themeName(x)}
          </button>
        ))}
      </div>
      <div className="tools"><button onClick={add}><Plus size={16} />{t('look.copy')}</button></div>
      {s.songThemeId === s.bibleThemeId && <p className="hint">{t('look.shared')}</p>}
      <h3>{t('look.style')}</h3>
      <ThemeStyle theme={theme} set={(p) => save({ themes: lib.themes.map((x) => (x.id === theme.id ? { ...x, ...p } : x)) })} media={lib.media} addImages={addImages} />
    </>
  )
}

function SongLook({ lib, save, set, addImages }: { lib: Library; save: (p: Partial<Library>) => void; set: Set; addImages: () => Promise<MediaItem[]> }) {
  const s = lib.settings
  const text = `${t('set.sample1')}\n${t('set.sample2')}`
  return (
    <>
      <Look lib={lib} slide={{ type: 'text', text: s.songEnd ? markEnd(text) : text, footer: s.songCredits ? t('look.songTitle') : '', theme: themeFor(lib, null, s.songThemeId) }} />
      <ThemeOf lib={lib} save={save} target="songThemeId" addImages={addImages} />
      <h3>{t('dialogs.textOnScreen')}</h3>
      <Field label={s.maxLines ? t('dialogs.songLinesPerSlideAt', { p0: s.maxLines }) : t('dialogs.songLinesPerSlideNo')}>
        <input type="range" min={0} max={14} value={s.maxLines} onChange={(e) => set({ maxLines: Number(e.target.value) })} />
      </Field>
      <Check label={t('set.credits')} checked={s.songCredits} onChange={(songCredits) => set({ songCredits })} />
      <Check label={t('set.songEnd')} checked={s.songEnd} onChange={(songEnd) => set({ songEnd })} />
    </>
  )
}

function BibleLook({ lib, save, set, addImages, translations }: { lib: Library; save: (p: Partial<Library>) => void; set: Set; addImages: () => Promise<MediaItem[]>; translations: TranslationInfo[] }) {
  const s = lib.settings
  const current = translations.find((x) => x.id === s.translation)
  const numbers = !s.verseNumbers ? 'off' : s.verseNumberSingle ? 'always' : 'many'
  return (
    <>
      <Look lib={lib} slide={{
        type: 'text', text: `${numbers === 'always' ? '16 ' : ''}${t('ref.sample')}`, theme: themeFor(lib, null, s.bibleThemeId), numbers: numbers === 'always' ? [[0, 2]] : [], number: { size: s.numberSize, font: s.numberFont, color: s.numberColor }, ref: { place: s.refPlace, size: s.refSize, color: s.refColor },
        footer: [s.showReference && slideRef(s.refFormat, 42, 3, 16, 16), s.showTranslation && current?.short].filter(Boolean).join(' · ')
      }} />
      <h3>{t('look.numbers')}</h3>
      <Segmented
        label={t('look.numbers')} value={numbers} onChange={(v) => set({ verseNumbers: v !== 'off', verseNumberSingle: v === 'always' })}
        options={[['always', t('look.numbersAlways')], ['many', t('look.numbersMany')], ['off', t('look.numbersOff')]]}
      />
      {numbers !== 'off' && (
        <>
          <Field label={t('num.size', { p0: s.numberSize })}><input type="range" min={30} max={200} step={5} value={s.numberSize} onChange={(e) => set({ numberSize: Number(e.target.value) })} /></Field>
          <div className="columns">
            <FontSelect label={t('num.font')} inherit={t('num.asText')} value={s.numberFont} onChange={(numberFont) => set({ numberFont })} />
            <Check label={t('num.color')} checked={!!s.numberColor} onChange={(on) => set({ numberColor: on ? '#f2b84b' : '' })} />
            {s.numberColor && <input type="color" aria-label={t('num.color')} value={s.numberColor} onChange={(e) => set({ numberColor: e.target.value })} />}
          </div>
        </>
      )}
      <h3>{t('look.reference')}</h3>
      <Check label={t('set.reference')} checked={s.showReference} onChange={(showReference) => set({ showReference })} />
      <Check label={t('set.translationName')} checked={s.showTranslation} onChange={(showTranslation) => set({ showTranslation })} />
      {(s.showReference || s.showTranslation) && (
        <>
          <Segmented label={t('ref.place')} value={s.refPlace} onChange={(refPlace) => set({ refPlace })} options={[['top', t('ref.top')], ['bottom', t('ref.bottom')]]} />
          {s.showReference && <Segmented label={t('ref.format')} value={s.refFormat} onChange={(refFormat) => set({ refFormat })} options={(['full', 'short', 'verse'] as const).map((f) => [f, slideRef(f, 42, 3, 16, 16)])} />}
          <Field label={t('ref.size', { p0: s.refSize })}><input type="range" min={2} max={12} step={0.5} value={s.refSize} onChange={(e) => set({ refSize: Number(e.target.value) })} /></Field>
          <div className="columns">
            <Check label={t('ref.color')} checked={!!s.refColor} onChange={(on) => set({ refColor: on ? '#f2b84b' : '' })} />
            {s.refColor && <input type="color" aria-label={t('ref.color')} value={s.refColor} onChange={(e) => set({ refColor: e.target.value })} />}
          </div>
        </>
      )}
      <ThemeOf lib={lib} save={save} target="bibleThemeId" addImages={addImages} />
      <h3>{t('dialogs.textOnScreen')}</h3>
      <Field label={t('dialogs.bibleCharactersPerSlideAt', { p0: s.maxChars })}><input type="range" min={120} max={800} step={20} value={s.maxChars} onChange={(e) => set({ maxChars: Number(e.target.value) })} /></Field>
      <h3>{t('dialogs.twoTranslationsOnASlide')}</h3>
      <Segmented label={t('dialogs.translationLayout')} value={s.secondLayout} onChange={(secondLayout) => set({ secondLayout })} options={[['rows', t('dialogs.oneAboveTheOther')], ['columns', t('dialogs.sideBySide')]]} />
    </>
  )
}

function CommonLook({ lib, set }: { lib: Library; set: Set }) {
  const s = lib.settings
  const [n, setN] = useState(0)
  const layout = (p: Partial<SlideLayout>): void => set({ layout: { ...s.layout, ...p } })
  return (
    <>
      <Look lib={lib} n={n} slide={{ type: 'text', text: t(n % 2 ? 'set.sample2' : 'set.sample1'), footer: '', theme: themeFor(lib, null, s.songThemeId) }}>
        <button onClick={() => setN(n + 1)}>{t('set.preview')}</button>
      </Look>
      <h3>{t('dialogs.slideTransition')}</h3>
      <div className="choices" role="radiogroup" aria-label={t('dialogs.transition')}>
        {([
          ['cut', t('dialogs.instant')], ['fade', t('dialogs.dissolve')], ['slide', t('dialogs.slide')], ['up', t('set.transUp')],
          ['zoom', t('dialogs.zoom')], ['zoomOut', t('set.transZoomOut')], ['blur', t('set.transBlur')], ['wipe', t('set.transWipe')]
        ] as [Transition, string][]).map(([v, label]) => (
          <button key={v} role="radio" aria-checked={s.transition === v} onClick={() => { set({ transition: v }); setN(n + 1) }}>{label}</button>
        ))}
      </div>
      {s.transition !== 'cut' && (
        <Field label={t('dialogs.durationS', { p0: (s.transitionMs / 1000).toFixed(1) })}><input type="range" min={100} max={2000} step={100} value={s.transitionMs} onChange={(e) => set({ transitionMs: Number(e.target.value) })} /></Field>
      )}
      <h3>{t('set.textSize')}</h3>
      <Field label={t('set.maxSize', { p0: s.layout.maxSize })}><input type="range" min={6} max={40} value={s.layout.maxSize} onChange={(e) => layout({ maxSize: Number(e.target.value) })} /></Field>
      <Field label={t('set.margin', { p0: s.layout.margin })}><input type="range" min={1} max={15} step={0.5} value={s.layout.margin} onChange={(e) => layout({ margin: Number(e.target.value) })} /></Field>
      <Field label={t('set.lineHeight', { p0: s.layout.lineHeight })}><input type="range" min={1} max={1.8} step={0.02} value={s.layout.lineHeight} onChange={(e) => layout({ lineHeight: Number(e.target.value) })} /></Field>
      <Check label={t('set.keepLines')} checked={!!s.layout.keepLines} onChange={(keepLines) => layout({ keepLines })} />
      <h3>{t('set.idle')}</h3>
      <select
        aria-label={t('set.idle')} value={s.idleMediaId ? `m:${s.idleMediaId}` : (s.idleThemeId ?? '')}
        onChange={(e) => { const v = e.target.value; set(v.startsWith('m:') ? { idleMediaId: v.slice(2) } : { idleMediaId: null, idleThemeId: v || null }) }}
      >
        <option value="">{t('set.idleNone')}</option>
        {lib.media.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name}</option>)}
        {lib.themes.map((x) => <option key={x.id} value={x.id}>{themeName(x)}</option>)}
      </select>
      <h3>{t('dialogs.obsCaptions')}</h3>
      <Check label={t('dialogs.sendTextToObsOn')} checked={s.obs} onChange={(obs) => set({ obs })} />
      {s.obs && (
        <>
          <Field label={t('dialogs.port')}><input type="number" min={1024} max={65535} defaultValue={s.obsPort} onBlur={(e) => { const p = Math.floor(Number(e.target.value)); if (p >= 1024 && p <= 65535 && p !== s.obsPort) set({ obsPort: p }) }} /></Field>
          <p className="hint">{t('dialogs.inObsAddABrowser')} <code>http://localhost:{s.obsPort}/</code>{t('dialogs.size19201080TheBackground')} <code>?top</code>{t('dialogs.toTheAddressToPut')} <code>?plain</code>{t('dialogs.toRemoveTheBacking')}</p>
        </>
      )}
    </>
  )
}

function Bible({ s, set, translations, manage, look }: { s: Settings; set: Set; translations: TranslationInfo[]; manage: () => void; look: () => void }) {
  const name = (x: TranslationInfo): string => (getLang() === 'en' ? x.nameEn : x.name)
  return (
    <>
      <h3>{t('set.visible')}</h3>
      <ul className="pick">
        {translations.map((x) => (
          <li key={x.id}>
            <Check
              label={name(x)}
              checked={!s.hiddenTranslations.includes(x.id)}
              // Переклад, який зараз вибрано, сховати не можна: слайди лишилися б без назви у списку.
              disabled={x.id === s.translation || x.id === s.secondTranslation}
              onChange={(on) => set({ hiddenTranslations: on ? s.hiddenTranslations.filter((id) => id !== x.id) : [...s.hiddenTranslations, x.id] })}
            />
            <small>{[langName(x.lang), x.custom && x.source].filter(Boolean).join(' · ')}</small>
          </li>
        ))}
      </ul>
      <p className="hint">{t('set.visibleHint')}</p>
      <div className="tools"><button onClick={manage}>{t('library.manageTranslations')}</button><button onClick={look}><MonitorUp size={16} />{t('look.openBible')}</button></div>
    </>
  )
}

function Songs({ lib, save, look }: { lib: Library; save: (p: Partial<Library>) => void; look: () => void }) {
  const books = useMemo(() => {
    const map = new Map<string, Song[]>()
    for (const x of lib.songs) map.set(x.book ?? '', [...(map.get(x.book ?? '') ?? []), x])
    return [...map].map(([name, songs]) => ({ name, songs, lang: detectLanguage(songs.slice(0, 200).map((x) => x.text).join('\n')) }))
  }, [lib.songs])
  const foreign = books.filter((b) => b.name && !['uk', 'other'].includes(b.lang))
  const remove = async (names: string[], question: string): Promise<void> => {
    if (!(await window.svitlo.confirm(question, t('main.delete')))) return
    const gone = new Set(lib.songs.filter((x) => names.includes(x.book ?? '')).map((x) => x.id))
    save({ songs: lib.songs.filter((x) => !gone.has(x.id)), plan: lib.plan.filter((p) => p.kind !== 'song' || !gone.has(p.songId)) })
  }
  return (
    <>
      <div className="tools"><button onClick={look}><MonitorUp size={16} />{t('look.openSongs')}</button></div>
      <h3>{t('set.songbooks')}</h3>
      <ul className="pick">
        {books.map((b) => (
          <li key={b.name}>
            <b>{b.name || t('set.noBook')}</b>
            <small>{t('set.songCount', { p0: langName(b.lang), p1: b.songs.length })}</small>
            {b.name && (
              <button className="icon end" aria-label={t('set.deleteBook', { p0: b.name })} onClick={() => void remove([b.name], t('set.deleteBookAsk', { p0: b.name, p1: b.songs.length }))}><Trash2 size={16} /></button>
            )}
          </li>
        ))}
      </ul>
      {foreign.length > 0 && (
        <div className="tools">
          <button className="danger" onClick={() => void remove(foreign.map((b) => b.name), t('set.deleteForeignAsk', { p0: foreign.map((b) => `«${b.name}»`).join(', ') }))}>{t('set.deleteForeign')}</button>
        </div>
      )}
    </>
  )
}

/** Усе про екрани в одному місці: що куди виводити, вигляд для зали й вигляд для ведучих. */
function Screens({ lib, save, set, live, show, setShow, openOutputs, addImages, translations }: {
  lib: Library; save: (p: Partial<Library>) => void; set: Set; live: LiveState
  show: ScreenSection; setShow: (s: ScreenSection) => void; openOutputs: () => void; addImages: () => Promise<MediaItem[]>; translations: TranslationInfo[]
}) {
  const s = lib.settings
  return (
    <>
      <div className="tools">
        <button onClick={openOutputs}><AppWindow size={16} />{t('set.manageScreens')}</button>
        <Check label={t('set.restoreOutputs')} checked={s.restoreOutputs} onChange={(restoreOutputs) => set({ restoreOutputs })} />
      </div>
      <Segmented label={t('main.screens')} value={show} onChange={setShow} options={[['screens', t('look.songs')], ['screenBible', t('look.bible')], ['stage', t('set.stage')], ['screenCommon', t('look.common')]]} />
      {show === 'screens' && <SongLook lib={lib} save={save} set={set} addImages={addImages} />}
      {show === 'screenBible' && <BibleLook lib={lib} save={save} set={set} addImages={addImages} translations={translations} />}
      {show === 'stage' && <StageEditor value={s.stage} live={live} onChange={(stage) => set({ stage })} />}
      {show === 'screenCommon' && <CommonLook lib={lib} set={set} />}
    </>
  )
}

function Audio({ s, set, fail }: { s: Settings; set: Set; fail: (e: unknown) => void }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [level, setLevel] = useState<number | null>(null)
  const auto = isAutoGain(s)
  /** Найгучніше за останні секунди: миттєвий рівень скаче надто швидко, щоб щось радити */
  const [loudest, setLoudest] = useState(0)
  const live = useRef<((v: number) => void) | null>(null)
  const [channels, setChannels] = useState(0)
  const [testError, setTestError] = useState('')
  const test = useRef<(() => void) | null>(null)

  const stopTest = (): void => {
    test.current?.()
    test.current = null
    setLevel(null)
  }
  const startTest = async (): Promise<void> => {
    setTestError('')
    setLevel(0)
    try {
      let timer: ReturnType<typeof setTimeout>
      const { stop, channels, setGain } = await captureAudio(s, (m) => {
        setLevel(m.level)
        setLoudest((v) => Math.max(m.level, v * 0.94))
      }, stopTest)
      live.current = setGain
      setChannels(channels)
      test.current = () => {
        clearTimeout(timer)
        stop()
      }
      timer = setTimeout(stopTest, 20_000)
    } catch (e) {
      stopTest()
      setTestError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => {
    const list = (): void => void navigator.mediaDevices.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default')))
    list()
    navigator.mediaDevices.addEventListener('devicechange', list)
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', list)
      test.current?.()
    }
  }, [])
  // Нові параметри звуку почнуть діяти з наступної перевірки, стара показувала б не те.
  useEffect(stopTest, [s.speechDevice, s.speechNoise, s.allChannels, auto])
  useEffect(() => {
    if (!auto) live.current?.(s.speechGain)
  }, [s.speechGain, auto])

  return (
    <>
      <h3>{t('audio.input')}</h3>
      <Field label={t('dialogs.sourceMixerOrMicrophone')}>
        <select value={s.speechDevice} onChange={(e) => set({ speechDevice: e.target.value })}>
          <option value="">{t('dialogs.systemDefault')}</option>
          {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t('dialogs.source', { p0: i + 1 })}</option>)}
        </select>
      </Field>
      <h3>{t('mic.title')}</h3>
      <Check label={t('mic.auto')} checked={auto} onChange={(autoGain) => set({ autoGain })} />
      <Field label={auto ? t('mic.autoOn') : t('mic.level', { p0: Math.round(s.speechGain * 100) })}>
        <input type="range" aria-label={t('mic.title')} disabled={auto} min={0.1} max={10} step={0.1} value={s.speechGain} onChange={(e) => set({ speechGain: Number(e.target.value), autoGain: false })} />
      </Field>
      <Check label={t('dialogs.reduceNoiseForALaptop')} disabled={s.allChannels} checked={s.speechNoise} onChange={(speechNoise) => set({ speechNoise })} />
      <Check label={t('audio.allChannels')} checked={s.allChannels} onChange={(allChannels) => set({ allChannels })} />
      <p className="hint">{t('audio.allChannelsHint')}</p>
      <div className="tools"><button onClick={() => (level === null ? void startTest() : stopTest())}><Mic size={16} />{level === null ? t('set.test') : t('set.testStop')}</button></div>
      {level !== null && <div className="level" role="meter" aria-label={t('listening.soundLevel')} aria-valuenow={Math.round(level * 100)}><span style={{ width: `${Math.min(100, Math.sqrt(level) * 160)}%` }} /></div>}
      {level !== null && channels > 0 && <p className="hint">{t('audio.channels', { p0: channels })}</p>}
      {level !== null && <p role="status" className="key-note">{t(loudest < 0.02 ? 'mic.quiet' : loudest > 0.4 ? 'mic.loud' : 'mic.good')}</p>}
      {testError ? <p className="speech-error" role="alert">{testError}</p> : <p className="hint">{t('set.testHint')}</p>}
      <h3>{t('audio.recording')}</h3>
      <div className="tools">
        <button onClick={() => window.svitlo.chooseRecordDir().then((recordDir) => recordDir && set({ recordDir }), fail)}><FolderOpen size={16} />{t('audio.folder')}</button>
        <span className="path">{s.recordDir || t('audio.noFolder')}</span>
      </div>
      <p className="hint">{t('audio.hint')}</p>
    </>
  )
}

function AiSettings({ s, set, fail }: { s: Settings; set: Set; fail: (e: unknown) => void }) {
  const [state, setState] = useState<AiState | null>(null)
  const [key, setKey] = useState('')
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  const [checking, setChecking] = useState(false)
  const refresh = (): void => void window.svitlo.aiState().then(setState, fail)
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 5000)
    return () => clearInterval(id)
  }, [])
  const store = async (value: string): Promise<void> => {
    setChecking(true)
    setNote(null)
    try {
      const { stored } = await window.svitlo.setAiKey(value)
      setKey('')
      if (value) setNote({ text: t(stored ? 'ai.keyWorks' : 'dialogs.thisSystemDoesNotSupport'), bad: false })
      refresh()
    } catch (e) {
      setNote({ text: (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, ''), bad: true })
    } finally {
      setChecking(false)
    }
  }
  return (
    <>
      <h3>{t('ai.key')}</h3>
      {/* Доки невідомо, чи є ключ, поле не показуємо: інакше воно блимало б */}
      {!state ? null : state.hasKey ? (
        <div className="tools"><span>{t('dialogs.keyAdded')}</span><button className="danger" onClick={() => void store('')}>{t('dialogs.deleteKey')}</button></div>
      ) : (
        <form className="tools" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void store(key.trim()) }}>
          <input type="password" aria-label={t('ai.key')} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="primary" disabled={!key.trim() || checking}>{t(checking ? 'ai.checking' : 'dialogs.saveKey')}</button>
        </form>
      )}
      {note && <p role="status" className={note.bad ? 'speech-error' : 'key-note'}>{note.text}</p>}
      <p className="hint">{t('ai.keyHint')}</p>
      <h3>{t('ai.where')}</h3>
      <Check label={t('ai.songs')} checked={s.aiSongs} onChange={(aiSongs) => set({ aiSongs })} />
      <Check label={t('ai.search')} checked={s.aiSearch} onChange={(aiSearch) => set({ aiSearch })} />
      <Check label={t('ai.listen')} checked={s.aiListen} onChange={(aiListen) => set({ aiListen })} />
      {s.aiListen && (
        <>
          <Segmented label={t('ai.quality')} value={s.aiListenModel} onChange={(aiListenModel) => set({ aiListenModel })} options={[['best', t('ai.best')], ['cheap', t('ai.cheap')]]} />
          <p className="hint">{t(s.aiListenModel === 'best' ? 'ai.bestHint' : 'ai.cheapHint')}</p>
        </>
      )}
      <h3>{t('ai.money')}</h3>
      <p>{t('ai.spent', { p0: (state?.spent ?? 0).toFixed(2) })}</p>
      <p className="hint">{t('ai.moneyHint')}</p>
      <h3>{t('ai.privacy')}</h3>
      <p className="hint">{t('ai.privacyHint')}</p>
    </>
  )
}

function Speech({ s, set, fail }: { s: Settings; set: Set; fail: (e: unknown) => void }) {
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  const [model, setModel] = useState<OfflineModel | null>(null)
  useEffect(() => {
    void window.svitlo.hasSpeechKey().then(setHasKey)
    void window.svitlo.offlineModel().then(setModel)
    return window.svitlo.onOffline(setModel)
  }, [])
  const install = (source: 'download' | 'file'): void => void window.svitlo.installOffline(source).then(setModel, fail)

  const store = async (value: string): Promise<void> => {
    const { stored } = await window.svitlo.setSpeechKey(value)
    setHasKey(!!value)
    setKey('')
    setNote(value ? (stored ? t('dialogs.theKeyIsSavedIn') : t('dialogs.thisSystemDoesNotSupport')) : '')
  }
  const keyForm = (
    <>
      <h3>{t('dialogs.deepgramKey')}</h3>
      {hasKey ? (
        <div className="tools"><span>{t('dialogs.keyAdded')}</span><button className="danger" onClick={() => void store('')}>{t('dialogs.deleteKey')}</button></div>
      ) : (
        <form className="tools" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void store(key.trim()) }}>
          <input type="password" aria-label={t('dialogs.deepgramKey')} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="primary" disabled={!key.trim()}>{t('dialogs.saveKey')}</button>
        </form>
      )}
      {note && <p className="hint">{note}</p>}
      <p className="hint">{t('dialogs.createAKeyAtConsole')}</p>
    </>
  )
  return (
    <>
      <h3>{t('speech.engine')}</h3>
      <Segmented label={t('speech.engine')} value={s.speechEngine} onChange={(speechEngine) => set({ speechEngine })} options={[['deepgram', t('speech.engineDeepgram')], ['vosk', t('speech.engineVosk')]]} />
      {s.speechEngine === 'vosk' ? (
        <>
          <p className="hint">{t(model?.supported === false ? 'offline.unsupported' : 'offline.hint')}</p>
          {model?.progress != null ? (
            <div><progress value={model.progress} aria-label={t('offline.loading', { p0: Math.round(model.progress * 100) })} /> <span>{t('offline.loading', { p0: Math.round(model.progress * 100) })}</span></div>
          ) : model?.installed ? (
            <div className="tools"><span>{t('offline.ready')}</span><button className="danger" onClick={() => void window.svitlo.removeOffline().then(setModel, fail)}>{t('offline.remove')}</button></div>
          ) : (
            <div className="tools">
              <button className="primary" disabled={!model?.supported} onClick={() => install('download')}><Download size={16} />{t('offline.download')}</button>
              <button disabled={!model?.supported} onClick={() => install('file')}>{t('offline.fromFile')}</button>
            </div>
          )}
        </>
      ) : keyForm}
      <h3>{t('det.mode')}</h3>
      <Segmented label={t('det.mode')} value={s.speechMode} onChange={(speechMode) => set({ speechMode })} options={[['off', t('det.modeOff')], ['suggest', t('det.modeSuggest')], ['auto', t('det.modeAuto')]]} />
      <p className="hint">{t(({ off: 'det.modeOffHint', suggest: 'det.modeSuggestHint', auto: 'det.modeAutoHint' } as const)[s.speechMode])}</p>
      {s.speechMode === 'auto' && (
        <Field label={t('set.confidence', { p0: Math.round(s.speechConfidence * 100) })}><input type="range" min={0.8} max={0.97} step={0.01} value={s.speechConfidence} onChange={(e) => set({ speechConfidence: Number(e.target.value) })} /></Field>
      )}
      <Check label={t('det.quotes')} disabled={s.speechMode === 'off'} checked={s.quoteSuggest} onChange={(quoteSuggest) => set({ quoteSuggest })} />
      <Check label={t('det.songSuggest')} disabled={s.speechMode === 'off'} checked={s.songSuggest} onChange={(songSuggest) => set({ songSuggest })} />
      <Field label={t('det.expire')}>
        <select aria-label={t('det.expire')} disabled={s.speechMode === 'off'} value={s.detectionSeconds} onChange={(e) => set({ detectionSeconds: Number(e.target.value) })}>
          {[15, 30, 45, 60, 90, 120, 180, 300, 600].map((n) => <option key={n} value={n}>{n < 60 ? t('det.seconds', { p0: n }) : t('det.minutes', { p0: n / 60 })}</option>)}
          <option value={0}>{t('det.never')}</option>
        </select>
      </Field>
      <Check label={t('det.hold')} disabled={s.speechMode === 'off'} checked={s.holdDuringSong} onChange={(holdDuringSong) => set({ holdDuringSong })} />
      <Check label={t('set.voice')} checked={s.voiceCommands} onChange={(voiceCommands) => set({ voiceCommands })} />
      <p className="hint">{t('set.voiceHint')}</p>
    </>
  )
}

/** Чому можна призначити власну клавішу. Другий елемент: назва для списку. */
function targetsOf(lib: Library, kind: TargetKind): [string, string][] {
  switch (kind) {
    case 'theme': return lib.themes.map((x) => [x.id, themeName(x)])
    case 'part': return [['chorus', t('keys.chorus')], ...Array.from({ length: 9 }, (_, i): [string, string] => [String(i + 1), t('keys.verse', { p0: i + 1 })])]
    case 'plan': return lib.plan.map((x, i) => [x.id, `${i + 1}. ${planTitle(lib, x)}`])
    case 'song': return lib.songs.map((x) => [x.id, `${x.number ? `${x.number}. ` : ''}${x.title}`])
    case 'deck': return lib.decks.map((x) => [x.id, x.title])
    case 'media': return lib.media.map((x) => [x.id, x.name])
    case 'timer': return [1, 2, 3, 5, 10, 15, 20, 30, 45, 60].map((m) => [String(m), t('keys.minutes', { p0: m })])
    case 'alert': return lib.settings.savedAlerts.map((x) => [x.text, x.text])
  }
}
const kindName = (kind: TargetKind): string => t(({ theme: 'dialogs.theme', part: 'keys.part', plan: 'keys.planItem', song: 'library.song', deck: 'main.slides', media: 'main.media', timer: 'main.timer', alert: 'main.message' } as const)[kind])

function Keys({ lib, set, fail }: { lib: Library; set: Set; fail: (e: unknown) => void }) {
  const s = lib.settings
  const [kind, setKind] = useState<TargetKind>('theme')
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const label = (id: string): string => {
    const action = ACTIONS.find((a) => a.id === id)
    if (action) return t(action.label)
    const k = id.slice(0, id.indexOf(':')) as TargetKind
    return `${kindName(k)}: ${targetsOf(lib, k).find(([x]) => x === id.slice(k.length + 1))?.[1] ?? t('keys.gone')}`
  }
  // Пісень тисячі: у списку лише знайдені.
  const options = targetsOf(lib, kind).filter(([, name]) => !query.trim() || normalize(name).includes(normalize(query))).slice(0, 100)
  const exportKeys = (): void => void window.svitlo.exportKeys(s.keys).then((p) => p && setNote(t('keys.exported', { p0: p })), fail)
  const importKeys = (): void => void window.svitlo.importKeys().then((keys) => {
    if (!keys) return
    set({ keys })
    setNote(t('keys.imported'))
  }, fail)

  useEffect(() => {
    if (!recording) return
    // Перехоплюємо раніше за діалог: Esc скасовує запис, а не закриває налаштування.
    const down = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
      const c = comboOf(e)
      if (!c || e.repeat) return
      if (c === 'Escape') return setRecording(null)
      if (isReserved(c)) return setNote(t('keys.reserved', { p0: combo(c) }))
      const { map, taken } = assign(s.keys, recording, c)
      set({ keys: map })
      setNote(taken ? t('keys.taken', { p0: combo(c), p1: label(recording), p2: label(taken) }) : '')
      setRecording(null)
    }
    const swallow = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', swallow, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      // Відпускання щойно призначеного пробілу не має натиснути кнопку у фокусі.
      setTimeout(() => window.removeEventListener('keyup', swallow, true), 300)
    }
  }, [recording, s.keys])

  const row = (id: string): ReactNode => (
    <li key={id} data-action={id}>
      <span>{label(id)}</span>
      <div>
        {keysOf(s.keys, id).map((c) => (
          <span key={c} className="keycap">
            {combo(c)}
            <button aria-label={t('keys.remove', { p0: combo(c), p1: label(id) })} onClick={() => set({ keys: unassign(s.keys, id, c) })}><X size={12} /></button>
          </span>
        ))}
        {!keysOf(s.keys, id).length && recording !== id && <span className="muted">{t('keys.none')}</span>}
        {recording === id ? (
          <button className="recording" onClick={() => setRecording(null)}>{t('keys.press')}</button>
        ) : (
          <button className="icon" aria-label={`${t('keys.add')}: ${label(id)}`} title={t('keys.add')} onClick={(e) => { e.currentTarget.blur(); setNote(''); setRecording(id) }}><Plus size={15} /></button>
        )}
        {isTarget(id) ? <button className="icon" aria-label={t('keys.forget', { p0: label(id) })} onClick={() => set({ keys: Object.fromEntries(Object.entries(s.keys).filter(([k]) => k !== id)) })}><Trash2 size={14} /></button> : <button className="icon" disabled={!s.keys[id]} aria-label={t('keys.reset', { p0: label(id) })} title={t('keys.reset', { p0: label(id) })} onClick={() => set({ keys: resetAction(s.keys, id as ActionId) })}><RotateCcw size={14} /></button>}
      </div>
    </li>
  )
  const groups = [['show', t('keys.groupShow')], ['open', t('keys.groupOpen')], ['live', t('keys.groupLive')]] as const
  return (
    <>
      <p className="hint">{t('keys.hint')}</p>
      {note && <p role="status" className="key-note">{note}</p>}
      {groups.map(([g, title]) => (
        <div key={g}>
          <h3>{title}</h3>
          <ul className="key-list">
            {ACTIONS.filter((a) => a.group === g).map((a) => row(a.id))}
          </ul>
        </div>
      ))}
      <h3>{t('keys.groupOwn')}</h3>
      <ul className="key-list">{[...new Set([...customTargets(s.keys), ...(recording && isTarget(recording) ? [recording] : [])])].map(row)}</ul>
      <div className="own-keys">
        <select aria-label={t('keys.ownKind')} value={kind} onChange={(e) => { setKind(e.target.value as TargetKind); setQuery('') }}>
          {TARGETS.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
        </select>
        {kind === 'song' && <input type="search" aria-label={t('library.searchSongs')} placeholder={t('library.searchSongs')} value={query} onChange={(e) => setQuery(e.target.value)} />}
        <select aria-label={t('keys.ownTarget')} value="" disabled={!options.length} onChange={(e) => { e.currentTarget.blur(); setNote(''); setRecording(`${kind}:${e.target.value}`) }}>
          <option value="">{t(options.length ? 'keys.ownChoose' : 'keys.ownEmpty')}</option>
          {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <Check label={t('keys.digits')} checked={s.digits} onChange={(digits) => set({ digits })} />
      <div className="tools">
        <button onClick={exportKeys}>{t('keys.export')}</button>
        <button onClick={importKeys}>{t('keys.import')}</button>
        <button disabled={!Object.keys(s.keys).length} onClick={async () => (await window.svitlo.confirm(t('keys.resetAllAsk'), t('dialogs.reset'))) && set({ keys: defaultSettings.keys })}>{t('keys.resetAll')}</button>
      </div>
    </>
  )
}

function Data({ importFolder, onRestored, fail }: { importFolder: () => void; onRestored: (l: Library) => void; fail: (e: unknown) => void }) {
  const [note, setNote] = useState('')
  const backup = (): void => {
    window.svitlo.backup().then((p) => p && setNote(t('set.backupDone', { p0: p })), fail)
  }
  const restore = async (): Promise<void> => {
    if (!(await window.svitlo.confirm(t('set.restoreAsk'), t('set.restoreAction')))) return
    try {
      const l = await window.svitlo.restore()
      if (l) onRestored(l)
    } catch (e) {
      fail(e)
    }
  }
  return (
    <>
      <h3>{t('dialogs.movingFromVisiobible')}</h3>
      <div className="tools"><button onClick={importFolder}><FolderInput size={16} />{t('dialogs.chooseTheVisiobibleFolder')}</button></div>
      <p className="hint">{t('dialogs.theAppFindsSongbooksAnd')}</p>
      <h3>{t('set.backup')}</h3>
      <div className="tools">
        <button onClick={backup}>{t('set.backupSave')}</button>
        <button onClick={() => void restore()}>{t('set.backupRestore')}</button>
      </div>
      {note && <p role="status">{note}</p>}
      <p className="hint">{t('set.backupHint')}</p>
      <div className="tools"><button onClick={() => window.svitlo.openDataFolder().catch(fail)}><FolderOpen size={16} />{t('set.folder')}</button></div>
    </>
  )
}
