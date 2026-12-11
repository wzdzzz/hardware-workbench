import type { BoardSpec } from '../data/boards'
import { devicePins, deviceSpec, type CanvasDevice, type CanvasDoc } from './model'
import { buildNets } from './nets'

export const P = 24          // 板卡排针间距
export const BW = 230        // 板卡宽度
export const DW = 168        // 设备块宽度
export const HEAD = 30       // 设备块标题高度
export const DP = P          // 设备脚间距与排针一致：脚对齐时连线是水平直线
export const SIDE_GAP = 120  // 设备与板卡的水平距离，中间是直角连线的走线通道
export const GAP = 24        // 同侧设备之间的垂直间距

export type Pt = { x: number; y: number; dir: 1 | -1 }

export const boardHeight = (board: BoardSpec) => board.layout.rows * P + 64
export const deviceHeight = (dev: CanvasDevice) => HEAD + devicePins(deviceSpec(dev)).length * DP + 10
/** 设备第 i 个脚相对设备顶边的高度 */
export const devicePinY = (i: number) => HEAD + i * DP + DP / 2
/** 第一排排针的高度 */
const pinRow0 = (board: BoardSpec) => -boardHeight(board) / 2 + 48 + P / 2
/** 设备顶边的网格：落在网格上时设备脚与排针同行；up 为向下取到下一格 */
export function snapY(board: BoardSpec, y: number, up = false): number {
  const base = pinRow0(board) - devicePinY(0)
  return base + (up ? Math.ceil((y - base) / P) : Math.round((y - base) / P)) * P
}
/** expanded：装了扩展板时，给三针组留出位置 */
export const sideX = (side: 'left' | 'right', expanded = false) => {
  const gap = SIDE_GAP + (expanded ? EXP_MARGIN : 0)
  return side === 'left' ? -BW / 2 - gap - DW : BW / 2 + gap
}
export const isLeft = (dev: Pick<CanvasDevice, 'x'>) => dev.x + DW / 2 < 0

/** 板卡排针在画布上的坐标（板卡中心在原点） */
export function boardPinPoints(board: BoardSpec): Map<string, Pt> {
  const map = new Map<string, Pt>()
  for (const side of ['left', 'right'] as const) {
    board.pins.filter(p => p.side === side).forEach((p, i) => {
      map.set(p.id, { x: side === 'left' ? -BW / 2 : BW / 2, y: pinRow0(board) + i * P, dir: side === 'left' ? -1 : 1 })
    })
  }
  return map
}

/** 扩展板三针组到板卡排针的水平距离：S 最靠近板子，然后是 V、G */
export const EXP_SLOT_OFFSET = { S: 30, V: 52, G: 74 } as const
export const EXP_MARGIN = 96

/** 扩展板某个 GPIO 的三针组坐标，方向与排针一致（左排向左、右排向右） */
export function expSlotPoint(board: BoardSpec, pinId: string, slot: 'S' | 'V' | 'G'): Pt | null {
  const p = boardPinPoints(board).get(pinId)
  return p ? { x: p.x + p.dir * EXP_SLOT_OFFSET[slot], y: p.y, dir: p.dir } : null
}

/** 新设备放在设备较少的一侧，接在该侧最下面 */
export function placeNew(board: BoardSpec, devices: CanvasDevice[], expanded = false): { x: number; y: number } {
  const left = devices.filter(isLeft)
  const right = devices.filter(d => !isLeft(d))
  const side = left.length <= right.length ? 'left' : 'right'
  const list = side === 'left' ? left : right
  const y = list.length ? snapY(board, Math.max(...list.map(d => d.y + deviceHeight(d))) + GAP, true) : snapY(board, -boardHeight(board) / 2)
  return { x: sideX(side, expanded), y }
}

/** 设备应在的一侧与目标位置：侧边按所接 GPIO 排针的多少；高度取能让最多同侧连线拉成水平线的网格位置 */
function targetOf(board: BoardSpec, doc: CanvasDoc) {
  const index = buildNets(board, doc)
  const points = boardPinPoints(board)
  return (dev: CanvasDevice) => {
    const ys: number[] = []
    let left = 0
    let right = 0
    const pins = devicePins(deviceSpec(dev))
    for (const p of pins) {
      for (const e of index.netOf({ kind: 'device', uid: dev.uid, pin: p.pin })?.endpoints ?? []) {
        if (e.kind !== 'board') continue
        const pin = board.pins.find(x => x.id === e.pinId)
        if (pin?.gpio === undefined) continue
        if (pin.side === 'left') left++
        else right++
        ys.push(points.get(pin.id)!.y)
      }
    }
    const h = deviceHeight(dev)
    const side: 'left' | 'right' = right > left ? 'right' : left > right ? 'left' : isLeft(dev) ? 'left' : 'right'
    const center = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : dev.y + h / 2
    // 直接连到同侧排针 / 三针组的线：设备放在 cand 时这根线是水平的
    const votes = new Map<number, number>()
    pins.forEach((p, i) => {
      for (const w of doc.wires) {
        const other = w.a.kind === 'device' && w.a.uid === dev.uid && w.a.pin === p.pin ? w.b : w.b.kind === 'device' && w.b.uid === dev.uid && w.b.pin === p.pin ? w.a : null
        if (!other || other.kind === 'device') continue
        const pin = board.pins.find(x => x.id === other.pinId)
        if (pin?.side !== side) continue
        const cand = points.get(pin.id)!.y - devicePinY(i)
        votes.set(cand, (votes.get(cand) ?? 0) + 1)
      }
    })
    const ideal = center - h / 2
    return { dev, h, side, y: pickY(snapY(board, ideal), ideal, votes, -Infinity), ideal, votes }
  }
}

/** 不在 floor 之上的候选里水平线最多的（相同时离 ideal 近的）；没有候选时用 fallback，且不高于 floor */
function pickY(fallback: number, ideal: number, votes: Map<number, number>, floor: number): number {
  let y = Math.max(fallback, floor)
  let best = 0
  for (const [cand, n] of votes) {
    if (cand < floor) continue
    if (n > best || (n === best && Math.abs(cand - ideal) < Math.abs(y - ideal))) { y = cand; best = n }
  }
  return y
}

/** 整理布局：设备移到所接 GPIO 较多的一侧，尽量让连线水平，按网格排列且互不重叠；连线不变 */
export function arrange(board: BoardSpec, doc: CanvasDoc): CanvasDoc {
  const plan = doc.devices.map(targetOf(board, doc))
  const placed = new Map<string, { x: number; y: number }>()
  for (const side of ['left', 'right'] as const) {
    let bottom = -Infinity
    for (const item of plan.filter(p => p.side === side).sort((a, b) => a.y - b.y)) {
      // 被上面的设备挤下去时，在剩下的位置里重新找水平线最多的
      const floor = snapY(board, bottom + GAP, true)
      const y = item.y >= floor ? item.y : pickY(floor, item.ideal, item.votes, floor)
      placed.set(item.dev.uid, { x: sideX(side, !!doc.expansion), y })
      bottom = y + item.h
    }
  }
  return { ...doc, devices: doc.devices.map(d => ({ ...d, ...placed.get(d.uid)! })) }
}

/** 只移动一个设备：放到所接 GPIO 较多的一侧、目标高度（网格上），避开同侧已有设备；其它设备不动 */
export function placeDevice(board: BoardSpec, doc: CanvasDoc, uid: string): CanvasDoc {
  const dev = doc.devices.find(d => d.uid === uid)
  if (!dev) return doc
  const target = targetOf(board, doc)(dev)
  const { h, side } = target
  const others = doc.devices.filter(d => d.uid !== uid && (isLeft(d) ? 'left' : 'right') === side).sort((a, b) => a.y - b.y)
  let y = target.y
  for (let moved = true; moved;) {
    moved = false
    for (const o of others) {
      if (y < o.y + deviceHeight(o) + GAP && o.y < y + h + GAP) { y = snapY(board, o.y + deviceHeight(o) + GAP, true); moved = true }
    }
  }
  return { ...doc, devices: doc.devices.map(d => (d.uid === uid ? { ...d, x: sideX(side, !!doc.expansion), y } : d)) }
}

/** 装上 / 移除扩展板时把设备整体向外 / 向内平移，避免压在三针组上（替换型号时不调用）；向内移不越过该侧的默认位置，不会换边 */
export function shiftForExpansion(doc: CanvasDoc, delta: number): CanvasDoc {
  return {
    ...doc,
    devices: doc.devices.map(d => {
      if (isLeft(d)) { const x = d.x - delta; return { ...d, x: delta < 0 ? Math.min(x, Math.max(d.x, sideX('left'))) : x } }
      const x = d.x + delta
      return { ...d, x: delta < 0 ? Math.max(x, Math.min(d.x, sideX('right'))) : x }
    }),
  }
}
