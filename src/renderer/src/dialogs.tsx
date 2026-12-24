import { Copy, FolderInput, Monitor, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { parseSong } from '../../shared/text'
import { pauseTimer, resetTimer, startTimer } from '../../shared/timer'
import type { Alert, Background, BibleStats, ImportResult, ImportScan, Library, License, LiveState, OutputRole, OutputsState, PlanItem, Song, Theme, Timer, TranslationInfo, Transition } from '../../shared/types'
import { resolveTheme } from './deck'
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
  const close = async (): Promise<void> => { if (!dirty || (await window.svitlo.confirm('Закрити без збереження?', 'Закрити'))) onClose() }
  return (
    <Modal
      wide
      title={song ? 'Редагувати пісню' : 'Нова пісня'}
      onClose={close}
      footer={
        <>
          {song && <button className="danger" onClick={async () => (await window.svitlo.confirm(`Видалити пісню «${song.title}»?`, 'Видалити')) && onDelete(song)}>Видалити</button>}
          <button className="end" onClick={close}>Скасувати</button>
          <button className="primary" disabled={!ready} onClick={() => onSave({ ...draft, title: draft.title.trim() })}>Зберегти</button>
        </>
      }
    >
      <div className="columns">
        <Field label="Назва"><input autoFocus value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Номер"><input value={draft.number ?? ''} onChange={(e) => set({ number: e.target.value.trim() || undefined })} /></Field>
        <Field label="Автор"><input value={draft.author} onChange={(e) => set({ author: e.target.value })} /></Field>
        <Field label="Тема">
          <select value={draft.themeId ?? ''} onChange={(e) => set({ themeId: e.target.value || null })}>
            <option value="">Стандартна для пісень</option>
            {lib.themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Текст">
        <textarea rows={16} value={draft.text} placeholder={'[Куплет 1]\nПерший рядок\nДругий рядок\n\n[Приспів]\nРядок приспіву'} onChange={(e) => set({ text: e.target.value })} />
      </Field>
      <p className="hint">Порожній рядок починає новий слайд. Назву частини пишіть у квадратних дужках. Слайдів: {parseSong(draft.text).length}</p>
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
      title={item ? 'Редагувати текст' : 'Текст у плані'}
      onClose={onClose}
      footer={
        <>
          <button className="end" onClick={onClose}>Скасувати</button>
          <button
            className="primary"
            disabled={!text.trim()}
            onClick={() => onSave({ id: item?.id ?? crypto.randomUUID(), kind: 'text', title: title.trim() || text.trim().split('\n')[0], text })}
          >
            Зберегти
          </button>
        </>
      }
    >
      <Field label="Назва для плану"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Текст на екрані"><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <p className="hint">Порожній рядок починає новий слайд.</p>
    </Modal>
  )
}

const SAMPLE = 'Боже великий, єдиний,\nНам Україну храни'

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
    <Modal wide title="Теми" onClose={onClose}>
      <div className="themes">
        <div>
          <ul className="theme-list">
            {lib.themes.map((t) => (
              <li key={t.id}>
                <button aria-pressed={t.id === theme.id} onClick={() => setId(t.id)}>
                  <span className="thumb"><Thumb slide={{ type: 'text', text: 'Аа', footer: '', theme: resolveTheme({ ...t, fill: false, size: 34, align: 'center', position: 'center' }, lib.media) }} /></span>
                  {t.name}
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => add(theme, 'Нова тема')}><Plus size={16} />Нова тема</button>
        </div>
        <div className="theme-form">
          <div className="thumb big"><Thumb slide={{ type: 'text', text: SAMPLE, footer: '', theme: resolveTheme(theme, lib.media) }} /></div>
          <div className="columns">
            <Field label="Назва"><input value={theme.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Check label="Текст на весь слайд" checked={theme.fill ?? true} onChange={(fill) => set({ fill })} />
          </div>
          {!(theme.fill ?? true) && (
            <Field label={`Розмір тексту: ${theme.size}%`}><input type="range" min={4} max={24} step={0.5} value={theme.size} onChange={(e) => set({ size: Number(e.target.value) })} /></Field>
          )}
          <div className="columns">
            <Segmented label="Фон" value={bg.kind} onChange={setKind} options={[['color', 'Колір'], ['gradient', 'Градієнт'], ['media', 'Файл']]} />
            {bg.kind === 'color' && <input type="color" aria-label="Колір фону" value={bg.color} onChange={(e) => set({ background: { ...bg, color: e.target.value } })} />}
            {bg.kind === 'gradient' && (
              <span className="pair">
                <input type="color" aria-label="Початок градієнта" value={bg.from} onChange={(e) => set({ background: { ...bg, from: e.target.value } })} />
                <input type="color" aria-label="Кінець градієнта" value={bg.to} onChange={(e) => set({ background: { ...bg, to: e.target.value } })} />
              </span>
            )}
            {bg.kind === 'media' && (
              <select aria-label="Файл фону" value={bg.mediaId} onChange={(e) => set({ background: { kind: 'media', mediaId: e.target.value } })}>
                {lib.media.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </div>
          {lib.media.length === 0 && <p className="hint">Щоб поставити фоном зображення чи відео, спершу додайте файл на вкладці «Медіа».</p>}
          <Field label={`Затемнення фону: ${Math.round(theme.dim * 100)}%`}><input type="range" min={0} max={0.9} step={0.05} value={theme.dim} onChange={(e) => set({ dim: Number(e.target.value) })} /></Field>
          <div className="columns">
            <Segmented label="Шрифт" value={theme.font} onChange={(font) => set({ font })} options={[['sans', 'Без засічок'], ['serif', 'Із засічками']]} />
            <Field label="Колір тексту"><input type="color" value={theme.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
          </div>
          <div className="columns">
            <Segmented label="Вирівнювання" value={theme.align} onChange={(align) => set({ align })} options={[['left', 'Ліворуч'], ['center', 'По центру']]} />
            <Segmented label="Положення" value={theme.position} onChange={(position) => set({ position })} options={[['top', 'Угорі'], ['center', 'Посередині'], ['bottom', 'Унизу']]} />
          </div>
          <div className="columns">
            <Check label="Жирний" checked={theme.bold} onChange={(bold) => set({ bold })} />
            <Check label="Великі літери" checked={theme.uppercase} onChange={(uppercase) => set({ uppercase })} />
          </div>
          <div className="tools">
            <button disabled={theme.id === lib.settings.songThemeId} onClick={() => save({ settings: { ...lib.settings, songThemeId: theme.id } })}>{theme.id === lib.settings.songThemeId ? 'Стандартна для пісень' : 'Зробити для пісень'}</button>
            <button disabled={theme.id === lib.settings.bibleThemeId} onClick={() => save({ settings: { ...lib.settings, bibleThemeId: theme.id } })}>{theme.id === lib.settings.bibleThemeId ? 'Стандартна для Біблії' : 'Зробити для Біблії'}</button>
            <button aria-pressed={theme.id === lib.settings.idleThemeId} title="Фон, який видно, коли тексту на екрані немає" onClick={() => save({ settings: { ...lib.settings, idleThemeId: theme.id === lib.settings.idleThemeId ? null : theme.id } })}>{theme.id === lib.settings.idleThemeId ? 'Прибрати фон очікування' : 'Зробити фоном очікування'}</button>
            <button className="icon end" aria-label="Зробити копію" title="Зробити копію" onClick={() => add(theme, `${theme.name}, копія`)}><Copy size={16} /></button>
            <button
              className="icon"
              aria-label="Видалити тему"
              title={inUse ? 'Стандартну тему не можна видалити' : 'Видалити тему'}
              disabled={inUse}
              onClick={async () => (await window.svitlo.confirm(`Видалити тему «${theme.name}»?`, 'Видалити')) && save({ themes: lib.themes.filter((t) => t.id !== theme.id) })}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <p className="hint">Слайд, який уже на екрані, зміниться після повторного показу.</p>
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
    <Modal title="Таймер" onClose={onClose}>
      <Segmented
        label="Вид таймера"
        value={timer.kind}
        onChange={(kind) => update({ ...resetTimer(timer), kind })}
        options={[['countdown', 'Зворотний відлік'], ['until', 'До часу'], ['elapsed', 'Секундомір']]}
      />
      <div className="timer-value"><TimerText timer={timer} /></div>
      {timer.kind === 'countdown' && (
        <div className="columns">
          <Field label="Хвилини"><input type="number" min={0} max={600} disabled={timer.running} value={minutes} onChange={(e) => set({ durationMs: (num(e.target.value, 600) * 60 + seconds) * 1000, accumulatedMs: 0 })} /></Field>
          <Field label="Секунди"><input type="number" min={0} max={59} disabled={timer.running} value={seconds} onChange={(e) => set({ durationMs: (minutes * 60 + num(e.target.value, 59)) * 1000, accumulatedMs: 0 })} /></Field>
        </div>
      )}
      {timer.kind === 'until' && <Field label="Час"><input type="time" disabled={timer.running} value={timer.until} onChange={(e) => e.target.value && set({ until: e.target.value })} /></Field>}
      {timer.kind !== 'elapsed' && <Check label="Рахувати далі, коли час вийде" checked={timer.overrun} onChange={(overrun) => set({ overrun })} />}
      <Check label="Показувати залі" checked={timer.onScreen} onChange={(onScreen) => set({ onScreen })} />
      <div className="tools">
        <button className="primary" onClick={() => update(timer.running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()))}>{timer.running ? 'Пауза' : 'Почати'}</button>
        <button onClick={() => update(resetTimer(timer))}>Скинути</button>
      </div>
      <p className="hint">Коли на екрані є текст, таймер показується в кутку. На порожньому екрані він великий.</p>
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
      title="Повідомлення поверх екрана"
      onClose={onClose}
      footer={
        <>
          {live.alert && <button className="danger" onClick={() => updateLive({ alert: null })}>Прибрати з екрана</button>}
          <button className="primary end" disabled={!draft.text.trim()} onClick={() => { updateLive({ alert: { ...draft, text: draft.text.trim() } }); onClose() }}>Показати</button>
        </>
      }
    >
      <Field label="Повідомлення"><textarea autoFocus rows={3} value={draft.text} onChange={(e) => set({ text: e.target.value })} /></Field>
      <div className="columns">
        <Segmented label="Вигляд" value={draft.style} onChange={(style) => set({ style, scroll: style === 'bar' && draft.scroll })} options={[['bar', 'Смуга'], ['card', 'Картка']]} />
        <Segmented label="Положення" value={draft.position} onChange={(position) => set({ position })} options={[['top', 'Угорі'], ['middle', 'Посередині'], ['bottom', 'Унизу']]} />
      </div>
      <div className="columns">
        <Field label="Колір тексту"><input type="color" value={draft.textColor} onChange={(e) => set({ textColor: e.target.value })} /></Field>
        <Field label="Колір фону"><input type="color" value={draft.background} onChange={(e) => set({ background: e.target.value })} /></Field>
        <Field label="Прибрати через">
          <select value={draft.seconds} onChange={(e) => set({ seconds: Number(e.target.value) })}>
            <option value={0}>Вручну</option>
            <option value={10}>10 секунд</option>
            <option value={30}>30 секунд</option>
            <option value={60}>1 хвилину</option>
            <option value={300}>5 хвилин</option>
          </select>
        </Field>
      </div>
      {draft.style === 'bar' && <Check label="Рухомий рядок" checked={draft.scroll} onChange={(scroll) => set({ scroll })} />}
    </Modal>
  )
}

export function OutputsDialog({ outputs, onClose }: { outputs: OutputsState; onClose: () => void }) {
  const others = outputs.displays.filter((d) => !d.operator)
  return (
    <Modal title="Екрани" onClose={onClose}>
      {others.length === 0 && (
        <Empty title="Другий екран не під'єднано">
          <p>
            Під'єднайте проєктор або телевізор і вимкніть дублювання екрана.{' '}
            {navigator.userAgent.includes('Windows')
              ? 'Натисніть Win + P і виберіть «Розширити».'
              : '«Системні параметри», «Дисплеї», «Використовувати як: розширений дисплей».'}
          </p>
        </Empty>
      )}
      <ul className="displays">
        {outputs.displays.map((d) => (
          <li key={d.id}>
            <Monitor size={22} />
            <div><b>{d.label}</b><small>{d.width} × {d.height}</small></div>
            {d.operator ? (
              <span className="muted">Тут пульт</span>
            ) : (
              <select
                aria-label={`Що показувати на екрані ${d.label}`}
                value={d.role ?? ''}
                onChange={(e) => void window.svitlo.setOutput(d.id, (e.target.value || null) as OutputRole | null)}
              >
                <option value="">Вимкнено</option>
                <option value="main">Зала</option>
                <option value="stage">Сцена (текст для ведучих)</option>
              </select>
            )}
          </li>
        ))}
      </ul>
      <button onClick={() => void window.svitlo.toggleOutputWindow()}>{outputs.windowOpen ? 'Закрити вікно виводу' : 'Відкрити вивід у вікні'}</button>
      <p className="hint">Вивід у вікні зручний для перевірки без проєктора або для захоплення в OBS. Вибрані екрани вмикаються самі під час наступного запуску.</p>
    </Modal>
  )
}

export function SettingsDialog({ lib, save, importFolder, onClose }: { lib: Library; save: Save; importFolder: () => void; onClose: () => void }) {
  const s = lib.settings
  const set = (p: Partial<typeof s>): void => save({ settings: { ...s, ...p } })
  return (
    <Modal title="Налаштування" onClose={onClose}>
      <h3>Перехід між слайдами</h3>
      <Segmented<Transition> label="Перехід" value={s.transition} onChange={(transition) => set({ transition })} options={[['cut', 'Миттєвий'], ['fade', 'Розчинення'], ['slide', 'Зсув'], ['zoom', 'Наближення']]} />
      {s.transition !== 'cut' && (
        <Field label={`Тривалість: ${(s.transitionMs / 1000).toFixed(1)} с`}><input type="range" min={100} max={2000} step={100} value={s.transitionMs} onChange={(e) => set({ transitionMs: Number(e.target.value) })} /></Field>
      )}
      <h3>Довгий текст</h3>
      <Field label={s.maxLines ? `Рядків пісні на слайд, не більше: ${s.maxLines}` : 'Рядків пісні на слайд: без обмежень'}>
        <input type="range" min={0} max={14} value={s.maxLines} onChange={(e) => set({ maxLines: Number(e.target.value) === 1 ? 2 : Number(e.target.value) })} />
      </Field>
      <Field label={`Знаків Біблії на слайд, не більше: ${s.maxChars}`}><input type="range" min={120} max={800} step={20} value={s.maxChars} onChange={(e) => set({ maxChars: Number(e.target.value) })} /></Field>
      <h3>Два переклади на слайді</h3>
      <Segmented label="Розташування перекладів" value={s.secondLayout} onChange={(secondLayout) => set({ secondLayout })} options={[['rows', 'Один під одним'], ['columns', 'Поруч']]} />
      <h3>Титри для OBS</h3>
      <Check label="Передавати текст в OBS на цьому комп'ютері" checked={s.obs} onChange={(obs) => set({ obs })} />
      {s.obs && (
        <>
          <Field label="Порт"><input type="number" min={1024} max={65535} defaultValue={s.obsPort} onBlur={(e) => { const p = Math.floor(Number(e.target.value)); if (p >= 1024 && p <= 65535 && p !== s.obsPort) set({ obsPort: p }) }} /></Field>
          <p className="hint">В OBS додайте джерело «Браузер» з адресою <code>http://localhost:{s.obsPort}/</code>, розмір 1920 × 1080. Фон прозорий. Додайте в кінець адреси <code>?top</code>, щоб титри були вгорі, або <code>?plain</code>, щоб прибрати підкладку.</p>
        </>
      )}
      <h3>Керування</h3>
      <Check label="Показувати слайд лише подвійним натисканням" checked={s.safeMode} onChange={(safeMode) => set({ safeMode })} />
      <h3>Перенесення з VisioBible</h3>
      <div className="tools"><button onClick={importFolder}><FolderInput size={16} />Вибрати теку VisioBible</button></div>
      <p className="hint">Програма знайде в ній пісенники й переклади Біблії та скопіює їх до себе. Тека не зміниться. Архів .zip із даними додайте кнопкою «Імпорт» на вкладці «Пісні».</p>
      <h3>Клавіші</h3>
      <dl className="keys">
        <dt>→ або пробіл</dt><dd>наступний слайд</dd>
        <dt>←</dt><dd>попередній слайд</dd>
        <dt>B</dt><dd>чорний екран</dd>
        <dt>C або F2</dt><dd>прибрати текст, фон лишається</dd>
        <dt>Ctrl/⌘ + Shift + B</dt><dd>погасити всі екрани</dd>
        <dt>Alt + ↑ ↓</dt><dd>перемістити вибране в плані</dd>
      </dl>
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
    setNote(value ? (stored ? 'Ключ збережено в зашифрованому вигляді.' : 'Система не підтримує шифрування, тому ключ діятиме лише до закриття програми.') : '')
  }
  return (
    <Modal title="Слухання проповіді" onClose={onClose}>
      <h3>Коли почуто місце з Біблії</h3>
      <Segmented label="Режим" value={s.speechMode} onChange={(speechMode) => set({ speechMode })} options={[['suggest', 'Пропонувати'], ['auto', 'Показувати одразу']]} />
      <p className="hint">{s.speechMode === 'auto' ? 'Чітко назване місце з віршем одразу йде на екран. Цитати без адреси все одно лише пропонуються.' : 'Місце з’являється у списку, а на екран іде після вашого натискання.'}</p>
      <Check label="Впізнавати вірші за цитатою, без назви місця" checked={s.speechQuotes} onChange={(speechQuotes) => set({ speechQuotes })} />
      <h3>Звук</h3>
      <Field label="Джерело (мікшер або мікрофон)">
        <select value={s.speechDevice} onChange={(e) => set({ speechDevice: e.target.value })}>
          <option value="">Стандартне в системі</option>
          {devices.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Джерело ${i + 1}`}</option>)}
        </select>
      </Field>
      <Check label="Приглушувати шум (для мікрофона ноутбука, не для мікшера)" checked={s.speechNoise} onChange={(speechNoise) => set({ speechNoise })} />
      <h3>Ключ Deepgram</h3>
      {hasKey ? (
        <div className="tools"><span>Ключ додано</span><button className="danger" onClick={() => void store('')}>Видалити ключ</button></div>
      ) : (
        <form className="tools" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void store(key.trim()) }}>
          <input type="password" aria-label="Ключ Deepgram" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="primary" disabled={!key.trim()}>Зберегти ключ</button>
        </form>
      )}
      {note && <p className="hint">{note}</p>}
      <p className="hint">Ключ створюють на console.deepgram.com. Поки слухання ввімкнено, звук передається до Deepgram через інтернет. Програма його не записує.</p>
    </Modal>
  )
}

const LANGS: Record<string, string> = {
  uk: 'українська', ru: 'російська', be: 'білоруська', bg: 'болгарська', ky: 'киргизька', pl: 'польська', de: 'німецька', en: 'англійська', other: 'мову не визначено'
}
const LICENSES: Record<License, [string, string]> = {
  ready: ['Ready', 'Вільний переклад, суспільне надбання'],
  licensed: ['Licensed', 'Захищений авторським правом: потрібен дозвіл правовласника'],
  unknown: ['Статус невідомий', 'Перевірте умови використання у видавця']
}
const LicenseBadge = ({ license }: { license: License }) => <span className={`badge ${license}`} title={LICENSES[license][1]}>{LICENSES[license][0]}</span>
const size = (b: BibleStats): string => `книг: ${b.books}, розділів: ${b.chapters}, віршів: ${b.verses}`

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
      setError(`Не вдалося записати дані на диск. ${(e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
    }
  }
  const done = typeof state === 'object' ? state : null
  const skipped = [...scan.books, ...scan.bibles].filter((x) => !chosen.has(x.id))
  const empty = scan.books.length + scan.bibles.length === 0
  return (
    <Modal
      wide
      title="Імпорт"
      onClose={onClose}
      footer={
        done || empty ? (
          <button className="primary end" onClick={onClose}>Готово</button>
        ) : (
          <>
            <button className="end" disabled={state === 'busy'} onClick={onClose}>Скасувати</button>
            <button className="primary" disabled={state === 'busy' || !chosen.size} onClick={() => void run()}>{state === 'busy' ? 'Записую…' : `Імпортувати вибране (${chosen.size})`}</button>
          </>
        )
      }
    >
      {error && <p className="speech-error" role="alert">{error}</p>}
      {empty && <p>Пісенників і перекладів Біблії тут не знайдено.</p>}
      {done && (
        <>
          {scan.books.length > 0 && <p>Додано пісень: {done.added}. Уже були в бібліотеці: {done.duplicates}</p>}
          {done.translations.length > 0 && <div><h3>Додано переклади</h3><ul>{done.translations.map((t) => <li key={t.id}>{t.name}: {size(t)}</li>)}</ul></div>}
          {skipped.length > 0 && <div><h3>Пропущено, бо не вибрано</h3><ul className="hint">{skipped.map((x) => <li key={x.id}>{x.name} ({x.file}), {LANGS[x.lang] ?? x.lang}</li>)}</ul></div>}
        </>
      )}
      {!done && scan.bibles.length > 0 && (
        <div>
          <h3>Переклади Біблії</h3>
          <ul className="pick">
            {scan.bibles.map((b) => (
              <li key={b.id}>
                <Check label={b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <LicenseBadge license={b.license} />
                <small>{b.file}, {LANGS[b.lang] ?? b.lang}, {size(b)}{b.partial && ', частковий'}{b.exists && ', оновить наявний'}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!done && scan.books.length > 0 && (
        <div>
          <h3>Пісенники</h3>
          <ul className="pick">
            {scan.books.map((b) => (
              <li key={b.id}>
                <Check label={b.name} checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
                <small>{b.file}, {LANGS[b.lang] ?? b.lang}, пісень: {b.count}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {scan.failed.length > 0 && <div><h3>Не вдалося прочитати</h3><ul className="hint">{scan.failed.map((f, i) => <li key={i}>{f}</li>)}</ul></div>}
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
    <Modal wide title="Переклади Біблії" onClose={onClose} footer={<button className="primary" onClick={add}>Додати переклад</button>}>
      <ul className="pick">
        {translations.map((t) => (
          <li key={t.id}>
            <b>{t.name}</b>
            <LicenseBadge license={t.license} />
            <small>{LANGS[t.lang] ?? t.lang}, {size(t)}{t.partial && ', частковий'}</small>
            {t.custom && <button className="icon end" aria-label={`Видалити переклад ${t.name}`} onClick={() => remove(t)}><Trash2 size={16} /></button>}
          </li>
        ))}
      </ul>
      <p className="hint">Підходять модулі BibleQuote (.zip або bibleqt.ini), MyBible (.SQLite3) і JSON. Ready означає вільний переклад, Licensed: потрібен дозвіл правовласника.</p>
    </Modal>
  )
}
