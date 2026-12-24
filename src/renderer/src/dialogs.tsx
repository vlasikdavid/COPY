import { getLang, t } from '../../shared/i18n'
import { Copy, FolderInput, Monitor, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { parseSong } from '../../shared/text'
import { pauseTimer, resetTimer, startTimer } from '../../shared/timer'
import type { Alert, Background, BibleStats, ImportResult, ImportScan, Library, License, LiveState, OutputRole, OutputsState, PlanItem, Song, Theme, Timer, TranslationInfo, Transition } from '../../shared/types'
import { resolveTheme, themeName } from './deck'
import { Thumb, TimerText } from './slides'
import { Check, Empty, Field, Modal, Segmented } from './ui'

type Save = (patch: Partial<Library>) => void
type Update = (patch: Partial<LiveState>) => void

export function SongDialog({ song, lib, onSave, onDelete, onClose }: {
  song: Song | null
  lib: Library
  onSave: (s: Song) => void
  onDelete: (s: Song) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Song>(song ?? { id: crypto.randomUUID(), title: '', author: '', text: '', themeId: null })
  const set = (p: Partial<Song>): void => setDraft((d) => ({ ...d, ...p }))
  const ready = draft.title.trim() !== '' && parseSong(draft.text).length > 0
  const dirty = JSON.stringify(draft) !== JSON.stringify(song) && (!!song || !!draft.title || !!draft.text)
  const close = async (): Promise<void> => { if (!dirty || (await window.svitlo.confirm(t('dialogs.closeWithoutSaving'), t('main.close')))) onClose() }
  return (
    <Modal
      wide
      title={song ? t('dialogs.editSong') : t('library.newSong')}
      onClose={close}
      footer={
        <>
          {song && <button className="danger" onClick={async () => (await window.svitlo.confirm(t('dialogs.deleteTheSong', { p0: song.title }), t('main.delete'))) && onDelete(song)}>{t('main.delete')}</button>}
          <button className="end" onClick={close}>{t('dialogs.cancel')}</button>
          <button className="primary" disabled={!ready} onClick={() => onSave({ ...draft, title: draft.title.trim() })}>{t('dialogs.save')}</button>
        </>
      }
    >
      <div className="columns">
        <Field label={t('dialogs.title')}><input autoFocus value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label={t('dialogs.number')}><input value={draft.number ?? ''} onChange={(e) => set({ number: e.target.value.trim() || undefined })} /></Field>
        <Field label={t('dialogs.author')}><input value={draft.author} onChange={(e) => set({ author: e.target.value })} /></Field>
        <Field label={t('dialogs.theme')}>
          <select value={draft.themeId ?? ''} onChange={(e) => set({ themeId: e.target.value || null })}>
            <option value="">{t('dialogs.defaultForSongs')}</option>
            {lib.themes.map((t) => <option key={t.id} value={t.id}>{themeName(t)}</option>)}
          </select>
        </Field>
      </div>
      <Field label={t('library.text')}>
        <textarea rows={16} value={draft.text} placeholder={t('dialogs.verse1FirstLineSecond')} onChange={(e) => set({ text: e.target.value })} />
      </Field>
      <p className="hint">{t('dialogs.anEmptyLineStartsA', { p0: parseSong(draft.text).length })}</p>
    </Modal>
  )
}

export function TextDialog({ item, onSave, onClose }: {
  item: Extract<PlanItem, { kind: 'text' }> | null
  onSave: (i: Extract<PlanItem, { kind: 'text' }>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(item?.title ?? '')
  const [text, setText] = useState(item?.text ?? '')
  return (
    <Modal
      title={item ? t('dialogs.editText') : t('dialogs.textInThePlan')}
      onClose={onClose}
      footer={
        <>
          <button className="end" onClick={onClose}>{t('dialogs.cancel')}</button>
          <button
            className="primary"
            disabled={!text.trim()}
            onClick={() => onSave({ id: item?.id ?? crypto.randomUUID(), kind: 'text', title: title.trim() || text.trim().split('\n')[0], text })}
          >
            {t('dialogs.save')}
          </button>
        </>
      }
    >
      <Field label={t('dialogs.nameInThePlan')}><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label={t('dialogs.textOnScreen')}><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <p className="hint">{t('dialogs.anEmptyLineStartsA2')}</p>
    </Modal>
  )
}

const sample = (): string => t('dialogs.amazingGraceHowSweetThe')

export function ThemesDialog({ lib, save, onClose }: { lib: Library; save: Save; onClose: () => void }) {
  const [id, setId] = useState(lib.settings.songThemeId)
  const theme = lib.themes.find((t) => t.id === id) ?? lib.themes[0]
  const set = (p: Partial<Theme>): void => save({ themes: lib.themes.map((t) => (t.id === theme.id ? { ...t, ...p } : t)) })
  const bg = theme.background
  const setKind = (kind: Background['kind']): void => {
    if (kind === bg.kind) return
    if (kind === 'color') set({ background: { kind, color: '#101820' } })
    if (kind === 'gradient') set({ background: { kind, from: '#14182c', to: '#33406b' } })
    if (kind === 'media' && lib.media[0]) set({ background: { kind, mediaId: lib.media[0].id }, dim: 0.4 })
  }
  const add = (source: Theme, name: string): void => {
    const copy = { ...source, id: crypto.randomUUID(), name }
    save({ themes: [...lib.themes, copy] })
    setId(copy.id)
  }
  const inUse = theme.id === lib.settings.idleThemeId || theme.id === lib.settings.songThemeId || theme.id === lib.settings.bibleThemeId
  return (
    <Modal wide title={t('main.themes')} onClose={onClose}>
      <div className="themes">
        <div>
          <ul className="theme-list">
            {lib.themes.map((t) => (
              <li key={t.id}>
                <button aria-pressed={t.id === theme.id} onClick={() => setId(t.id)}>
                  <span className="thumb"><Thumb slide={{ type: 'text', text: 'Аа', footer: '', theme: resolveTheme({ ...t, fill: false, size: 34, align: 'center', position: 'center' }, lib.media) }} /></span>
                  {themeName(t)}
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => add(theme, t('dialogs.newTheme'))}><Plus size={16} />{t('dialogs.newTheme')}</button>
        </div>
        <div className="theme-form">
          <div className="thumb big"><Thumb slide={{ type: 'text', text: sample(), footer: '', theme: resolveTheme(theme, lib.media) }} /></div>
          <div className="columns">
            <Field label={t('dialogs.title')}><input value={themeName(theme)} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Check label={t('dialogs.textFillsTheSlide')} checked={theme.fill ?? true} onChange={(fill) => set({ fill })} />
          </div>
          {!(theme.fill ?? true) && (
            <Field label={t('dialogs.textSize', { p0: theme.size })}><input type="range" min={4} max={24} step={0.5} value={theme.size} onChange={(e) => set({ size: Number(e.target.value) })} /></Field>
          )}
          <div className="columns">
            <Segmented label={t('dialogs.background')} value={bg.kind} onChange={setKind} options={[['color', t('dialogs.colour')], ['gradient', t('dialogs.gradient')], ['media', t('dialogs.file')]]} />
            {bg.kind === 'color' && <input type="color" aria-label={t('dialogs.backgroundColour')} value={bg.color} onChange={(e) => set({ background: { ...bg, color: e.target.value } })} />}
            {bg.kind === 'gradient' && (
              <span className="pair">
                <input type="color" aria-label={t('dialogs.gradientStart')} value={bg.from} onChange={(e) => set({ background: { ...bg, from: e.target.value } })} />
                <input type="color" aria-label={t('dialogs.gradientEnd')} value={bg.to} onChange={(e) => set({ background: { ...bg, to: e.target.value } })} />
              </span>
            )}
            {bg.kind === 'media' && (
              <select aria-label={t('dialogs.backgroundFile')} value={bg.mediaId} onChange={(e) => set({ background: { kind: 'media', mediaId: e.target.value } })}>
                {lib.media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </div>
          {lib.media.length === 0 && <p className="hint">{t('dialogs.toUseAnImageOr')}</p>}
          <Field label={t('dialogs.darkenBackground', { p0: Math.round(theme.dim * 100) })}><input type="range" min={0} max={0.9} step={0.05} value={theme.dim} onChange={(e) => set({ dim: Number(e.target.value) })} /></Field>
          <div className="columns">
            <Segmented label={t('dialogs.font')} value={theme.font} onChange={(font) => set({ font })} options={[['sans', t('dialogs.sansSerif')], ['serif', t('dialogs.serif')]]} />
            <Field label={t('dialogs.textColour')}><input type="color" value={theme.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
          </div>
          <div className="columns">
            <Segmented label={t('dialogs.alignment')} value={theme.align} onChange={(align) => set({ align })} options={[['left', t('dialogs.left')], ['center', t('dialogs.centre')]]} />
            <Segmented label={t('dialogs.position')} value={theme.position} onChange={(position) => set({ position })} options={[['top', t('dialogs.top')], ['center', t('dialogs.middle')], ['bottom', t('dialogs.bottom')]]} />
          </div>
          <div className="columns">
            <Check label={t('dialogs.bold')} checked={theme.bold} onChange={(bold) => set({ bold })} />
            <Check label={t('dialogs.capitalLetters')} checked={theme.uppercase} onChange={(uppercase) => set({ uppercase })} />
          </div>
          <div className="tools">
            <button disabled={theme.id === lib.settings.songThemeId} onClick={() => save({ settings: { ...lib.settings, songThemeId: theme.id } })}>{theme.id === lib.settings.songThemeId ? t('dialogs.defaultForSongs') : t('dialogs.useForSongs')}</button>
            <button disabled={theme.id === lib.settings.bibleThemeId} onClick={() => save({ settings: { ...lib.settings, bibleThemeId: theme.id } })}>{theme.id === lib.settings.bibleThemeId ? t('dialogs.defaultForBible') : t('dialogs.useForBible')}</button>
            <button aria-pressed={theme.id === lib.settings.idleThemeId} title={t('dialogs.theBackgroundShownWhenThere')} onClick={() => save({ settings: { ...lib.settings, idleThemeId: theme.id === lib.settings.idleThemeId ? null : theme.id } })}>{theme.id === lib.settings.idleThemeId ? t('dialogs.stopUsingAsIdleBackground') : t('dialogs.useAsIdleBackground')}</button>
            <button className="icon end" aria-label={t('dialogs.duplicate')} title={t('dialogs.duplicate')} onClick={() => add(theme, t('dialogs.copy', { p0: themeName(theme) }))}><Copy size={16} /></button>
            <button
              className="icon"
              aria-label={t('dialogs.deleteTheme')}
              title={inUse ? t('dialogs.aDefaultThemeCannotBe') : t('dialogs.deleteTheme')}
              disabled={inUse}
              onClick={async () => (await window.svitlo.confirm(t('dialogs.deleteTheTheme', { p0: themeName(theme) }), t('main.delete'))) && save({ themes: lib.themes.filter((t) => t.id !== theme.id) })}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <p className="hint">{t('dialogs.aSlideThatIsAlready')}</p>
        </div>
      </div>
    </Modal>
  )
}

export function TimerDialog({ timer, updateLive, onClose }: { timer: Timer; updateLive: Update; onClose: () => void }) {
  const update = (t: Timer): void => updateLive({ timer: t })
  const set = (p: Partial<Timer>): void => update({ ...timer, ...p })
  const minutes = Math.floor(timer.durationMs / 60_000)
  const seconds = Math.round((timer.durationMs % 60_000) / 1000)
  const num = (v: string, max: number): number => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)))
  return (
    <Modal title={t('main.timer')} onClose={onClose}>
      <Segmented
        label={t('dialogs.timerType')}
        value={timer.kind}
        onChange={(kind) => update({ ...resetTimer(timer), kind })}
        options={[['countdown', t('dialogs.countdown')], ['until', t('dialogs.untilATime')], ['elapsed', t('dialogs.stopwatch')]]}
      />
      <div className="timer-value"><TimerText timer={timer} /></div>
      {timer.kind === 'countdown' && (
        <div className="columns">
          <Field label={t('dialogs.minutes')}><input type="number" min={0} max={600} disabled={timer.running} value={minutes} onChange={(e) => set({ durationMs: (num(e.target.value, 600) * 60 + seconds) * 1000, accumulatedMs: 0 })} /></Field>
          <Field label={t('dialogs.seconds')}><input type="number" min={0} max={59} disabled={timer.running} value={seconds} onChange={(e) => set({ durationMs: (minutes * 60 + num(e.target.value, 59)) * 1000, accumulatedMs: 0 })} /></Field>
        </div>
      )}
      {timer.kind === 'until' && <Field label={t('dialogs.time')}><input type="time" disabled={timer.running} value={timer.until} onChange={(e) => e.target.value && set({ until: e.target.value })} /></Field>}
      {timer.kind !== 'elapsed' && <Check label={t('dialogs.keepCountingAfterTimeRuns')} checked={timer.overrun} onChange={(overrun) => set({ overrun })} />}
      <Check label={t('dialogs.showToTheHall')} checked={timer.onScreen} onChange={(onScreen) => set({ onScreen })} />
      <div className="tools">
        <button className="primary" onClick={() => update(timer.running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()))}>{timer.running ? t('dialogs.pause') : t('dialogs.start')}</button>
        <button onClick={() => update(resetTimer(timer))}>{t('dialogs.reset')}</button>
      </div>
      <p className="hint">{t('dialogs.whenThereIsTextOn')}</p>
    </Modal>
  )
}

export function AlertDialog({ live, updateLive, onClose }: { live: LiveState; updateLive: Update; onClose: () => void }) {
  const [draft, setDraft] = useState<Alert>(
    live.alert ?? { text: '', style: 'bar', position: 'bottom', scroll: false, textColor: '#ffffff', background: '#b3261e', seconds: 0 }
  )
  const set = (p: Partial<Alert>): void => setDraft((d) => ({ ...d, ...p }))
  return (
    <Modal
      title={t('dialogs.messageOverTheScreen')}
      onClose={onClose}
      footer={
        <>
          {live.alert && <button className="danger" onClick={() => updateLive({ alert: null })}>{t('dialogs.removeFromScreen')}</button>}
          <button className="primary end" disabled={!draft.text.trim()} onClick={() => { updateLive({ alert: { ...draft, text: draft.text.trim() } }); onClose() }}>{t('dialogs.show')}</button>
        </>
      }
    >
      <Field label={t('main.message')}><textarea autoFocus rows={3} value={draft.text} onChange={(e) => set({ text: e.target.value })} /></Field>
      <div className="columns">
        <Segmented label={t('dialogs.style')} value={draft.style} onChange={(style) => set({ style, scroll: style === 'bar' && draft.scroll })} options={[['bar', t('dialogs.bar')], ['card', t('dialogs.card')]]} />
        <Segmented label={t('dialogs.position')} value={draft.position} onChange={(position) => set({ position })} options={[['top', t('dialogs.top')], ['middle', t('dialogs.middle')], ['bottom', t('dialogs.bottom')]]} />
      </div>
      <div className="columns">
        <Field label={t('dialogs.textColour')}><input type="color" value={draft.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
        <Field label={t('dialogs.backgroundColour')}><input type="color" value={draft.background} onChange={(e) => set({ background: e.target.value })} /></Field>
        <Field label={t('dialogs.removeAfter')}>
          <select value={draft.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })}>
            <option value={0}>{t('dialogs.manually')}</option>
            <option value={10}>{t('dialogs.10Seconds')}</option>
            <option value={30}>{t('dialogs.30Seconds')}</option>
            <option value={60}>{t('dialogs.1Minute')}</option>
            <option value={300}>{t('dialogs.5Minutes')}</option>
          </select>
        </Field>
      </div>
      {draft.style === 'bar' && <Check label={t('dialogs.scrollingText')} checked={draft.scroll} onChange={(scroll) => set({ scroll })} />}
    </Modal>
  )
}

export function OutputsDialog({ outputs, onClose }: { outputs: OutputsState; onClose: () => void }) {
  const others = outputs.displays.filter((d) => !d.operator)
  return (
    <Modal title={t('main.screens')} onClose={onClose}>
      {others.length === 0 && (
        <Empty title={t('dialogs.noSecondScreenConnected')}>
          <p>
            {t('dialogs.connectAProjectorOrTv')}{' '}
            {navigator.userAgent.includes('Windows')
              ? t('dialogs.pressWinPAndChoose')
              : t('dialogs.systemSettingsDisplaysUseAs')}
          </p>
        </Empty>
      )}
      <ul className="displays">
        {outputs.displays.map((d) => (
          <li key={d.id}>
            <Monitor size={22} />
            <div><b>{d.label}</b><small>{d.width} × {d.height}</small></div>
            {d.operator ? (
              <span className="muted">{t('dialogs.operatorHere')}</span>
            ) : (
              <select
                aria-label={t('dialogs.whatToShowOn', { p0: d.label })}
                value={d.role ?? ''}
                onChange={(e) => void window.svitlo.setOutput(d.id, (e.target.value || null) as OutputRole | null)}
              >
                <option value="">{t('dialogs.off')}</option>
                <option value="main">{t('dialogs.hall')}</option>
                <option value="stage">{t('dialogs.stageTextForPresenters')}</option>
              </select>
            )}
          </li>
        ))}
      </ul>
      <button onClick={() => void window.svitlo.toggleOutputWindow()}>{outputs.windowOpen ? t('dialogs.closeTheOutputWindow') : t('dialogs.openOutputInAWindow')}</button>
      <p className="hint">{t('dialogs.theOutputWindowIsHandy')}</p>
    </Modal>
  )
}

export function SettingsDialog({ lib, save, importFolder, onClose }: { lib: Library; save: Save; importFolder: () => void; onClose: () => void }) {
  const s = lib.settings
  const set = (p: Partial<typeof s>): void => save({ settings: { ...s, ...p } })
  const [tab, setTab] = useState<'general' | 'screen' | 'connections' | 'keys'>('general')
  return (
    <Modal title={t('main.settings')} onClose={onClose}>
      <Segmented
        label={t('main.settings')}
        value={tab}
        onChange={setTab}
        options={[['general', t('dialogs.tabGeneral')], ['screen', t('dialogs.tabScreen')], ['connections', t('dialogs.tabConnections')], ['keys', t('dialogs.tabKeys')]]}
      />
      {tab === 'general' && (
        <>
          <h3>{t('dialogs.language')}</h3>
          <Segmented label={t('dialogs.language')} value={s.lang} onChange={(lang) => set({ lang })} options={[['uk', 'Українська'], ['en', 'English']]} />
          <h3>{t('dialogs.control')}</h3>
          <Check label={t('dialogs.showASlideOnlyOn')} checked={s.safeMode} onChange={(safeMode) => set({ safeMode })} />
        </>
      )}
      {tab === 'screen' && (
        <>
          <h3>{t('dialogs.slideTransition')}</h3>
          <Segmented<Transition> label={t('dialogs.transition')} value={s.transition} onChange={(transition) => set({ transition })} options={[['cut', t('dialogs.instant')], ['fade', t('dialogs.dissolve')], ['slide', t('dialogs.slide')], ['zoom', t('dialogs.zoom')]]} />
          {s.transition !== 'cut' && (
            <Field label={t('dialogs.durationS', { p0: (s.transitionMs / 1000).toFixed(1) })}><input type="range" min={100} max={2000} step={100} value={s.transitionMs} onChange={(e) => set({ transitionMs: Number(e.target.value) })} /></Field>
          )}
          <h3>{t('dialogs.longText')}</h3>
          <Field label={s.maxLines ? t('dialogs.songLinesPerSlideAt', { p0: s.maxLines }) : t('dialogs.songLinesPerSlideNo')}>
            <input type="range" min={0} max={14} value={s.maxLines} onChange={(e) => set({ maxLines: Number(e.target.value) === 1 ? 2 : Number(e.target.value) })} />
          </Field>
          <Field label={t('dialogs.bibleCharactersPerSlideAt', { p0: s.maxChars })}><input type="range" min={120} max={800} step={20} value={s.maxChars} onChange={(e) => set({ maxChars: Number(e.target.value) })} /></Field>
          <h3>{t('dialogs.twoTranslationsOnASlide')}</h3>
          <Segmented label={t('dialogs.translationLayout')} value={s.secondLayout} onChange={(secondLayout) => set({ secondLayout })} options={[['rows', t('dialogs.oneAboveTheOther')], ['columns', t('dialogs.sideBySide')]]} />
        </>
      )}
      {tab === 'connections' && (
        <>
          <h3>{t('dialogs.movingFromVisiobible')}</h3>
          <div className="tools"><button onClick={importFolder}><FolderInput size={16} />{t('dialogs.chooseTheVisiobibleFolder')}</button></div>
          <p className="hint">{t('dialogs.theAppFindsSongbooksAnd')}</p>
          <h3>{t('dialogs.obsCaptions')}</h3>
          <Check label={t('dialogs.sendTextToObsOn')} checked={s.obs} onChange={(obs) => set({ obs })} />
          {s.obs && (
            <>
              <Field label={t('dialogs.port')}><input type="number" min={1024} max={65535} defaultValue={s.obsPort} onBlur={(e) => { const p = Math.floor(Number(e.target.value)); if (p >= 1024 && p <= 65535 && p !== s.obsPort) set({ obsPort: p }) }} /></Field>
              <p className="hint">{t('dialogs.inObsAddABrowser')} <code>http://localhost:{s.obsPort}/</code>{t('dialogs.size19201080TheBackground')} <code>?top</code>{t('dialogs.toTheAddressToPut')} <code>?plain</code>{t('dialogs.toRemoveTheBacking')}</p>
            </>
          )}
        </>
      )}
      {tab === 'keys' && (
          <dl className="keys">
            <dt>{t('dialogs.orSpace')}</dt><dd>{t('dialogs.nextSlide')}</dd>
            <dt>←</dt><dd>{t('dialogs.previousSlide')}</dd>
            <dt>B</dt><dd>{t('dialogs.blackScreen')}</dd>
            <dt>{t('dialogs.cOrF2')}</dt><dd>{t('dialogs.clearTheTextTheBackground')}</dd>
            <dt>Ctrl/⌘ + Shift + B</dt><dd>{t('dialogs.blackOutAllScreens')}</dd>
            <dt>{t('search.keys')}</dt><dd>{t('search.title')}</dd>
          <dt>Alt + ↑ ↓</dt><dd>{t('dialogs.moveTheSelectedPlanItem')}</dd>
          </dl>
      )}
    </Modal>
  )
}

export function SpeechDialog({ lib, save, onClose }: { lib: Library; save: Save; onClose: () => void }) {
  const s = lib.settings
  const set = (p: Partial<typeof s>): void => save({ settings: { ...s, ...p } })
  const [hasKey, setHasKey] = useState<boolean | null>(null)
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    void window.svitlo.hasSpeechKey().then(setHasKey)
    const list = (): void => void navigator.mediaDevices.enumerateDevices().then((d) => setDevices(d.filter((x) => x.kind === 'audioinput' && x.deviceId !== 'default')))
    list()
    navigator.mediaDevices.addEventListener('devicechange', list)
    return () => navigator.mediaDevices.removeEventListener('devicechange', list)
  }, [])
  const store = async (value: string): Promise<void> => {
    const { stored } = await window.svitlo.setSpeechKey(value)
    setHasKey(!!value)
    setKey('')
    setNote(value ? (stored ? t('dialogs.theKeyIsSavedIn') : t('dialogs.thisSystemDoesNotSupport')) : '')
  }
  return (
    <Modal title={t('dialogs.sermonListening')} onClose={onClose}>
      <h3>{t('dialogs.whenABibleReferenceIs')}</h3>
      <Segmented label={t('dialogs.mode')} value={s.speechMode} onChange={(speechMode) => set({ speechMode })} options={[['suggest', t('dialogs.suggest')], ['auto', t('dialogs.showAtOnce')]]} />
      <p className="hint">{s.speechMode === 'auto' ? t('dialogs.aClearlySpokenReferenceWith') : t('dialogs.theReferenceAppearsInThe')}</p>
      <Check label={t('dialogs.recogniseVersesByQuoteWithout')} checked={s.speechQuotes} onChange={(speechQuotes) => set({ speechQuotes })} />
      <h3>{t('dialogs.sound')}</h3>
      <Field label={t('dialogs.sourceMixerOrMicrophone')}>
        <select value={s.speechDevice} onChange={(e) => set({ speechDevice: e.target.value })}>
          <option value="">{t('dialogs.systemDefault')}</option>
          {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t('dialogs.source', { p0: i + 1 })}</option>)}
        </select>
      </Field>
      <Check label={t('dialogs.reduceNoiseForALaptop')} checked={s.speechNoise} onChange={(speechNoise) => set({ speechNoise })} />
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
    </Modal>
  )
}

const langs = (): Record<string, string> => ({
  uk: t('dialogs.ukrainian'), ru: t('dialogs.russian'), be: t('dialogs.belarusian'), bg: t('dialogs.bulgarian'), ky: t('dialogs.kyrgyz'), pl: t('dialogs.polish'), de: t('dialogs.german'), en: t('dialogs.english'), other: t('dialogs.languageNotDetected')
})
const langName = (code: string): string => langs()[code] ?? code
const licenses = (): Record<License, [string, string]> => ({
  ready: ['Ready', t('dialogs.freeTranslationPublicDomain')],
  licensed: ['Licensed', t('dialogs.protectedByCopyrightTheRights')],
  unknown: [t('dialogs.statusUnknown'), t('dialogs.checkTheTermsOfUse')]
})
const LicenseBadge = ({ license }: { license: License }) => <span className={`badge ${license}`} title={licenses()[license][1]}>{licenses()[license][0]}</span>
const size = (b: BibleStats): string => t('dialogs.booksChaptersVerses', { p0: b.books, p1: b.chapters, p2: b.verses })

/** Спершу показує знайдене, записує лише після підтвердження. Наперед вибрано українське. */
export function ImportDialog({ scan, commit, onClose }: { scan: ImportScan; commit: (ids: string[]) => Promise<ImportResult>; onClose: () => void }) {
  const [chosen, setChosen] = useState(() => new Set([...scan.books, ...scan.bibles].filter((x) => x.lang === 'uk').map((x) => x.id)))
  const [state, setState] = useState<'choose' | 'busy' | ImportResult>('choose')
  const [error, setError] = useState('')
  const toggle = (id: string): void => setChosen((c) => { const n = new Set(c); if (!n.delete(id)) n.add(id); return n })
  const run = async (): Promise<void> => {
    setState('busy')
    setError('')
    try {
      setState(await commit([...chosen]))
    } catch (e) {
      setState('choose')
      setError(t('dialogs.couldNotWriteTheData', { p0: (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
    }
  }
  const done = typeof state === 'object' ? state : null
  const skipped = [...scan.books, ...scan.bibles].filter((x) => !chosen.has(x.id))
  const empty = scan.books.length + scan.bibles.length === 0
  return (
    <Modal
      wide
      title={t('library.import')}
      onClose={onClose}
      footer={
        done || empty ? (
          <button className="primary end" onClick={onClose}>{t('dialogs.done')}</button>
        ) : (
          <>
            <button className="end" disabled={state === 'busy'} onClick={onClose}>{t('dialogs.cancel')}</button>
            <button className="primary" disabled={state === 'busy' || !chosen.size} onClick={() => void run()}>{state === 'busy' ? t('dialogs.saving') : t('dialogs.importSelected', { p0: chosen.size })}</button>
          </>
        )
      }
    >
      {error && <p className="speech-error" role="alert">{error}</p>}
      {empty && <p>{t('dialogs.noSongbooksOrBibleTranslations')}</p>}
      {done && (
        <>
          {scan.books.length > 0 && <p>{t('dialogs.songsAddedAlreadyInThe', { p0: done.added, p1: done.duplicates })}</p>}
          {done.translations.length > 0 && <div><h3>{t('dialogs.translationsAdded')}</h3><ul>{done.translations.map((t) => <li key={t.id}>{t.name}: {size(t)}</li>)}</ul></div>}
          {skipped.length > 0 && <div><h3>{t('dialogs.skippedBecauseNotSelected')}</h3><ul className="hint">{skipped.map((x) => <li key={x.id}>{x.name} ({x.file}), {langName(x.lang)}</li>)}</ul></div>}
        </>
      )}
      {!done && scan.bibles.length > 0 && (
        <div>
          <h3>{t('dialogs.bibleTranslations')}</h3>
          <ul className="pick">
            {scan.bibles.map((b) => (
              <li key={b.id}>
                <Check label={getLang() === 'en' ? b.nameEn : b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <LicenseBadge license={b.license} />
                <small>{b.file}, {langName(b.lang)}, {size(b)}{b.partial && t('dialogs.partial')}{b.exists && t('dialogs.willUpdateTheExistingOne')}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!done && scan.books.length > 0 && (
        <div>
          <h3>{t('dialogs.songbooks')}</h3>
          <ul className="pick">
            {scan.books.map((b) => (
              <li key={b.id}>
                <Check label={b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <small>{t('dialogs.songbookLine', { p0: b.file, p1: langName(b.lang), p2: b.count })}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {scan.failed.length > 0 && <div><h3>{t('dialogs.couldNotRead')}</h3><ul className="hint">{scan.failed.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
    </Modal>
  )
}

export function TranslationsDialog({ translations, add, remove, onClose }: {
  translations: TranslationInfo[]
  add: () => void
  remove: (t: TranslationInfo) => void
  onClose: () => void
}) {
  return (
    <Modal wide title={t('dialogs.bibleTranslations')} onClose={onClose} footer={<button className="primary" onClick={add}>{t('dialogs.addTranslation')}</button>}>
      <ul className="pick">
        {translations.map((x) => (
          <li key={x.id}>
            <b>{getLang() === 'en' ? x.nameEn : x.name}</b>
            <LicenseBadge license={x.license} />
            <small>{langName(x.lang)}, {size(x)}{x.partial && t('dialogs.partial')}</small>
            {x.custom && <button className="icon end" aria-label={t('dialogs.deleteTranslation', { p0: x.name })} onClick={() => remove(x)}><Trash2 size={16} /></button>}
          </li>
        ))}
      </ul>
      <p className="hint">{t('dialogs.biblequoteZipOrBibleqtIni')}</p>
    </Modal>
  )
}
