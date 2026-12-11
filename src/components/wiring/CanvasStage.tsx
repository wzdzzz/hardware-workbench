import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minus, Plus, X } from 'lucide-react'
import type { BoardSpec } from '../../data/boards'
import { deviceAddr, deviceLabel, devicePins, deviceSpec, endpointKey, type CanvasDevice, type CanvasDoc, type Endpoint, type Wire } from '../../canvas/model'
import { buildNets, deviceReach, railOf, type NetIndex } from '../../canvas/nets'
import { canvasHints, expSlotHint, pinTip, portHints, summarizeHints, type PinHint } from '../../canvas/hints'
import { portName } from '../../canvas/checks'
import { expansionById, expansionPins, type ExpV } from '../../canvas/expansion'
import { boardHeight, boardPinPoints, BW, deviceHeight, devicePinY, DW, EXP_MARGIN, EXP_SLOT_OFFSET, expSlotPoint, HEAD, snapY, type Pt } from '../../canvas/layout'
import { orthoRoutes, roundedPath, type Channels, type RouteEnd, type XY } from '../../canvas/routing'
import { cable, moveDevice } from '../../canvas/store'
import { hex } from '../../data/peripherals'
import { createStore, useStore } from '../../utils/store'
import { toast } from '../ui'

export type Selection = { kind: 'wire'; id: string } | { kind: 'device'; uid: string } | null

type View = { x: number; y: number; w: number; h: number }

function parseKey(key: string): Endpoint {
  if (key.startsWith('b:')) return { kind: 'board', pinId: key.slice(2) }
  const rest = key.slice(2)
  if (key.startsWith('x:')) {
    const j = rest.lastIndexOf(':')
    return { kind: 'exp', pinId: rest.slice(0, j), slot: rest.slice(j + 1) as 'S' | 'V' | 'G' }
  }
  const i = rest.indexOf(':')
  return { kind: 'device', uid: rest.slice(0, i), pin: rest.slice(i + 1) }
}

/** 线的类型：3.3 V / 5 V / 地 / 总线的每根信号线 / 普通信号 */
function wireKind(doc: CanvasDoc, index: NetIndex, e: Endpoint): string {
  if (e.kind !== 'device') return ''
  const dev = doc.devices.find(d => d.uid === e.uid)
  if (!dev) return ''
  const spec = deviceSpec(dev)
  if (spec.grounds.includes(e.pin)) return 'gnd'
  const supply = spec.supply.find(s => s.pin === e.pin)
  // 电源线按实际接到的电源轨上色，没接到开发板时按模块要求
  if (supply) {
    const rails = index.netOf(e)?.rails ?? []
    return rails.includes('5V') || (!rails.includes('3V3') && supply.rail === '5V') ? 'v5' : 'v3'
  }
  const bus = spec.roles.find(r => r.id === e.pin)?.bus
  return bus ? bus.replace('.', '-') : 'sig'
}

/** 普通信号线轮换的颜色数，见 styles.css 的 .cv-wire.c-N */
const SIG_COLORS = 6

const LEGEND = [['v3', '3.3V'], ['v5', '5V'], ['gnd', 'GND'], ['i2c-sda', 'SDA'], ['i2c-scl', 'SCL'], ['spi-mosi', 'MOSI'], ['spi-miso', 'MISO'], ['spi-sck', 'SCK'], ['sig', '信号']] as const

/** 连线画法：直角折线 / 贝塞尔曲线（按浏览器记住） */
export type WireStyle = 'ortho' | 'curve'
const wireStyleStore = createStore<WireStyle>('ortho', 'hw.wireStyle')

export type MenuTarget = { kind: 'device'; uid: string } | { kind: 'canvas' }

export default function CanvasStage({ board, doc, badWires, focus, selection, onSelect, layoutNonce, onMenu, onSetV, spotlight, onSpotlight }: {
  board: BoardSpec
  /** 高亮查看的设备：它、它的连线和所接排针保持原样，其它置灰 */
  spotlight: string | null
  onSpotlight: (uid: string | null) => void
  layoutNonce: number
  onMenu: (target: MenuTarget, clientX: number, clientY: number) => void
  onSetV: (v: ExpV) => void
  doc: CanvasDoc
  badWires: Set<string>
  focus: { uid?: string; wireIds?: string[] } | null
  selection: Selection
  onSelect: (s: Selection) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  // 悬停的外设脚（显示提示卡）与拖线时经过的排针
  const [hover, setHover] = useState<{ key: string; x: number; y: number } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  // 设备被删除时节点直接消失，不会触发 pointerleave；uid 又会被复用，所以增删设备、切换板卡都要清掉悬停
  useEffect(() => { setHover(null); setOver(null) }, [board.id, doc.devices.length])
  const H = boardHeight(board)
  const top = -H / 2
  const [drag, setDrag] = useState<
    | { kind: 'pan'; cx: number; cy: number; view: View }
    | { kind: 'move'; uid: string; dx: number; dy: number; x: number; y: number; moved: boolean }
    | { kind: 'wire'; from: string; x: number; y: number }
    | null
  >(null)

  const index = useMemo(() => buildNets(board, doc), [board, doc])
  const exp = expansionById(doc.expansion?.id)

  const devPos = (dev: CanvasDevice) => (drag?.kind === 'move' && drag.uid === dev.uid ? { x: drag.x, y: drag.y } : { x: dev.x, y: dev.y })

  const boardPins = useMemo(() => boardPinPoints(board), [board])

  const pointOf = (e: Endpoint): Pt | null => {
    if (e.kind === 'board') return boardPins.get(e.pinId) ?? null
    if (e.kind === 'exp') return expSlotPoint(board, e.pinId, e.slot)
    const dev = doc.devices.find(d => d.uid === e.uid)
    if (!dev) return null
    const i = devicePins(deviceSpec(dev)).findIndex(p => p.pin === e.pin)
    if (i < 0) return null
    const { x, y } = devPos(dev)
    const right = x + DW / 2 < 0
    return { x: right ? x + DW : x, y: y + devicePinY(i), dir: right ? 1 : -1 }
  }

  const wireStyle = useStore(wireStyleStore)

  /** 贝塞尔曲线段（不含起点的 M） */
  const curve = (a: Pt, b: { x: number; y: number; dir?: 1 | -1 }) => {
    const dx = Math.max(40, Math.abs(b.x - a.x) / 2)
    const bd = b.dir ?? (b.x > a.x ? -1 : 1)
    return `C${a.x + a.dir * dx} ${a.y} ${b.x + bd * dx} ${b.y} ${b.x} ${b.y}`
  }

  // 接到三针组的线先沿行间的空隙引出到 G 外侧再拐弯，不压住同一行的其它针：S 走上方、V 走下方、G 本身在最外侧
  const LEAD = { S: -9, V: 9, G: 0 } as const
  /** 端点引出后的拐点（从端点往外） */
  const lead = (e: Endpoint, p: Pt): XY[] => {
    if (e.kind !== 'exp' || e.slot === 'G') return []
    const y = p.y + LEAD[e.slot]
    return [{ x: p.x, y }, { x: p.x + p.dir * (EXP_SLOT_OFFSET.G - EXP_SLOT_OFFSET[e.slot] + 10), y }]
  }
  /** 引出段的末端：曲线从这里开始，直角布线也从这里进通道 */
  const leadEnd = (e: Endpoint, p: Pt): RouteEnd => {
    const last = lead(e, p).at(-1) ?? p
    return { x: last.x, y: last.y, dir: p.dir, board: e.kind !== 'device' }
  }
  const line = (pts: XY[]) => pts.map(q => `L${q.x} ${q.y}`).join('')
  const curvePath = (ea: Endpoint, a: Pt, eb: Endpoint, b: Pt) => {
    const la = lead(ea, a)
    const lb = lead(eb, b).reverse()
    return `M${a.x} ${a.y}${line(la)}${curve(leadEnd(ea, a), leadEnd(eb, b))}${lb.length ? line([...lb.slice(1), b]) : ''}`
  }

  const fitView = (): View => {
    const m = 120 + (doc.expansion ? EXP_MARGIN : 0)
    let x0 = -BW / 2 - m, x1 = BW / 2 + m, y0 = top - 40, y1 = -top + 40
    for (const d of doc.devices) {
      x0 = Math.min(x0, d.x - 20); x1 = Math.max(x1, d.x + DW + 20)
      y0 = Math.min(y0, d.y - 20); y1 = Math.max(y1, d.y + deviceHeight(d) + 20)
    }
    return { x: x0 - 40, y: y0 - 40, w: x1 - x0 + 80, h: y1 - y0 + 80 }
  }
  const [view, setView] = useState<View>(fitView)
  // 切换板卡时重新适配
  useEffect(() => setView(fitView()), [board.id])
  // 设备增减或整理布局后重新适配，保证所有设备可见
  useEffect(() => setView(fitView()), [doc.devices.length, layoutNonce])

  const toWorld = (clientX: number, clientY: number) => {
    const svg = svgRef.current!
    const pt = svg.createSVGPoint()
    pt.x = clientX
    pt.y = clientY
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse())
    return { x: p.x, y: p.y }
  }

  const zoom = (factor: number, cx?: number, cy?: number) => setView(v => {
    const w = Math.min(6000, Math.max(300, v.w * factor))
    const k = w / v.w
    const px = cx ?? v.x + v.w / 2
    const py = cy ?? v.y + v.h / 2
    return { x: px - (px - v.x) * k, y: py - (py - v.y) * k, w, h: v.h * k }
  })

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = toWorld(e.clientX, e.clientY)
      zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, p.x, p.y)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  })

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    const t = e.target as Element
    const ep = t.closest('[data-ep]')
    const head = t.closest('[data-device]')
    const wire = t.closest('[data-wire]')
    svgRef.current!.setPointerCapture(e.pointerId)
    if (ep) {
      const p = toWorld(e.clientX, e.clientY)
      setDrag({ kind: 'wire', from: ep.getAttribute('data-ep')!, x: p.x, y: p.y })
    } else if (head) {
      const uid = head.getAttribute('data-device')!
      const dev = doc.devices.find(d => d.uid === uid)!
      const p = toWorld(e.clientX, e.clientY)
      setDrag({ kind: 'move', uid, dx: p.x - dev.x, dy: p.y - dev.y, x: dev.x, y: dev.y, moved: false })
      onSelect({ kind: 'device', uid })
    } else if (wire) {
      onSelect({ kind: 'wire', id: wire.getAttribute('data-wire')! })
    } else {
      setDrag({ kind: 'pan', cx: e.clientX, cy: e.clientY, view })
      onSelect(null)
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return
    if (drag.kind === 'pan') {
      const rect = svgRef.current!.getBoundingClientRect()
      const s = Math.max(drag.view.w / rect.width, drag.view.h / rect.height)
      setView({ ...drag.view, x: drag.view.x - (e.clientX - drag.cx) * s, y: drag.view.y - (e.clientY - drag.cy) * s })
    } else {
      const p = toWorld(e.clientX, e.clientY)
      // 纵向吸附到排针网格，设备脚和排针同行时连线是水平的
      if (drag.kind === 'move') setDrag({ ...drag, x: Math.round(p.x - drag.dx), y: snapY(board, p.y - drag.dy), moved: true })
      else {
        setDrag({ ...drag, x: p.x, y: p.y })
        // 指针被 SVG 捕获，排针收不到 pointerenter，这里手动判断经过了哪个排针
        const key = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-ep]')?.getAttribute('data-ep') ?? null
        setOver(key && (key.startsWith('b:') || key.startsWith('x:') || dragPorts?.has(key)) ? key : null)
        placeTip(drag.from, e.clientX, e.clientY)
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    if (drag?.kind === 'wire') {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-ep]')
      if (target) {
        const note = cable(board, parseKey(drag.from), parseKey(target.getAttribute('data-ep')!))
        if (note) toast(note)
      }
    } else if (drag?.kind === 'move' && drag.moved) {
      moveDevice(board.id, drag.uid, drag.x, drag.y)
    }
    setDrag(null)
    setOver(null)
    setHover(null)
  }

  const placeTip = (key: string, clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (rect) setHover({ key, x: clientX - rect.left, y: clientY - rect.top })
  }

  // 拖线起点是外设脚时，给排针分级着色
  const wireFrom = drag?.kind === 'wire' ? drag.from : null
  const dragHints = useMemo(() => {
    if (!wireFrom?.startsWith('d:')) return null
    const e = parseKey(wireFrom)
    return e.kind === 'device' ? canvasHints(board, doc, e.uid, e.pin) : null
  }, [wireFrom, board, doc])
  // 同时给画布上的扩展口分级
  const dragPorts = useMemo(() => {
    if (!wireFrom?.startsWith('d:')) return null
    const e = parseKey(wireFrom)
    return e.kind === 'device' ? portHints(board, doc, e.uid, e.pin) : null
  }, [wireFrom, board, doc])

  const wiredSlots = useMemo(() => new Set(doc.wires.flatMap(w => [w.a, w.b]).filter(e => e.kind === 'exp').map(endpointKey)), [doc.wires])
  const used = useMemo(() => new Set(index.nets.flatMap(n => (n.endpoints.some(x => x.kind === 'device') ? n.endpoints.filter(x => x.kind === 'board').map(endpointKey) : []))), [index])
  const focusWires = new Set(focus?.wireIds ?? [])
  const reach = useMemo(() => (spotlight ? deviceReach(board, doc, spotlight) : null), [spotlight, board, doc])
  // 线另一头的设备（如 IO 扩展芯片）也算在高亮里
  const litDevices = useMemo(() => new Set(reach ? [spotlight!, ...doc.wires.filter(w => reach.wireIds.has(w.id)).flatMap(w => [w.a, w.b]).flatMap(e => (e.kind === 'device' ? [e.uid] : []))] : []), [reach, spotlight, doc.wires])
  const lit = (on: boolean) => (reach && on ? ' lit' : '')

  // 走线通道：板子（装了扩展板时是三针组引出段之外）到该侧最近的设备之间
  const ends = doc.wires.map(w => ({ w, a: pointOf(w.a), b: pointOf(w.b) }))
  // 高亮的线最后画，压在置灰的线上面（直角布线里主干会重叠）
  const drawOrder = reach ? [...ends].sort((x, y) => Number(reach.wireIds.has(x.w.id)) - Number(reach.wireIds.has(y.w.id))) : ends
  let routes: Map<string, XY[]> | null = null
  if (wireStyle === 'ortho') {
    const inner = BW / 2 + (exp ? EXP_SLOT_OFFSET.G + 16 : 10)
    const xs = doc.devices.map(devPos)
    const leftEdge = Math.max(-Infinity, ...xs.filter(p => p.x + DW / 2 < 0).map(p => p.x + DW))
    const rightEdge = Math.min(Infinity, ...xs.filter(p => p.x + DW / 2 >= 0).map(p => p.x))
    const channels: Channels = {
      left: { inner: -inner, outer: Math.min(leftEdge + 10, -inner - 40) },
      right: { inner, outer: Math.max(rightEdge - 10, inner + 40) },
    }
    routes = orthoRoutes(ends.flatMap(({ w, a, b }) => (a && b ? [{ id: w.id, a: leadEnd(w.a, a), b: leadEnd(w.b, b), net: index.netOf(w.a)?.id }] : [])), channels, { top, bottom: top + H, half: BW / 2 })
  }
  const wirePath = (w: Wire, a: Pt, b: Pt) => {
    const route = routes?.get(w.id)
    return route ? roundedPath([a, ...lead(w.a, a), ...route, ...lead(w.b, b).reverse(), b]) : curvePath(w.a, a, w.b, b)
  }
  // 普通信号线按网络轮换颜色：同一网络同色，相邻接上的网络不同色
  const sigColor = useMemo(() => {
    const map = new Map<number, number>()
    for (const w of doc.wires) {
      if ((wireKind(doc, index, w.a) || wireKind(doc, index, w.b)) !== 'sig') continue
      const id = index.netOf(w.a)!.id
      if (!map.has(id)) map.set(id, map.size % SIG_COLORS)
    }
    return map
  }, [doc, index])
  const fromPt = drag?.kind === 'wire' ? pointOf(parseKey(drag.from)) : null

  return (
    <div className="canvas-stage" ref={stageRef}>
      <svg
        ref={svgRef}
        className={`canvas-svg ${drag?.kind === 'wire' ? 'wiring-mode' : ''} ${reach ? 'spot' : ''}`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onContextMenu={e => {
          e.preventDefault()
          setDrag(null)
          setHover(null)
          const uid = (e.target as Element).closest('[data-device]')?.getAttribute('data-device')
          if (uid) onSelect({ kind: 'device', uid })
          onMenu(uid ? { kind: 'device', uid } : { kind: 'canvas' }, e.clientX, e.clientY)
        }}
        onDoubleClick={e => { if (!(e.target as Element).closest('[data-ep],[data-dev],[data-wire]')) setView(fitView()) }}
        aria-label="接线画布"
      >
        {/* 板卡 */}
        {exp && (
          <g className="cv-exp">
            <rect x={-BW / 2 - EXP_MARGIN} y={top - 34} width={BW + EXP_MARGIN * 2} height={H + 68} rx={16} />
            <text className="cv-exp-title" x={0} y={top + H + 24} textAnchor="middle">{exp.name} · V 排 {doc.expansion!.v === '5V' ? '5V' : '3.3V'}</text>
            {(['left', 'right'] as const).map(side => {
              const dir = side === 'left' ? -1 : 1
              return (['S', 'V', 'G'] as const).map(slot => (
                <text key={`${side}-${slot}`} className="cv-exp-head" x={dir * (BW / 2 + EXP_SLOT_OFFSET[slot])} y={top - 14} textAnchor="middle">{slot}</text>
              ))
            })}
          </g>
        )}
        {/* 连线画在板卡下面：跨到另一排的线从板子底下穿过，不压住排针标签 */}
        <g className="cv-wires">
          {drawOrder.map(({ w, a, b }) => {
            if (!a || !b) return null
            const kind = wireKind(doc, index, w.a) || wireKind(doc, index, w.b)
            const color = kind === 'sig' ? ` c-${sigColor.get(index.netOf(w.a)!.id)}` : ''
            const cls = `cv-wire k-${kind}${color}${lit(!!reach?.wireIds.has(w.id))} ${badWires.has(w.id) ? 'bad' : ''} ${selection?.kind === 'wire' && selection.id === w.id ? 'selected' : ''} ${focusWires.has(w.id) ? 'focus' : ''}`
            const d = wirePath(w, a, b)
            return (
              <g key={w.id} className={cls} data-wire={w.id}>
                <path className="hit" d={d} />
                <path className="line" d={d} />
              </g>
            )
          })}
          {fromPt && drag?.kind === 'wire' && <path className="cv-wire drafting" d={`M${fromPt.x} ${fromPt.y}${curve(fromPt, { x: drag.x, y: drag.y })}`} />}
        </g>

        <g className="cv-board">
          <rect x={-BW / 2} y={top} width={BW} height={H} rx={12} />
          <text className="cv-title" x={0} y={top + 26} textAnchor="middle">{board.name}</text>
          {board.pins.map(p => {
            const pt = boardPins.get(p.id)!
            const key = endpointKey({ kind: 'board', pinId: p.id })
            return (
              <g key={p.id} className={`cv-bpin ${used.has(key) ? 'used' : ''}${lit(!!reach?.ends.has(key))}`}>
                <text x={pt.x - pt.dir * 14} y={pt.y + 4} textAnchor={pt.dir < 0 ? 'start' : 'end'}>{p.label}</text>
              </g>
            )
          })}
        </g>

        {/* 排针圆点画在连线之上，已接线的排针也能拖线 / 接线 */}
        <g className="cv-bpins">
          {board.pins.map(p => {
            const pt = boardPins.get(p.id)!
            const rail = railOf(p)
            return (
              <g key={p.id} className={`cv-bpin${lit(!!reach?.ends.has(endpointKey({ kind: 'board', pinId: p.id })))} ${rail ? `rail-${rail}` : ''} ${dragHints?.get(p.id) ? `tier-${dragHints.get(p.id)!.tier}` : ''} ${over === endpointKey({ kind: 'board', pinId: p.id }) ? 'over' : ''}`}>
                <circle data-ep={endpointKey({ kind: 'board', pinId: p.id })} cx={pt.x} cy={pt.y} r={6.5}><title>{p.gpio !== undefined ? `GPIO${p.gpio}` : p.label}</title></circle>
              </g>
            )
          })}
        </g>

        {exp && (
          <g className="cv-xpins">
            {expansionPins(board).map(p => (['S', 'V', 'G'] as const).map(slot => {
              const pt = expSlotPoint(board, p.id, slot)!
              const key = endpointKey({ kind: 'exp', pinId: p.id, slot })
              const h = dragHints && expSlotHint(board, doc, dragHints, p.id, slot)
              return (
                <g key={key} className={`cv-xpin slot-${slot}${lit(!!reach?.ends.has(key))} ${wiredSlots.has(key) ? 'used' : ''} ${h ? `tier-${h.tier}` : ''} ${over === key ? 'over' : ''}`}>
                  <circle data-ep={key} cx={pt.x} cy={pt.y} r={5.5}><title>{`GPIO${p.gpio} · ${slot === 'S' ? '信号' : slot === 'V' ? `电源 ${doc.expansion!.v}` : '地'}${wiredSlots.has(key) ? ' · 已接线' : ''}`}</title></circle>
                </g>
              )
            }))}
          </g>
        )}

        {/* 设备 */}
        {doc.devices.map(dev => {
          const spec = deviceSpec(dev)
          const pins = devicePins(spec)
          const { x, y } = devPos(dev)
          const right = x + DW / 2 < 0
          const h = deviceHeight(dev)
          const sel = selection?.kind === 'device' && selection.uid === dev.uid
          return (
            <g key={dev.uid} data-device={dev.uid} className={`cv-device${lit(litDevices.has(dev.uid))} ${sel ? 'selected' : ''} ${focus?.uid === dev.uid ? 'focus' : ''} ${dev.custom ? 'custom' : ''}`}>
              <rect x={x} y={y} width={DW} height={h} rx={9} />
              <g data-dev={dev.uid} className="cv-head">
                <rect x={x} y={y} width={DW} height={HEAD} rx={9} />
                <text x={x + 12} y={y + 20}>{deviceLabel(doc, dev)}</text>
                {deviceAddr(dev) !== undefined && <text className="cv-addr" x={x + DW - 10} y={y + 20} textAnchor="end">{hex(deviceAddr(dev)!)}</text>}
              </g>
              {pins.map((p, i) => {
                const py = y + devicePinY(i)
                const px = right ? x + DW : x
                const key = endpointKey({ kind: 'device', uid: dev.uid, pin: p.pin })
                const tier = p.kind === 'port' && dragPorts?.get(key)?.tier
                return (
                  <g
                    key={p.pin}
                    className={`cv-dpin k-${p.kind} ${tier ? `tier-${tier}` : ''} ${over === key ? 'over' : ''}`}
                    onPointerEnter={e => { if (!drag) placeTip(key, e.clientX, e.clientY) }}
                    onPointerLeave={() => { if (!drag) setHover(null) }}
                  >
                    <text x={right ? px - 12 : px + 12} y={py + 4} textAnchor={right ? 'end' : 'start'}>{p.label}</text>
                    <circle data-ep={key} cx={px} cy={py} r={6} />
                  </g>
                )
              })}
            </g>
          )
        })}
      </svg>
      <div className="board-tools" role="group" aria-label="画布缩放与连线画法">
        {(['ortho', 'curve'] as const).map(st => (
          <button key={st} className={`txt ${wireStyle === st ? 'active' : ''}`} aria-pressed={wireStyle === st} onClick={() => wireStyleStore.set(st)}>{st === 'ortho' ? '直角' : '曲线'}</button>
        ))}
        <i className="sep" aria-hidden="true" />
        <button onClick={() => zoom(1 / 1.25)} aria-label="放大"><Plus size={14} /></button>
        <button onClick={() => zoom(1.25)} aria-label="缩小"><Minus size={14} /></button>
        <button onClick={() => setView(fitView())} aria-label="适应画布" title="适应画布（双击空白处）"><Maximize2 size={13} /></button>
      </div>
      {exp && (
        <div className="exp-bar" role="group" aria-label="扩展板 V 排电压">
          <span title={[exp.regulator ?? '无稳压，电源沿用开发板', ...exp.notes, '规格为常见值，以实物为准'].join('\n')}>{exp.name}</span>
          {exp.vOptions.map(v => (
            <button key={v} className={doc.expansion!.v === v ? 'active' : ''} aria-pressed={doc.expansion!.v === v} onClick={() => onSetV(v)}>{v === '5V' ? '5V' : '3.3V'}</button>
          ))}
        </div>
      )}
      {hover && <PinTipCard board={board} doc={doc} devKey={hover.key} overKey={over} hints={dragHints} ports={dragPorts} x={hover.x} y={hover.y} stage={stageRef.current} />}
      {reach && (() => {
        const dev = doc.devices.find(d => d.uid === spotlight)
        return dev && (
          <div className={`spot-bar ${exp ? 'with-exp' : ''}`} role="status">
            高亮：<b>{deviceLabel(doc, dev)}</b><span className="muted">{reach.wireIds.size} 根线</span>
            <button className="icon-btn xs" onClick={() => onSpotlight(null)} aria-label="退出高亮" title="退出高亮（Esc）"><X size={12} /></button>
          </div>
        )
      })()}
      {doc.wires.length > 0 && (
        <ul className="wire-legend" aria-label="连线颜色">
          {LEGEND.map(([k, label]) => <li key={k} className={`k-${k}`}><i />{label}</li>)}
        </ul>
      )}
      {!doc.devices.length && <div className="canvas-empty">从左侧添加设备，然后从引脚圆点拖线到另一个引脚；或添加后点“自动连线”。</div>}
    </div>
  )
}

const TIER_TEXT = { recommended: '推荐', ok: '可用', avoid: '避免' }
const list = (gs: number[], max = 10) => (gs.length > max ? `${gs.slice(0, max).join(' ')} …` : gs.join(' ')) || '—'

/** 外设脚提示卡：说明 + 可接的口；拖线经过排针时额外显示该排针的分级原因 */
function PinTipCard({ board, doc, devKey, overKey, hints, ports, x, y, stage }: {
  board: BoardSpec; doc: CanvasDoc; devKey: string; overKey: string | null; hints: Map<string, PinHint> | null; ports: Map<string, PinHint> | null; x: number; y: number; stage: HTMLDivElement | null
}) {
  const e = parseKey(devKey)
  if (e.kind !== 'device') return null
  const dev = doc.devices.find(d => d.uid === e.uid)
  if (!dev) return null
  const spec = deviceSpec(dev)
  const pinDef = devicePins(spec).find(p => p.pin === e.pin)
  if (!pinDef) return null
  const label = pinDef.label
  const all = hints ?? canvasHints(board, doc, e.uid, e.pin)
  const tip = pinTip(spec, e.pin)
  const isSignal = spec.roles.some(r => r.id === e.pin)
  const sum = summarizeHints(board, all)
  const railTargets = board.pins.filter(p => all.get(p.id)?.tier === 'recommended').map(p => p.label).filter((v, i, a) => a.indexOf(v) === i)
  const overEnd = overKey ? parseKey(overKey) : null
  const overPin = overEnd && overEnd.kind !== 'device' ? board.pins.find(p => p.id === overEnd.pinId) : undefined
  const overPort = overEnd?.kind === 'device' && overKey ? ports?.get(overKey) : undefined
  const overHint = overPort ?? (overPin && (overEnd?.kind === 'exp' ? expSlotHint(board, doc, all, overPin.id, overEnd.slot) : all.get(overPin.id)))
  const overName = overPort && overEnd?.kind === 'device' ? portName(doc, overEnd)
    : overPin ? `${overPin.gpio !== undefined ? `GPIO${overPin.gpio}` : overPin.label}${overEnd?.kind === 'exp' ? ` · 扩展板 ${overEnd.slot}` : ''}` : ''
  const W = 300
  const maxX = (stage?.clientWidth ?? 800) - W - 8
  const left = Math.max(8, Math.min(x + 16, maxX))
  const top = Math.max(8, Math.min(y + 16, (stage?.clientHeight ?? 600) - 220))
  return (
    <div className="pin-tip-card" style={{ left, top, width: W }} role="tooltip">
      <header><b>{deviceLabel(doc, dev)}</b><span className="mono">{label}</span></header>
      {tip && <p className="tip-text">{tip}</p>}
      {(overPin || overPort) && overHint && (
        <p className={`tip-over ${overHint.tier}`}>
          <b className="mono">{overName}</b> {TIER_TEXT[overHint.tier]}：{overHint.reason}
        </p>
      )}
      {pinDef.kind === 'port' ? null : isSignal ? (
        <dl>
          <div className="recommended"><dt>推荐</dt><dd className="mono">{list(sum.recommended, 8)}</dd></div>
          <div className="ok"><dt>可用</dt><dd className="mono">{list(sum.ok)}</dd></div>
          <div className="avoid"><dt>避免</dt><dd>{sum.avoid.slice(0, 3).map(a => <span key={a.gpio}><b className="mono">GPIO{a.gpio}</b> {a.reason.split('：')[0]}</span>)}{sum.avoid.length > 3 && <span className="muted">另有 {sum.avoid.length - 3} 个</span>}</dd></div>
        </dl>
      ) : (
        <dl><div className="recommended"><dt>接到</dt><dd className="mono">{railTargets.join(' / ') || '外部电源'}</dd></div></dl>
      )}
    </div>
  )
}

