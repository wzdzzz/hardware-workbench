import { Trash2, X } from 'lucide-react'
import { boardById, primaryKind, worstLevel } from '../../data/boards'
import { clearPinned, unpin, usePinnedPins } from '../../hooks/usePinnedPins'
import { revealPin, useBoardId } from '../../hooks/useWorkbench'
import { copyText } from '../ui'

/** 右侧引脚暂存栏：跨模块常驻，对照接线、写代码时随时看 */
export default function PinClip({ onClose }: { onClose: () => void }) {
  const pinned = usePinnedPins()
  const current = useBoardId()
  const groups = [...new Set(pinned.map(p => p.boardId))].sort((a, b) => (a === current ? -1 : b === current ? 1 : 0))

  const copyDefines = (boardId: string) => {
    const board = boardById(boardId)
    const lines = pinned.filter(p => p.boardId === boardId).flatMap(p => {
      const pin = board.pins.find(x => x.id === p.pinId)
      if (pin?.gpio === undefined) return []
      const fn = pin.functions.i2c ?? pin.functions.spi ?? pin.functions.uart ?? pin.functions.adc ?? ''
      return [`#define PIN_${pin.gpio} ${pin.gpio}${fn ? `   // ${fn.replace(/（.*?）/, '')}` : ''}`]
    })
    void copyText(lines.join('\n'), `已复制 ${lines.length} 条 #define`)
  }

  return (
    <aside className="clip" aria-label="引脚暂存栏">
      <header className="clip-head">
        <h2>引脚暂存</h2>
        <button className="icon-btn sm" onClick={() => clearPinned()} title="清空全部" aria-label="清空全部"><Trash2 size={14} /></button>
        <button className="icon-btn sm" onClick={onClose} title="收起" aria-label="收起暂存栏"><X size={14} /></button>
      </header>
      <div className="clip-body">
        {groups.map(boardId => {
          const board = boardById(boardId)
          return (
            <section key={boardId} className={`clip-group ${boardId === current ? 'current' : ''}`}>
              <h3>
                <span>{board.name}</span>
                <button className="text-btn" onClick={() => copyDefines(boardId)}>复制 #define</button>
              </h3>
              <ul>
                {pinned.filter(p => p.boardId === boardId).map(p => {
                  const pin = board.pins.find(x => x.id === p.pinId)
                  if (!pin) return null
                  const lvl = worstLevel(pin)
                  const fns = [pin.functions.i2c, pin.functions.spi, pin.functions.uart, pin.functions.adc].filter(Boolean)
                  return (
                    <li key={p.pinId}>
                      <button className="clip-pin" onClick={() => revealPin(boardId, p.pinId)}>
                        <i className={`kind-dot ${primaryKind(pin)}`} />
                        <b className="mono">{pin.gpio !== undefined ? `GPIO${pin.gpio}` : pin.label}</b>
                        <span>{fns.length ? fns.join(' · ') : pin.label}</span>
                        {lvl && lvl !== 'info' && <em className={`lvl ${lvl}`} title={pin.warnings.map(w => w.message).join('\n')}>!</em>}
                      </button>
                      <button className="icon-btn xs" onClick={() => unpin(boardId, p.pinId)} aria-label={`移除 ${pin.label}`}><X size={12} /></button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
        <p className="clip-tip">外设接线模块会优先使用当前板卡的暂存引脚生成代码。</p>
      </div>
    </aside>
  )
}
