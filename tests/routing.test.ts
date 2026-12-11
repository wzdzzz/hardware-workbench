import assert from 'node:assert/strict'
import test from 'node:test'
import { orthoRoutes, roundedPath, type RouteEnd, type RouteWire, type XY } from '../src/canvas/routing'

// 板子两侧排针在 x = ±115，左侧设备的脚在 x = -235，右侧在 x = 235
const CH = { left: { inner: -125, outer: -225 }, right: { inner: 125, outer: 225 } }
const pin = (side: 'left' | 'right', y: number): RouteEnd => ({ x: side === 'left' ? -115 : 115, y, dir: side === 'left' ? -1 : 1, board: true })
const dev = (side: 'left' | 'right', y: number): RouteEnd => ({ x: side === 'left' ? -235 : 235, y, dir: side === 'left' ? 1 : -1, board: false })
const wire = (id: string, a: RouteEnd, b: RouteEnd): RouteWire => ({ id, a, b })

const segments = (pts: XY[]) => pts.slice(1).map((p, i) => [pts[i], p] as const)
const vertical = (pts: XY[]) => segments(pts).filter(([p, q]) => p.x === q.x && p.y !== q.y)

/** 一根线的横段与另一根线的竖段相交（不含端点相接） */
function crosses(a: XY[], b: XY[]) {
  let n = 0
  for (const [h1, h2] of segments(a).filter(([p, q]) => p.y === q.y)) {
    for (const [v1, v2] of vertical(b)) {
      const [x0, x1] = [Math.min(h1.x, h2.x), Math.max(h1.x, h2.x)]
      const [y0, y1] = [Math.min(v1.y, v2.y), Math.max(v1.y, v2.y)]
      if (v1.x > x0 && v1.x < x1 && h1.y > y0 && h1.y < y1) n++
    }
  }
  return n
}

test('直角布线：每段都是水平或竖直的，两端落在端点上', () => {
  const ws = [wire('a', dev('right', 300), pin('right', 100)), wire('b', pin('left', 40), dev('left', 400)), wire('c', dev('left', 10), pin('right', 200))]
  const routes = orthoRoutes(ws, CH)
  for (const w of ws) {
    const pts = routes.get(w.id)!
    assert.deepEqual([pts[0].x, pts[0].y], [w.a.x, w.a.y])
    assert.deepEqual([pts.at(-1)!.x, pts.at(-1)!.y], [w.b.x, w.b.y])
    for (const [p, q] of segments(pts)) assert.ok(p.x === q.x || p.y === q.y, `${w.id} 有斜线`)
  }
})

test('直角布线：脚与排针同高时直接水平连', () => {
  assert.equal(orthoRoutes([wire('a', pin('right', 100), dev('right', 100))], CH).get('a')!.length, 2)
})

test('直角布线：竖段重叠的线不共用走线道，竖段都在通道里', () => {
  const ws = [wire('a', pin('right', 100), dev('right', 300)), wire('b', pin('right', 124), dev('right', 324)), wire('c', pin('right', 400), dev('right', 500))]
  const routes = orthoRoutes(ws, CH)
  const xs = ws.map(w => vertical(routes.get(w.id)!)[0][0].x)
  assert.notEqual(xs[0], xs[1])
  for (const x of xs) assert.ok(x > 125 && x < 225, `走线道 ${x} 不在通道里`)
  // c 的竖段与 a、b 不重叠，可以共用最里面那道
  assert.equal(xs[2], Math.min(...xs))
})

test('直角布线：同向的一组平行线互不交叉', () => {
  const ws = [0, 1, 2, 3].map(i => wire(`w${i}`, pin('left', 100 + i * 24), dev('left', 300 + i * 24)))
  const routes = orthoRoutes(ws, CH)
  for (const a of ws) for (const b of ws) if (a !== b) assert.equal(crosses(routes.get(a.id)!, routes.get(b.id)!), 0, `${a.id} 与 ${b.id} 交叉`)
  const up = [0, 1, 2].map(i => wire(`u${i}`, pin('right', 400 + i * 24), dev('right', 100 + i * 24)))
  const r2 = orthoRoutes(up, CH)
  for (const a of up) for (const b of up) if (a !== b) assert.equal(crosses(r2.get(a.id)!, r2.get(b.id)!), 0, `${a.id} 与 ${b.id} 交叉`)
})

test('直角布线：跨到另一排的线在两排排针之间横穿，两侧通道各有一段竖线', () => {
  const pts = orthoRoutes([wire('x', dev('left', 300), pin('right', 100))], CH).get('x')!
  const vs = vertical(pts)
  assert.equal(vs.length, 2)
  assert.ok(vs.some(([p]) => p.x < -125) && vs.some(([p]) => p.x > 125))
  assert.ok(pts.some(p => p.y === 112), '应在 100 与 124 两排之间横穿')
})

test('直角布线：同一网络从同一排针出发的线共用一条主干', () => {
  const sda = (id: string, y: number, net?: number): RouteWire => ({ ...wire(id, pin('right', 100), dev('right', y)), net })
  const shared = orthoRoutes([sda('a', 200, 1), sda('b', 300, 1), sda('c', 400, 1)], CH)
  const xs = ['a', 'b', 'c'].map(id => vertical(shared.get(id)!)[0][0].x)
  assert.equal(new Set(xs).size, 1)
  // 不同网络仍然各走各的
  const apart = orthoRoutes([sda('a', 200, 1), sda('b', 300, 2)], CH)
  assert.notEqual(vertical(apart.get('a')!)[0][0].x, vertical(apart.get('b')!)[0][0].x)
})

// 板子本体：x 在 ±115 之间，排针从 y = 0 到 360
const BOX = { top: -30, bottom: 390, half: 115 }

test('直角布线：设备在板子正上方时，线从板子背后竖直穿到排针那一行', () => {
  // 设备在板子上方，脚朝右、x = -40；分别接左排 VIN（y=360）和右排 GPIO22（y=48）
  const top = (y: number): RouteEnd => ({ x: -40, y, dir: 1, board: false })
  const ws = [wire('vcc', top(-200), pin('left', 360)), wire('sda', top(-176), pin('right', 48)), wire('scl', top(-152), pin('right', 72))]
  const routes = orthoRoutes(ws, CH, BOX)
  for (const w of ws) {
    const pts = routes.get(w.id)!
    assert.ok(pts.every(p => Math.abs(p.x) <= 115), `${w.id} 绕到了板子外侧`)
    assert.equal(vertical(pts).length, 1, `${w.id} 应只有一段竖线`)
    for (const [p, q] of segments(pts)) assert.ok(p.x === q.x || p.y === q.y)
  }
  // 同向的 SDA/SCL 互不交叉（VCC 要折回左排，和它们交叉一次是免不了的）
  assert.equal(crosses(routes.get('sda')!, routes.get('scl')!) + crosses(routes.get('scl')!, routes.get('sda')!), 0)
  // 设备在下方同理
  const below = orthoRoutes([wire('x', { x: 60, y: 600, dir: -1, board: false }, pin('right', 100))], CH, BOX).get('x')!
  assert.ok(below.every(p => Math.abs(p.x) <= 115))
})

test('直角布线：设备在板子旁边时仍走侧边通道', () => {
  const pts = orthoRoutes([wire('a', dev('right', 300), pin('right', 100))], CH, BOX).get('a')!
  assert.ok(vertical(pts)[0][0].x > 125)
})

test('roundedPath：重复点不产生 NaN', () => {
  const d = roundedPath([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 20 }])
  assert.ok(!d.includes('NaN'))
  assert.match(d, /^M0 0/)
  assert.match(d, /L30 20$/)
})
