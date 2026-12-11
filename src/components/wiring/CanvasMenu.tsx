import { useEffect, useRef, type ReactNode } from 'react'

export interface MenuItem { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; divider?: boolean }

/** 右键菜单：fixed 定位在鼠标处并限制在视口内；点外面、Esc、滚轮都会关闭；上下方向键切换，关闭后焦点回到原处 */
export default function CanvasMenu({ x, y, title, items, onClose }: { x: number; y: number; title?: string; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  // 只在打开时注册一次，并把焦点放到第一项
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const buttons = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
      e.preventDefault()
      const list = buttons()
      const i = list.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length
      list[next]?.focus()
    }
    const onWheel = () => close.current()
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onWheel, { passive: true })
    buttons()[0]?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onWheel)
      if (back?.isConnected) back.focus({ preventScroll: true })
    }
  }, [])

  const left = Math.max(8, Math.min(x, window.innerWidth - 230))
  const top = Math.max(8, Math.min(y, window.innerHeight - (items.length * 34 + 50)))

  return (
    <div className="menu-backdrop" onMouseDown={onClose} onContextMenu={e => { e.preventDefault(); onClose() }}>
      <div ref={ref} className="canvas-menu" role="menu" aria-label={title ?? '画布菜单'} style={{ left, top, maxHeight: window.innerHeight - 16, overflowY: 'auto' }} onMouseDown={e => e.stopPropagation()}>
        {title && <div className="menu-title">{title}</div>}
        {items.map(item => (
          <div key={item.label}>
            {item.divider && <hr />}
            <button role="menuitem" className={item.danger ? 'danger' : ''} disabled={item.disabled} onClick={() => { onClose(); item.onClick() }}>
              {item.icon}{item.label}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
