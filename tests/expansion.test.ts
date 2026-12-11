import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS, boardById } from '../src/data/boards'
import { expansionsFor, withExpansion, setExpansionV } from '../src/canvas/expansion'
import type { CanvasDoc, Endpoint } from '../src/canvas/model'
import { buildNets } from '../src/canvas/nets'
import { exportCanvas, parseCanvas } from '../src/canvas/store'

const devkit = BOARDS[0]
const D = (uid: string, pin: string): Endpoint => ({ kind: 'device', uid, pin })
const X = (pinId: string, slot: 'S' | 'V' | 'G'): Endpoint => ({ kind: 'exp', pinId, slot })

export function expDoc(devices: [string, string][], wires: [Endpoint, Endpoint][], v: '3V3' | '5V' = '3V3', boardId = devkit.id, id = 'esp32-30p-dc'): CanvasDoc {
  const base: CanvasDoc = { version: 1, boardId, devices: devices.map(([uid, recipeId], i) => ({ uid, recipeId, x: 400, y: i * 150 })), wires: wires.map(([a, b], i) => ({ id: `w${i + 1}`, a, b })) }
  return setExpansionV(withExpansion(base, boardById(boardId), id), v)
}

test('适配列表：DevKit 有两种扩展板，C3 有一种', () => {
  assert.equal(expansionsFor('esp32-devkit-v1').length, 2)
  assert.equal(expansionsFor('esp32-c3-supermini').length, 1)
})

test('扩展板三针组映射：S→GPIO，V 随跳帽，G→GND', () => {
  const doc = expDoc([['t', 'dht22']], [[D('t', 'data'), X('J3_11', 'S')], [D('t', 'VCC'), X('J3_11', 'V')], [D('t', 'GND'), X('J3_11', 'G')]], '5V')
  const idx = buildNets(devkit, doc)
  assert.deepEqual(idx.netOf(D('t', 'data'))!.gpios, [4])
  assert.deepEqual(idx.netOf(D('t', 'VCC'))!.rails, ['5V'])
  assert.deepEqual(idx.netOf(D('t', 'GND'))!.rails, ['GND'])
  const v3 = buildNets(devkit, setExpansionV(doc, '3V3'))
  assert.deepEqual(v3.netOf(D('t', 'VCC'))!.rails, ['3V3'])
})

test('移除扩展板时一并删除接在三针组上的连线；替换型号保留连线', () => {
  const doc = expDoc([['t', 'dht22']], [[D('t', 'data'), X('J3_11', 'S')], [D('t', 'VCC'), { kind: 'board', pinId: 'J3_15' }]])
  const removed = withExpansion(doc, devkit, null)
  assert.equal(removed.expansion, undefined)
  assert.deepEqual(removed.wires.map(w => w.id), ['w2'])
  const swapped = withExpansion(doc, devkit, 'esp32-30p-basic')
  assert.equal(swapped.expansion!.id, 'esp32-30p-basic')
  assert.equal(swapped.wires.length, 2)
  // 不适配当前开发板的扩展板不会装上
  assert.equal(withExpansion(doc, devkit, 'c3-supermini-base').expansion!.id, 'esp32-30p-dc')
})

test('导入校验：扩展板型号、V 取值、exp 端点；旧数据照常接受', () => {
  const good = expDoc([['t', 'dht22']], [[D('t', 'data'), X('J3_11', 'S')]])
  const r = parseCanvas(exportCanvas(good), BOARDS)
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(r.doc, good)
  const bad = (mut: (d: any) => void) => { const d = JSON.parse(exportCanvas(good)); mut(d); return parseCanvas(JSON.stringify(d), BOARDS).ok }
  assert.equal(bad(d => { d.expansion.id = 'c3-supermini-base' }), false)
  assert.equal(bad(d => { d.expansion.v = '12V' }), false)
  assert.equal(bad(d => { d.wires[0].b.pinId = 'J3_15' }), false)  // 3V3 不是 GPIO，没有三针组
  assert.equal(bad(d => { d.wires[0].b.slot = 'X' }), false)
  assert.equal(bad(d => { delete d.expansion }), false)             // 没装扩展板却引用了三针组
  const old = { version: 1, boardId: devkit.id, devices: [], wires: [] }
  assert.ok(parseCanvas(JSON.stringify(old), BOARDS).ok)
})

// ---------- Task 4：检查、一根排线、自动连线、提示 ----------
import { checkCanvas } from '../src/canvas/checks'
import { autoWire } from '../src/canvas/autowire'
import { connectCable } from '../src/canvas/store'
import { expSlotHint, canvasHints } from '../src/canvas/hints'
import { deviceSpec } from '../src/canvas/model'
import { withExpansion as withExp } from '../src/canvas/expansion'

const B = (pinId: string): Endpoint => ({ kind: 'board', pinId })
const dangers = (doc: CanvasDoc) => checkCanvas(boardById(doc.boardId), doc).filter(i => i.level === 'danger')

test('3.3V 器件接到 V=5V 的三针组：danger', () => {
  const doc = expDoc([['c', 'rc522']], [[D('c', '3.3V'), X('J3_11', 'V')]], '5V')
  assert.ok(dangers(doc).some(i => i.uid === 'c' && i.text.includes('5V')))
})

test('稳压扩展板的 3.3V 余量生效；无稳压引出板沿用开发板', () => {
  const devices: [string, string][] = [['s1', 'microsd'], ['s2', 'microsd'], ['s3', 'microsd'], ['s4', 'microsd'], ['g', 'neo6m']]
  const wires: [Endpoint, Endpoint][] = devices.map(([uid]) => [D(uid, 'VCC'), B('J3_15')])
  const over = (doc: CanvasDoc) => checkCanvas(devkit, doc).some(i => i.text.includes('3.3 V 轨负载'))
  const plain: CanvasDoc = { version: 1, boardId: devkit.id, devices: devices.map(([uid, recipeId]) => ({ uid, recipeId, x: 0, y: 0 })), wires: wires.map(([a, b], i) => ({ id: `w${i}`, a, b })) }
  assert.ok(over(plain))                                     // 445 mA > 400
  assert.ok(!over(withExp(plain, devkit, 'esp32-30p-dc')))   // 445 < 500
  assert.ok(over(withExp(plain, devkit, 'esp32-30p-basic')))
})

test('一根排线：电压匹配时一次接 3 根；不匹配只接信号并提示；供电已接时只接信号', () => {
  const base = expDoc([['t', 'dht22'], ['s', 'sg90']], [])
  const r = connectCable(devkit, base, D('t', 'data'), X('J3_11', 'S'))
  assert.equal(r.doc.wires.length, 3)
  assert.ok(r.doc.wires.some(w => w.b.kind === 'exp' && w.b.slot === 'V' && w.b.pinId === 'J3_11'))
  assert.equal(dangers(r.doc).length, 0)
  const s = connectCable(devkit, base, X('J3_1', 'S'), D('s', 'sig'))
  assert.equal(s.doc.wires.length, 1)
  assert.match(s.note ?? '', /5V/)
  const wired = { ...base, wires: [{ id: 'w1', a: D('t', 'VCC'), b: B('J3_15') }] }
  assert.equal(connectCable(devkit, wired, D('t', 'data'), X('J3_11', 'S')).doc.wires.length, 2)
})

test('有扩展板时自动连线落在三针组上，且没有 danger', () => {
  const doc = autoWire(devkit, expDoc([['r', 'relay'], ['t', 'dht22']], []), [])
  const sig = doc.wires.filter(w => (w.a.kind === 'device' && ['in', 'data'].includes(w.a.pin)))
  assert.equal(sig.length, 2)
  assert.ok(sig.every(w => w.b.kind === 'exp' && w.b.slot === 'S'))
  const dhtV = doc.wires.find(w => w.a.kind === 'device' && w.a.uid === 't' && w.a.pin === 'VCC')!
  assert.equal(dhtV.b.kind, 'exp')
  const relayV = doc.wires.find(w => w.a.kind === 'device' && w.a.uid === 'r' && w.a.pin === 'VCC')!
  assert.deepEqual(relayV.b, B('J2_15'))  // V 排是 3.3V，继电器要 5V，改接 VIN
  assert.deepEqual(dangers(doc), [])
})

test('三针组的提示分级：S 跟随对应 GPIO，V 跟随跳帽电源，G 推荐给地线', () => {
  const doc = expDoc([['t', 'dht22'], ['c', 'rc522']], [], '5V')
  const sig = canvasHints(devkit, doc, 't', 'data')
  assert.deepEqual(expSlotHint(devkit, doc, sig, 'J2_12', 'S'), sig.get('J2_12'))
  assert.equal(expSlotHint(devkit, doc, sig, 'J2_12', 'V')!.tier, 'avoid')
  const pwr = canvasHints(devkit, doc, 'c', '3.3V')
  assert.equal(expSlotHint(devkit, doc, pwr, 'J2_12', 'V')!.tier, 'avoid')    // V=5V
  const gnd = canvasHints(devkit, doc, 't', 'GND')
  assert.equal(expSlotHint(devkit, doc, gnd, 'J2_12', 'G')!.tier, 'recommended')
  assert.ok(deviceSpec(doc.devices[0]).roles.length)
})

// ---------- 最终审查修复 ----------
test('I1 V 排为 5V 时：either 设备自动连线接板上 3V3；一根排线照接但给出提示', () => {
  const doc = autoWire(devkit, expDoc([['o', 'ssd1306']], [], '5V'), [])
  const v = doc.wires.find(w => w.a.kind === 'device' && w.a.pin === 'VCC')!
  assert.deepEqual(v.b, B('J3_15'))
  const t = connectCable(devkit, expDoc([['t', 'dht22']], [], '5V'), D('t', 'data'), X('J3_11', 'S'))
  assert.equal(t.doc.wires.length, 3)
  assert.match(t.note ?? '', /5V/)
})

// ---------- 延后小问题 ----------
import { shiftForExpansion, isLeft, EXP_MARGIN } from '../src/canvas/layout'
import { clearDoc, withDoc } from '../src/canvas/store'

test('总线设备：第 2 个 I²C 设备的 V/G 不再挤进第 1 个占用的那一组，第 3 个改接板上电源', () => {
  const doc = autoWire(devkit, expDoc([['a', 'bme280'], ['b', 'bme280'], ['c', 'bme280']], []), [])
  const ends = (uid: string, pin: string) => doc.wires.filter(w => w.a.kind === 'device' && w.a.uid === uid && w.a.pin === pin).map(w => w.b)
  const slots = ['a', 'b'].flatMap(uid => [...ends(uid, 'VIN'), ...ends(uid, 'GND')])
  assert.ok(slots.every(e => e.kind === 'exp'))
  assert.equal(new Set(slots.map(e => JSON.stringify(e))).size, 4)
  assert.ok([...ends('c', 'VIN'), ...ends('c', 'GND')].every(e => e.kind === 'board'))
  assert.deepEqual(dangers(doc).filter(i => !i.text.includes('I²C 地址')), [])
})

test('一根排线：这一组的 V/G 已被别的设备占用时只接信号并提示', () => {
  const base = expDoc([['a', 'dht22'], ['b', 'dht22']], [[D('a', 'VCC'), X('J3_11', 'V')], [D('a', 'GND'), X('J3_11', 'G')]])
  const r = connectCable(devkit, base, D('b', 'data'), X('J3_11', 'S'))
  assert.equal(r.doc.wires.length, 3)
  assert.match(r.note ?? '', /占用/)
})

test('装拆扩展板平移时设备不会换到另一侧', () => {
  const doc: CanvasDoc = { version: 1, boardId: devkit.id, devices: [{ uid: 'l', recipeId: 'relay', x: -150, y: 0 }, { uid: 'r', recipeId: 'relay', x: -60, y: 0 }], wires: [] }
  const out = shiftForExpansion(doc, -EXP_MARGIN)
  assert.equal(isLeft(out.devices[0]), true)
  assert.equal(isLeft(out.devices[1]), false)
})

test('清空画布保留扩展板；换板不会带走另一块板的扩展板', () => {
  const doc = expDoc([['t', 'dht22']], [[D('t', 'data'), X('J3_11', 'S')]], '5V')
  assert.deepEqual(clearDoc(doc), { version: 1, boardId: devkit.id, devices: [], wires: [], expansion: { id: 'esp32-30p-dc', v: '5V' } })
  const all = withDoc({ [devkit.id]: doc }, 'esp32-s3-n16r8', d => d)
  assert.equal(all['esp32-s3-n16r8'].expansion, undefined)
  assert.deepEqual(all[devkit.id].expansion, doc.expansion)
})
