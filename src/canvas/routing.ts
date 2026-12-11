import { P } from './layout'

export type XY = { x: number; y: number }

/** 连线一端：board 表示开发板一侧（排针或三针组引出段的末端），dir 为从端点引出的方向 */
export interface RouteEnd { x: number; y: number; dir: 1 | -1; board: boolean }
/** net：所属网络，同一网络从同一个排针出发的线共用一条竖直主干 */
export interface RouteWire { id: string; a: RouteEnd; b: RouteEnd; net?: number }

/** 板卡一侧的走线通道：inner 靠板子（或扩展板外缘），outer 靠设备 */
export type Channels = Record<'left' | 'right', { inner: number; outer: number }>

/** 板卡本体：排针在 x = ±half 上，top~bottom 为板子上下边 */
export interface BoardBox { top: number; bottom: number; half: number }

const PAD = 4       // 同一走线道上两段竖线之间至少留的空隙
const MAX_STEP = 10 // 走线道间距上限
const MIN_STEP = 4  // 通道太窄时的最小间距，放不下就伸到设备那边
const BEHIND_STUB = 12 // 板子背后走线：设备脚先引出的距离
const BEHIND_STEP = 7  // 板子背后走线：同一设备的竖线间距

type Side = 'left' | 'right'
/** 一段竖线：y1 在板子那头，lo~hi 为竖线覆盖的范围（主干是几根线的并集） */
interface Leg { side: Side; y1: number; lo: number; hi: number; track: number }

const sideOf = (x: number): Side => (x < 0 ? 'left' : 'right')
const near = (a: number, b: number) => Math.abs(a - b) < 0.5

/**
 * 直角折线布线：每根线在板卡同侧的通道里占一条竖直走线道。
 * 竖段不重叠的线共用一道（区间着色）；短的靠里、长的在外，同向的一组线按排针顺序嵌套，尽量不交叉。
 * 同一网络从同一个排针出发的线（总线、电源、地）合成一条主干，再分支到各个设备。
 * 设备脚和排针同高时直接水平连；跨到另一排的线在两排排针之间从板子底下横穿，两侧各占一道。
 * 设备在板子正上方 / 正下方（box）时，接排针的线从板子背后竖直穿到排针那一行再横向接上，不绕到两侧。
 */
export function orthoRoutes(wires: RouteWire[], channels: Channels, box?: BoardBox): Map<string, XY[]> {
  // 板子背后走线，按设备分组（同一设备的脚 x、dir 相同）；路径为板子那头 → 设备那头
  const behind = new Map<string, { be: RouteEnd; de: RouteEnd; path: XY[] }[]>()
  const legs: Leg[] = []
  const trunks = new Map<string, Leg>()
  const leg = (side: Side, y1: number, y2: number, net?: number) => {
    const key = net === undefined ? '' : `${side}:${net}:${y1}`
    const t = trunks.get(key)
    if (t) { t.lo = Math.min(t.lo, y2); t.hi = Math.max(t.hi, y2); return t }
    const l = { side, y1, lo: Math.min(y1, y2), hi: Math.max(y1, y2), track: 0 }
    legs.push(l)
    if (key) trunks.set(key, l)
    return l
  }
  const plans: { id: string; build: () => XY[] }[] = []

  for (const w of wires) {
    const { a, b } = w
    if (a.board !== b.board) {
      const [be, de] = a.board ? [a, b] : [b, a]
      const flip = (pts: XY[]) => (a.board ? pts : pts.reverse())
      const stub = de.x + de.dir * BEHIND_STUB
      if (box && Math.abs(be.x) <= box.half + 0.5 && (de.y < box.top || de.y > box.bottom) && Math.abs(stub) < box.half - 6) {
        const item = { be, de, path: [] as XY[] }
        const key = `${de.x}:${de.dir}:${de.y < box.top ? 'top' : 'bottom'}`
        behind.set(key, [...(behind.get(key) ?? []), item])
        plans.push({ id: w.id, build: () => flip([...item.path]) })
        continue
      }
      const bs = sideOf(be.x)
      const ds = sideOf(de.x)
      if (bs === ds) {
        if (near(be.y, de.y)) { plans.push({ id: w.id, build: () => flip([be, de]) }); continue }
        const l = leg(bs, be.y, de.y, w.net)
        plans.push({ id: w.id, build: () => { const t = trackX(l); return flip([be, { x: t, y: be.y }, { x: t, y: de.y }, de]) } })
      } else {
        const yx = be.y + P / 2
        const lb = leg(bs, be.y, yx, w.net)
        const ld = leg(ds, yx, de.y, w.net)
        plans.push({ id: w.id, build: () => { const tb = trackX(lb); const td = trackX(ld); return flip([be, { x: tb, y: be.y }, { x: tb, y: yx }, { x: td, y: yx }, { x: td, y: de.y }, de]) } })
      }
    } else if (a.board) {
      // 排针接排针：同侧走通道，异侧直连
      if (sideOf(a.x) !== sideOf(b.x) || near(a.y, b.y)) { plans.push({ id: w.id, build: () => [a, b] }); continue }
      const l = leg(sideOf(a.x), a.y, b.y, w.net)
      plans.push({ id: w.id, build: () => { const t = trackX(l); return [a, { x: t, y: a.y }, { x: t, y: b.y }, b] } })
    } else {
      // 设备接设备：从朝外的一侧绕出来
      const x = a.dir === b.dir ? (a.dir > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x)) + a.dir * 12 : (a.x + b.x) / 2
      plans.push({ id: w.id, build: () => (near(a.y, b.y) ? [a, b] : [a, { x, y: a.y }, { x, y: b.y }, b]) })
    }
  }

  const steps = {} as Record<Side, number>
  for (const side of ['left', 'right'] as const) {
    const down = (l: Leg) => l.hi - l.y1 > l.y1 - l.lo
    const mine = legs.filter(l => l.side === side).sort((p, q) => {
      const d = (p.hi - p.lo) - (q.hi - q.lo)
      if (Math.abs(d) > 0.5) return d
      // 等长的同向线：往下走的，板子那头越低越靠里；往上走的反过来
      return down(p) ? q.y1 - p.y1 : p.y1 - q.y1
    })
    const tracks: [number, number][][] = []
    for (const l of mine) {
      const lo = l.lo - PAD
      const hi = l.hi + PAD
      let k = tracks.findIndex(t => t.every(([s, e]) => hi <= s || lo >= e))
      if (k < 0) { k = tracks.length; tracks.push([]) }
      tracks[k].push([lo, hi])
      l.track = k
    }
    const { inner, outer } = channels[side]
    steps[side] = Math.min(MAX_STEP, Math.max(MIN_STEP, Math.abs(outer - inner) / (tracks.length + 1)))
  }
  const trackX = (l: Leg) => {
    const { inner, outer } = channels[l.side]
    return inner + Math.sign(outer - inner) * steps[l.side] * (l.track + 1)
  }

  for (const group of behind.values()) orderBehind(group, box!)

  return new Map(plans.map(p => [p.id, p.build()]))
}

/**
 * 给板子背后走线的一组线排竖线顺序（从设备脚往外第 k 道）：先按设备那头排（离板子近的脚用最近的一道，
 * 设备脚引出的横线就不会穿过别的竖线），再用相邻交换减少排针那头的交叉。
 */
function orderBehind(group: { be: RouteEnd; de: RouteEnd; path: XY[] }[], box: BoardBox) {
  const above = group[0].de.y < box.top
  const order = [...group].sort((p, q) => (above ? q.de.y - p.de.y : p.de.y - q.de.y))
  const lay = () => order.forEach((g, k) => {
    const x = Math.max(-box.half + 6, Math.min(box.half - 6, g.de.x + g.de.dir * (BEHIND_STUB + k * BEHIND_STEP)))
    g.path = [g.be, { x, y: g.be.y }, { x, y: g.de.y }, g.de]
  })
  const total = () => order.reduce((n, p, i) => n + order.slice(i + 1).reduce((m, q) => m + crossings(p.path, q.path) + crossings(q.path, p.path), 0), 0)
  lay()
  let best = total()
  for (let improved = true, rounds = 0; improved && rounds < order.length * order.length; rounds++) {
    improved = false
    for (let i = 0; i + 1 < order.length; i++) {
      ;[order[i], order[i + 1]] = [order[i + 1], order[i]]
      lay()
      const n = total()
      if (n < best) { best = n; improved = true } else { [order[i], order[i + 1]] = [order[i + 1], order[i]]; lay() }
    }
  }
}

/** a 的横段与 b 的竖段的交叉数（不含端点相接） */
function crossings(a: XY[], b: XY[]): number {
  let n = 0
  for (let i = 1; i < a.length; i++) {
    const [h1, h2] = [a[i - 1], a[i]]
    if (!near(h1.y, h2.y)) continue
    for (let j = 1; j < b.length; j++) {
      const [v1, v2] = [b[j - 1], b[j]]
      if (!near(v1.x, v2.x)) continue
      if (v1.x > Math.min(h1.x, h2.x) && v1.x < Math.max(h1.x, h2.x) && h1.y > Math.min(v1.y, v2.y) && h1.y < Math.max(v1.y, v2.y)) n++
    }
  }
  return n
}

/** 折线转成 SVG 路径，拐角做小圆角 */
export function roundedPath(points: XY[], r = 5): string {
  const pts = points.filter((p, i) => i === 0 || !near(p.x, points[i - 1].x) || !near(p.y, points[i - 1].y))
  let d = `M${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]]
    const l1 = Math.hypot(c.x - p.x, c.y - p.y)
    const l2 = Math.hypot(n.x - c.x, n.y - c.y)
    const k = Math.min(r, l1 / 2, l2 / 2)
    d += `L${c.x + ((p.x - c.x) * k) / l1} ${c.y + ((p.y - c.y) * k) / l1}Q${c.x} ${c.y} ${c.x + ((n.x - c.x) * k) / l2} ${c.y + ((n.y - c.y) * k) / l2}`
  }
  const last = pts[pts.length - 1]
  return pts.length > 1 ? `${d}L${last.x} ${last.y}` : d
}
