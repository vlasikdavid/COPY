import { t } from '../../shared/i18n'
import { X } from 'lucide-react'
import { Component, useEffect, useRef, type ReactNode } from 'react'

/** Збій інтерфейсу під час служіння: пульт перезапускається сам, показане на екрані зберігає головний процес. */
export class CrashGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  componentDidCatch(error: unknown): void {
    console.error(error)
    const last = Number(sessionStorage.getItem('crash') ?? 0)
    sessionStorage.setItem('crash', String(Date.now()))
    if (Date.now() - last > 15_000) location.reload()
  }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div className="empty" style={{ paddingTop: '30vh' }}>
        <strong>{t('ui.theOperatorWindowStoppedBecause')}</strong>
        <p>{t('ui.whatIsOnTheHall')}</p>
        <button className="primary" onClick={() => location.reload()}>{t('ui.restartTheOperatorWindow')}</button>
      </div>
    )
  }
}

export function Modal({ title, onClose, children, footer, wide, full, large }: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
  full?: boolean
  large?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className={full ? 'full-size' : large ? 'large' : wide ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); onClose() }} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="icon" onClick={onClose} aria-label={t('main.close')}><X size={18} /></button>
      </header>
      <div className="dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children}</div>
}
