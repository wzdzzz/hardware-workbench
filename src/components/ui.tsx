import { useId, type ReactNode } from 'react'
import { createStore, useStore } from '../utils/store'

const toastStore = createStore<{ id: number; text: string } | null>(null)
let toastTimer = 0

export function toast(text: string) {
  toastStore.set({ id: Date.now(), text })
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastStore.set(null), 2000)
}

export function Toaster() {
  const t = useStore(toastStore)
  return <div className={`toast ${t ? 'show' : ''}`} role="status" aria-live="polite">{t?.text}</div>
}

export async function copyText(text: string, label = '已复制') {
  try {
    await navigator.clipboard.writeText(text)
    toast(label)
  } catch {
    toast('复制失败，浏览器拒绝了剪贴板权限')
  }
}

export function Panel({ title, extra, children, className = '', bodyClass = '' }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`panel ${className}`}>
      {(title || extra) && (
        <header className="panel-head">
          <h2>{title}</h2>
          {extra && <div className="panel-extra">{extra}</div>}
        </header>
      )}
      <div className={`panel-body ${bodyClass}`}>{children}</div>
    </section>
  )
}

export function Segmented<T extends string | number>({ value, options, onChange, label, size }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' }) {
  return (
    <div className={`segmented ${size ?? ''}`} role="group" aria-label={label}>
      {options.map(o => (
        <button key={String(o.value)} type="button" className={o.value === value ? 'active' : ''} aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

/** 滑块 + 数字输入联动；log 为 true 时滑块按对数刻度 */
export function SliderField({ label, value, min, max, step = 1, unit, onChange, log, hint }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; log?: boolean; hint?: ReactNode
}) {
  const id = useId()
  const toSlider = (v: number) => (log ? Math.log10(v) : v)
  const fromSlider = (s: number) => (log ? +(10 ** s).toPrecision(3) : s)
  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  return (
    <div className="field">
      <div className="field-top">
        <label htmlFor={id}>{label}</label>
        <span className="field-input">
          <input type="number" value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step} onChange={e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(clamp(v)) }} aria-label={`${label}数值`} />
          {unit && <i>{unit}</i>}
        </span>
      </div>
      <input id={id} type="range" min={toSlider(min)} max={toSlider(max)} step={log ? 0.001 : step} value={toSlider(clamp(value))} onChange={e => onChange(fromSlider(parseFloat(e.target.value)))} />
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

export function NumberField({ label, value, onChange, unit, step = 'any', min }: { label: string; value: number; onChange: (v: number) => void; unit?: string; step?: number | 'any'; min?: number }) {
  const id = useId()
  return (
    <div className="field field-inline">
      <label htmlFor={id}>{label}</label>
      <span className="field-input">
        <input id={id} type="number" value={Number.isFinite(value) ? value : ''} step={step} min={min} onChange={e => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v) }} />
        {unit && <i>{unit}</i>}
      </span>
    </div>
  )
}

export function Stat({ label, value, unit, tone }: { label: string; value: ReactNode; unit?: string; tone?: 'ok' | 'warn' | 'danger' | 'copper' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <small>{label}</small>
      <strong className="mono">{value}{unit && <i>{unit}</i>}</strong>
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}
