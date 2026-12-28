import { AppWindow, BookOpen, Circle, Database, FolderInput, FolderOpen, Keyboard, Mic, MonitorUp, Music, Plus, Presentation, RotateCcw, SlidersHorizontal, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultSettings } from '../../shared/defaults'
import { getLang, t } from '../../shared/i18n'
import { ACTIONS, assign, bindings, formatCombo, isReserved, keySetText, ownerOf, parseKeySet, resetAction, unassign, type ActionId } from '../../shared/keys'
import { detectLanguage } from '../../shared/language'
import type { Library, LiveState, Settings, SlideLayout, Song, Transition, TranslationInfo } from '../../shared/types'
import { themeFor, themeName } from './deck'
import { langName } from './dialogs'
import { FontFields } from './fonts'
import { comboName, ownerName, useRecorder } from './key-button'
import { captureAudio } from './listening'
import type { Recorder } from './recorder'
import { LiveView, useNow } from './slides'
import { Check, Field, Modal, Segmented } from './ui'

export type Section = 'general' | 'slides' | 'bible' | 'songs' | 'screens' | 'speech' | 'keys' | 'data'
type Set = (p: Partial<Settings>) => void

const MAC = navigator.userAgent.includes('Mac')
const combo = (c: string): string => formatCombo(c, MAC, t('keys.space'))
export const shortcut = (s: Settings, id: ActionId): string => {
  const first = bindings(s.keys)[id][0]
  return first ? combo(first) : ''
}

const sections = (): [Section, string, typeof Mic][] => [
  ['general', t('dialogs.tabGeneral'), SlidersHorizontal],
  ['slides', t('set.slides'), Presentation],
  ['bible', t('main.bible'), BookOpen],
  ['songs', t('main.songs'), Music],
  ['screens', t('main.screens'), MonitorUp],
  ['speech', t('set.speech'), Mic],
  ['keys', t('dialogs.tabKeys'), Keyboard],
  ['data', t('set.data'), Database]
]

export function SettingsDialog({ lib, save, section, setSection, translations, importFolder, openOutputs, openTranslations, openWizard, recorder, onRestored, fail, onClose }: {
  lib: Library
  save: (patch: Partial<Library>) => void
  section: Section
  setSection: (s: Section) => void
  translations: TranslationInfo[]
  importFolder: () => void
  openOutputs: () => void
  openTranslations: () => void
  openWizard: () => void
  recorder: Recorder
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
            <button key={id} aria-current={section === id} onClick={() => setSection(id)}><Icon size={17} />{label}</button>
          ))}
        </nav>
        <div className="settings-body">
          {section === 'general' && <General s={s} set={set} />}
          {section === 'slides' && <Slides lib={lib} set={set} />}
          {section === 'bible' && <Bible s={s} set={set} translations={translations} manage={openTranslations} wizard={openWizard} />}
          {section === 'songs' && <Songs lib={lib} save={save} set={set} />}
          {section === 'screens' && <Screens s={s} set={set} openOutputs={openOutputs} />}
          {section === 'speech' && <Speech s={s} set={set} recorder={recorder} fail={fail} />}
          {section === 'keys' && <Keys s={s} set={set} fail={fail} />}
          {section === 'data' && <Data importFolder={importFolder} onRestored={onRestored} fail={fail} />}
        </div>
      </div>
    </Modal>
  )
}

function General({ s, set }: { s: Settings; set: Set }) {
  return (
    <>
      <h3>{t('dialogs.language')}</h3>
      <Segmented label={t('dialogs.language')} value={s.lang} onChange={(lang) => set({ lang })} options={[['uk', 'Українська'], ['en', 'English']]} />
      <h3>{t('dialogs.control')}</h3>
      <Check label={t('set.previewFirst')} checked={s.previewFirst} onChange={(previewFirst) => set({ previewFirst })} />
      <Check label={t('dialogs.showASlideOnlyOn')} checked={s.safeMode} onChange={(safeMode) => set({ safeMode })} />
      <Field label={t('set.uiScale', { p0: Math.round(s.uiScale * 100) })}><input type="range" min={0.8} max={1.4} step={0.05} value={s.uiScale} onChange={(e) => set({ uiScale: Number(e.target.value) })} /></Field>
      <Field label={t('set.thumbSize', { p0: s.thumbSize })}><input type="range" min={140} max={420} step={10} value={s.thumbSize} onChange={(e) => set({ thumbSize: Number(e.target.value) })} /></Field>
    </>
  )
}

function Slides({ lib, set }: { lib: Library; set: Set }) {
  const s = lib.settings
  const [n, setN] = useState(0)
  const layout = (p: Partial<SlideLayout>): void => set({ layout: { ...s.layout, ...p } })
  const live: LiveState = {
    key: String(n), next: null, backdrop: null, black: false, blackout: false, alert: null, stage: s.stage, layout: s.layout,
    timer: { kind: 'countdown', durationMs: 0, until: '', overrun: false, onScreen: false, running: false, accumulatedMs: 0, startedAt: 0, targetAt: 0 },
    transition: s.transition, transitionMs: s.transitionMs,
    slide: { type: 'text', text: t(n % 2 ? 'set.sample2' : 'set.sample1'), footer: '', theme: themeFor(lib, null, s.songThemeId) }
  }
  return (
    <>
      <div className="preview-row">
        <div className="thumb big"><LiveView live={live} sound={false} /></div>
        <button onClick={() => setN(n + 1)}>{t('set.preview')}</button>
      </div>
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
      <h3>{t('set.font')}</h3>
      <FontFields family={s.layout.family ?? ''} weight={s.layout.weight ?? 700} shadow={s.layout.shadow ?? 0} onChange={(p) => layout(p)} />
      {(s.layout.weight !== undefined || s.layout.shadow !== undefined) && <div className="tools"><button onClick={() => layout({ family: undefined, weight: undefined, shadow: undefined })}>{t('set.fontTheme')}</button></div>}
      <h3>{t('set.textSize')}</h3>
      <Field label={t('set.maxSize', { p0: s.layout.maxSize })}><input type="range" min={6} max={40} value={s.layout.maxSize} onChange={(e) => layout({ maxSize: Number(e.target.value) })} /></Field>
      <Field label={t('set.margin', { p0: s.layout.margin })}><input type="range" min={1} max={15} step={0.5} value={s.layout.margin} onChange={(e) => layout({ margin: Number(e.target.value) })} /></Field>
      <Field label={t('set.lineHeight', { p0: s.layout.lineHeight })}><input type="range" min={1} max={1.8} step={0.02} value={s.layout.lineHeight} onChange={(e) => layout({ lineHeight: Number(e.target.value) })} /></Field>
      <h3>{t('set.idle')}</h3>
      <select aria-label={t('set.idle')} value={s.idleThemeId ?? ''} onChange={(e) => set({ idleThemeId: e.target.value || null })}>
        <option value="">{t('set.idleNone')}</option>
        {lib.themes.map((x) => <option key={x.id} value={x.id}>{themeName(x)}</option>)}
      </select>
    </>
  )
}

function Bible({ s, set, translations, manage, wizard }: { s: Settings; set: Set; translations: TranslationInfo[]; manage: () => void; wizard: () => void }) {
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
            <small>{langName(x.lang)}</small>
          </li>
        ))}
      </ul>
      <p className="hint">{t('set.visibleHint')}</p>
      <div className="tools"><button onClick={manage}>{t('library.manageTranslations')}</button><button onClick={wizard}>{t('wiz.open')}</button></div>
      <h3>{t('dialogs.textOnScreen')}</h3>
      <Check label={t('set.reference')} checked={s.showReference} onChange={(showReference) => set({ showReference })} />
      <Check label={t('set.translationName')} checked={s.showTranslation} onChange={(showTranslation) => set({ showTranslation })} />
      <Check label={t('set.verseNumbers')} checked={s.verseNumbers} onChange={(verseNumbers) => set({ verseNumbers })} />
      <Field label={t('dialogs.bibleCharactersPerSlideAt', { p0: s.maxChars })}><input type="range" min={120} max={800} step={20} value={s.maxChars} onChange={(e) => set({ maxChars: Number(e.target.value) })} /></Field>
      <h3>{t('dialogs.twoTranslationsOnASlide')}</h3>
      <Segmented label={t('dialogs.translationLayout')} value={s.secondLayout} onChange={(secondLayout) => set({ secondLayout })} options={[['rows', t('dialogs.oneAboveTheOther')], ['columns', t('dialogs.sideBySide')]]} />
    </>
  )
}

function Songs({ lib, save, set }: { lib: Library; save: (p: Partial<Library>) => void; set: Set }) {
  const s = lib.settings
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
      <Field label={s.maxLines ? t('dialogs.songLinesPerSlideAt', { p0: s.maxLines }) : t('dialogs.songLinesPerSlideNo')}>
        <input type="range" min={0} max={14} value={s.maxLines} onChange={(e) => set({ maxLines: Number(e.target.value) === 1 ? 2 : Number(e.target.value) })} />
      </Field>
      <Check label={t('set.credits')} checked={s.songCredits} onChange={(songCredits) => set({ songCredits })} />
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

function Screens({ s, set, openOutputs }: { s: Settings; set: Set; openOutputs: () => void }) {
  const stage = (p: Partial<Settings['stage']>): void => set({ stage: { ...s.stage, ...p } })
  return (
    <>
      <div className="tools"><button onClick={openOutputs}><AppWindow size={16} />{t('set.manageScreens')}</button></div>
      <Check label={t('set.restoreOutputs')} checked={s.restoreOutputs} onChange={(restoreOutputs) => set({ restoreOutputs })} />
      <h3>{t('set.stage')}</h3>
      <Check label={t('set.stageClock')} checked={s.stage.clock} onChange={(clock) => stage({ clock })} />
      <Check label={t('set.stageTimer')} checked={s.stage.timer} onChange={(timer) => stage({ timer })} />
      <Check label={t('set.stageNext')} checked={s.stage.next} onChange={(next) => stage({ next })} />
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

const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export function RecordTime({ since }: { since: number }) {
  return <>{t('rec.stop', { p0: clock(useNow(true) - since) })}</>
}

function Engine({ s, set, fail }: { s: Settings; set: Set; fail: (e: unknown) => void }) {
  const [models, setModels] = useState<Awaited<ReturnType<typeof window.svitlo.speechModels>> | null>(null)
  const [share, setShare] = useState<number | null>(null)
  const refresh = (): void => void window.svitlo.speechModels().then(setModels, fail)
  useEffect(() => {
    refresh()
    return window.svitlo.onModelProgress(setShare)
  }, [])
  const run = (job: Promise<unknown>): void => {
    job.catch(fail).finally(() => {
      setShare(null)
      refresh()
    })
  }
  return (
    <>
      <h3>{t('offline.engine')}</h3>
      <Segmented label={t('offline.engine')} value={s.speechEngine} onChange={(speechEngine) => set({ speechEngine })} options={[['cloud', t('offline.cloud')], ['local', t('offline.local')]]} />
      {s.speechEngine === 'local' && models && (
        <>
          <p className="hint">{t('offline.hint')}</p>
          <ul className="pick">
            {(['nano', 'small'] as const).map((m) => (
              <li key={m} data-model={m}>
                <label className="check"><input type="radio" name="model" checked={s.speechModel === m} onChange={() => set({ speechModel: m })} />{t(m === 'nano' ? 'offline.nano' : 'offline.small', { p0: models[m].mb })}</label>
                {models[m].installed ? (
                  <>
                    <span className="badge ready">{t('offline.installed')}</span>
                    <button className="icon end" aria-label={t('offline.removeModel')} onClick={() => run(window.svitlo.removeModel(m))}><Trash2 size={16} /></button>
                  </>
                ) : (
                  share === null && (
                    <span className="tools end">
                      <button onClick={() => { setShare(0); run(window.svitlo.downloadModel(m)) }}>{t('offline.download')}</button>
                      <button onClick={() => run(window.svitlo.installModel(m))}>{t('offline.fromFile')}</button>
                    </span>
                  )
                )}
              </li>
            ))}
          </ul>
          {share !== null && (
            <div className="tools">
              <progress value={share} max={1} />
              <span>{t('offline.progress', { p0: Math.round(share * 100) })}</span>
              <button onClick={() => void window.svitlo.cancelModel()}>{t('dialogs.cancel')}</button>
            </div>
          )}
        </>
      )}
    </>
  )
}

function Speech({ s, set, recorder, fail }: { s: Settings; set: Set; recorder: Recorder; fail: (e: unknown) => void }) {
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [level, setLevel] = useState<number | null>(null)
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
      const stop = await captureAudio(s, (m) => setLevel(m.level), stopTest)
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
    void window.svitlo.hasSpeechKey().then(setHasKey)
    const list = (): void => void navigator.mediaDevices.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default')))
    list()
    navigator.mediaDevices.addEventListener('devicechange', list)
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', list)
      test.current?.()
    }
  }, [])
  // Нові параметри звуку почнуть діяти з наступної перевірки, стара показувала б не те.
  useEffect(stopTest, [s.speechDevice, s.speechNoise, s.speechGain, s.allChannels])

  const store = async (value: string): Promise<void> => {
    const { stored } = await window.svitlo.setSpeechKey(value)
    setHasKey(!!value)
    setKey('')
    setNote(value ? (stored ? t('dialogs.theKeyIsSavedIn') : t('dialogs.thisSystemDoesNotSupport')) : '')
  }
  return (
    <>
      <Engine s={s} set={set} fail={fail} />
      <h3>{t('det.mode')}</h3>
      <Segmented label={t('det.mode')} value={s.speechMode} onChange={(speechMode) => set({ speechMode })} options={[['off', t('det.modeOff')], ['suggest', t('det.modeSuggest')], ['auto', t('det.modeAuto')]]} />
      <p className="hint">{t(({ off: 'det.modeOffHint', suggest: 'det.modeSuggestHint', auto: 'det.modeAutoHint' } as const)[s.speechMode])}</p>
      {s.speechMode === 'auto' && (
        <Field label={t('set.confidence', { p0: Math.round(s.speechConfidence * 100) })}><input type="range" min={0.8} max={0.97} step={0.01} value={s.speechConfidence} onChange={(e) => set({ speechConfidence: Number(e.target.value) })} /></Field>
      )}
      <Check label={t('det.quotes')} disabled={s.speechMode === 'off'} checked={s.quoteSuggest} onChange={(quoteSuggest) => set({ quoteSuggest })} />
      <Check label={t('det.songsOn')} disabled={s.speechMode === 'off'} checked={s.songSuggest} onChange={(songSuggest) => set({ songSuggest })} />
      <Check label={t('det.hold')} disabled={s.speechMode === 'off'} checked={s.holdDuringSong} onChange={(holdDuringSong) => set({ holdDuringSong })} />
      <Check label={t('set.voice')} checked={s.voiceCommands} onChange={(voiceCommands) => set({ voiceCommands })} />
      <p className="hint">{t('set.voiceHint')}</p>
      <h3>{t('dialogs.sound')}</h3>
      <Field label={t('dialogs.sourceMixerOrMicrophone')}>
        <select value={s.speechDevice} onChange={(e) => set({ speechDevice: e.target.value, speechDeviceName: devices.find((d) => d.deviceId === e.target.value)?.label ?? '' })}>
          <option value="">{t('dialogs.systemDefault')}</option>
          {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t('dialogs.source', { p0: i + 1 })}</option>)}
        </select>
      </Field>
      <Check label={t('aud.allChannels')} checked={s.allChannels} onChange={(allChannels) => set({ allChannels })} />
      <Field label={t('set.gain', { p0: Math.round(s.speechGain * 100) })}><input type="range" min={0.2} max={4} step={0.1} value={s.speechGain} onChange={(e) => set({ speechGain: Number(e.target.value) })} /></Field>
      <Check label={t('dialogs.reduceNoiseForALaptop')} checked={s.speechNoise} onChange={(speechNoise) => set({ speechNoise })} />
      <div className="tools"><button onClick={() => (level === null ? void startTest() : stopTest())}><Mic size={16} />{level === null ? t('set.test') : t('set.testStop')}</button></div>
      {level !== null && <div className="level" role="meter" aria-label={t('listening.soundLevel')} aria-valuenow={Math.round(level * 100)}><span style={{ width: `${Math.min(100, Math.sqrt(level) * 160)}%` }} /></div>}
      {testError ? <p className="speech-error" role="alert">{testError}</p> : <p className="hint">{t('set.testHint')}</p>}
      <h3>{t('rec.title')}</h3>
      <div className="tools">
        <button className={recorder.since ? 'rec-on' : ''} onClick={recorder.toggle}><Circle size={14} />{recorder.since ? <RecordTime since={recorder.since} /> : t('rec.start')}</button>
        <button onClick={() => window.svitlo.chooseFolder().then((f) => f && set({ recordFolder: f }), fail)}><FolderOpen size={16} />{t('rec.choose')}</button>
      </div>
      {s.recordFolder && <p className="hint">{t('rec.folder')}: {s.recordFolder}</p>}
      {recorder.last && <p role="status">{t('rec.saved', { p0: recorder.last.path, p1: clock(recorder.last.seconds * 1000) })}</p>}
      <p className="hint">{t('rec.hint')}</p>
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
}

function Keys({ s, set, fail }: { s: Settings; set: Set; fail: (e: unknown) => void }) {
  const [recording, setRecording] = useState<ActionId | null>(null)
  const [note, setNote] = useState('')
  const all = bindings(s.keys)
  const label = (id: ActionId): string => t(ACTIONS.find((a) => a.id === id)!.label)
  useRecorder(
    recording !== null,
    (c) => {
      if (isReserved(c)) return setNote(t('keys.reserved', { p0: combo(c) }))
      const id = recording!
      setRecording(null)
      const owner = ownerOf(s.keys, s.targets, c)
      const take = (): void => {
        set({ keys: assign(s.keys, id, c).map, targets: s.targets.filter((x) => x.combo !== c) })
        setNote(owner ? t('keys.taken', { p0: combo(c), p1: label(id), p2: ownerName(owner) }) : '')
      }
      if (!owner || ('action' in owner && owner.action === id)) return take()
      void window.svitlo.confirm(t('keys.takenAsk', { p0: combo(c), p1: ownerName(owner) }), t('keys.use')).then((yes) => yes && take())
    },
    () => setRecording(null)
  )
  const load = async (): Promise<void> => {
    try {
      const text = await window.svitlo.openText()
      if (text === null) return
      const parsed = parseKeySet(text)
      if (parsed) set(parsed)
      else fail(t('keys.badFile'))
    } catch (e) {
      fail(e)
    }
  }

  const groups = [['show', t('keys.groupShow')], ['open', t('keys.groupOpen')], ['live', t('keys.groupLive')]] as const
  return (
    <>
      <p className="hint">{t('keys.hint')}</p>
      {note && <p role="status" className="key-note">{note}</p>}
      {groups.map(([g, title]) => (
        <div key={g}>
          <h3>{title}</h3>
          <ul className="key-list">
            {ACTIONS.filter((a) => a.group === g).map((a) => (
              <li key={a.id} data-action={a.id}>
                <span>{t(a.label)}</span>
                <div>
                  {all[a.id].map((c) => (
                    <span key={c} className="keycap">
                      {combo(c)}
                      <button aria-label={t('keys.remove', { p0: combo(c), p1: t(a.label) })} onClick={() => set({ keys: unassign(s.keys, a.id, c) })}><X size={12} /></button>
                    </span>
                  ))}
                  {!all[a.id].length && recording !== a.id && <span className="muted">{t('keys.none')}</span>}
                  {recording === a.id ? (
                    <button className="recording" onClick={() => setRecording(null)}>{t('keys.press')}</button>
                  ) : (
                    <button className="icon" aria-label={`${t('keys.add')}: ${t(a.label)}`} title={t('keys.add')} onClick={(e) => { e.currentTarget.blur(); setNote(''); setRecording(a.id) }}><Plus size={15} /></button>
                  )}
                  <button className="icon" disabled={!s.keys[a.id]} aria-label={t('keys.reset', { p0: t(a.label) })} title={t('keys.reset', { p0: t(a.label) })} onClick={() => set({ keys: resetAction(s.keys, a.id) })}><RotateCcw size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <h3>{t('keys.own')}</h3>
      <p className="hint">{t('keys.ownHint')}</p>
      <ul className="key-list">
        {s.targets.map((x) => (
          <li key={x.combo}>
            <span>{x.label}</span>
            <div><span className="keycap">{comboName(x.combo)}<button aria-label={t('keys.targetRemove', { p0: comboName(x.combo) })} onClick={() => set({ targets: s.targets.filter((y) => y !== x) })}><X size={12} /></button></span></div>
          </li>
        ))}
      </ul>
      <Check label={t('keys.digits')} checked={s.digits} onChange={(digits) => set({ digits })} />
      <div className="tools">
        <button onClick={() => window.svitlo.saveText('svitlo-keys.json', keySetText(s.keys, s.targets)).catch(fail)}>{t('keys.export')}</button>
        <button onClick={() => void load()}>{t('keys.import')}</button>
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
