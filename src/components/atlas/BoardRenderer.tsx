import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minus, Plus } from 'lucide-react'
import { primaryKind, WARNING_META, worstLevel, type BoardSpec, type PinDefinition, type PinFilter } from '../../data/boards'
import { AntennaKeepout, Buttons, ModuleShape, PcbOutline, UsbPorts } from './BoardSvgShapes'

const P = 26          // 2.54 mm 排针间距对应的 SVG 单位
const LABEL_W = 160   // 两侧标注区宽度
const PAD_X = 22

export interface BoardGeometry {
  width: number
  height: number
  boardX: number
  boardW: number
  boardH: number
  leftX: number
  rightX: number
  top: number
  pinY: (i: number) => number
}

export function geometry(board: BoardSpec): BoardGeometry {
  const n = board.layout.rows
  const span = n <= 8 ? 6 : 10
  const antennaTop = board.layout.antenna === 'top'
  const top = antennaTop ? 2.6 * P : 1.6 * P
  const bottom = antennaTop ? 1.6 * P : 2.6 * P
  const boardW = span * P + 2 * PAD_X
  const boardH = top + n * P + bottom
  return {
    width: LABEL_W * 2 + boardW,
    height: boardH + 40,
    boardX: LABEL_W,
    boardW,
    boardH,
    leftX: LABEL_W + PAD_X,
    rightX: LABEL_W + PAD_X + span * P,
    top,
    pinY: i => 20 + top + i * P + P / 2,
  }
}

/** 筛选时在引脚外侧显示的功能标签 */
function filterTag(pin: PinDefinition, filter: PinFilter): string | null {
  const f = pin.functions
  if (filter === 'analog') return f.dac ?? f.adc ?? null
  if (filter === 'comm') return f.i2c ?? f.spi ?? f.uart ?? f.usb ?? null
  if (filter === 'pwm') return f.pwm ? 'PWM' : null
  if (filter === 'hazard') {
    const w = pin.warnings.find(x => WARNING_META[x.type].level !== 'info')
    return w ? WARNING_META[w.type].name : null
  }
  return null
}

type View = { x: number; y: number; w: number; h: number }

interface Props {
  board: BoardSpec
  selectedId: string | null
  pinnedIds: Set<string>
  isActive: (pin: PinDefinition) => boolean
  filter: PinFilter
  onSelect: (pin: PinDefinition) => void
}

export default function BoardRenderer({ board, selectedId, pinnedIds, isActive, filter, onSelect }: Props) {
  const g = useMemo(() => geometry(board), [board])
  const full: View = useMemo(() => ({ x: 0, y: 0, w: g.width, h: g.height }), [g])
  const [view, setView] = useState<View>(full)
  const [hover, setHover] = useState<PinDefinition | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null)

  useEffect(() => { setView(full); setHover(null) }, [full])

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setView(v => {
      const w = Math.min(full.w * 1.6, Math.max(full.w / 5, v.w * factor))
      const k = w / v.w
      const px = cx ?? v.x + v.w / 2
      const py = cy ?? v.y + v.h / 2
      return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w, h: v.h * k }
    })
  }

  // React 的 onWheel 是被动监听，无法阻止页面滚动，这里手动注册
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const pt = svg.createSVGPoint()
      pt.x = e.clientX
      pt.y = e.clientY
      const p = pt.matrixTransform(svg.getScreenCTM()!.inverse())
      zoomAt(e.deltaY > 0 ? 1.12 : 1 / 1.12, p.x, p.y)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  })

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || !svgRef.current) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    if (!d.moved) { d.moved = true; svgRef.current.setPointerCapture(e.pointerId) }
    const rect = svgRef.current.getBoundingClientRect()
    const scale = Math.max(d.view.w / rect.width, d.view.h / rect.height)
    setView({ ...d.view, x: d.view.x - dx * scale, y: d.view.y - dy * scale })
  }
  const endDrag = () => { drag.current = null }

  const left = board.pins.filter(p => p.side === 'left')
  const right = board.pins.filter(p => p.side === 'right')
  const zoomPct = Math.round((full.w / view.w) * 100)

  const renderPin = (pin: PinDefinition, i: number) => {
    const isLeft = pin.side === 'left'
    const x = isLeft ? g.leftX : g.rightX
    const y = g.pinY(i)
    const kind = primaryKind(pin)
    const selected = pin.id === selectedId
    const active = isActive(pin)
    const level = worstLevel(pin)
    const tag = active ? filterTag(pin, filter) : null
    const dir = isLeft ? -1 : 1
    const labelX = isLeft ? g.boardX - 12 : g.boardX + g.boardW + 12
    const tagX = isLeft ? g.boardX - 84 : g.boardX + g.boardW + 84
    return (
      <g
        key={pin.id}
        className={`bpin k-${kind} ${selected ? 'selected' : ''} ${active ? '' : 'dim'}`}
        tabIndex={0}
        role="button"
        aria-pressed={selected}
        aria-label={`${pin.label}${pin.gpio !== undefined ? `，GPIO${pin.gpio}` : ''}`}
        onClick={() => { if (!drag.current?.moved) onSelect(pin) }}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(pin) } }}
        onPointerEnter={() => setHover(pin)}
        onPointerLeave={() => setHover(h => (h === pin ? null : h))}
        onFocus={() => setHover(pin)}
      >
        <rect className="bpin-hit" x={Math.min(x, labelX) - (isLeft ? 70 : 0)} y={y - P / 2} width={Math.abs(labelX - x) + 80} height={P} />
        <line className="bpin-lead" x1={x + dir * 9} y1={y} x2={labelX - dir * 4} y2={y} />
        {pin.physicalPin === 1
          ? <rect className="bpin-pad" x={x - 8} y={y - 8} width={16} height={16} rx={2} />
          : <circle className="bpin-pad" cx={x} cy={y} r={8.5} />}
        <circle className="bpin-hole" cx={x} cy={y} r={3.6} />
        <circle className="bpin-ring" cx={x} cy={y} r={12} />
        <text className="bpin-label" x={labelX} y={y + 4} textAnchor={isLeft ? 'end' : 'start'}>{pin.label}</text>
        {tag && (
          <g className="bpin-tag">
            <text x={tagX} y={y + 3.5} textAnchor={isLeft ? 'end' : 'start'}>{tag}</text>
          </g>
        )}
        {level && level !== 'info' && <circle className={`bpin-warn ${level}`} cx={x - dir * 15} cy={y - 8} r={3.2} />}
        {pinnedIds.has(pin.id) && <path className="bpin-pinned" d={`M${x - dir * 15 - 3} ${y + 5}h6l-3 6z`} />}
      </g>
    )
  }

  return (
    <div className="board-stage">
      <svg
        ref={svgRef}
        className="board-svg"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        aria-label={`${board.name} 引脚图`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setView(full)}
      >
        <defs>
          <linearGradient id="pcb-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#123026" />
            <stop offset=".6" stopColor="#0d241d" />
            <stop offset="1" stopColor="#0a1c17" />
          </linearGradient>
          <linearGradient id="shield-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6c7a76" />
            <stop offset=".5" stopColor="#4a5856" />
            <stop offset="1" stopColor="#34413f" />
          </linearGradient>
          <pattern id="keepout" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(212,163,115,.28)" strokeWidth="2" />
          </pattern>
        </defs>
        <PcbOutline g={g} />
        <ModuleShape board={board} g={g} />
        <AntennaKeepout board={board} g={g} />
        <UsbPorts board={board} g={g} />
        <Buttons board={board} g={g} />
        <text className="silk" x={g.leftX} y={g.pinY(-1) + 6} textAnchor="middle">{left[0]?.header}</text>
        <text className="silk" x={g.rightX} y={g.pinY(-1) + 6} textAnchor="middle">{right[0]?.header}</text>
        {left.map(renderPin)}
        {right.map(renderPin)}
      </svg>

      <div className="board-tools" role="group" aria-label="缩放">
        <button onClick={() => zoomAt(1 / 1.25)} aria-label="放大"><Plus size={14} /></button>
        <span className="mono">{zoomPct}%</span>
        <button onClick={() => zoomAt(1.25)} aria-label="缩小"><Minus size={14} /></button>
        <button onClick={() => setView(full)} aria-label="适应窗口" title="适应窗口（双击空白处）"><Maximize2 size={13} /></button>
      </div>

      <div className="board-readout mono" aria-live="polite">
        {hover
          ? <><b>{hover.gpio !== undefined ? `GPIO${hover.gpio}` : hover.label}</b><span>{hover.header}-{hover.physicalPin}</span><span>{[hover.functions.adc, hover.functions.dac, hover.functions.touch, hover.functions.i2c, hover.functions.spi, hover.functions.uart, hover.functions.usb].filter(Boolean).join(' · ') || hover.note}</span></>
          : <span>滚轮缩放 · 拖动平移 · 双击复位 · ↑↓ 切换引脚 · F 固定</span>}
      </div>
    </div>
  )
}
