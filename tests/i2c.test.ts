import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS } from '../src/data/boards'
import { checkCanvas } from '../src/canvas/checks'
import { deviceAddr, setDeviceAddr, type CanvasDoc, type Endpoint } from '../src/canvas/model'
import { canvasDefines, canvasSketch } from '../src/canvas/output'
import { addDeviceTo, exportCanvas, parseCanvas } from '../src/canvas/store'

const devkit = BOARDS[0]
const B = (pinId: string): Endpoint => ({ kind: 'board', pinId })
const D = (uid: string, pin: string): Endpoint => ({ kind: 'device', uid, pin })
// DevKit V1：J3_5=GPIO21 J3_2=GPIO22 J3_15=3V3 J3_14=GND

/** n 个 BME280 并在同一条 I²C 总线上，供电接好 */
function bmeBus(n: number, addrs: (number | undefined)[] = []): CanvasDoc {
  const ids = Array.from({ length: n }, (_, i) => `b${i + 1}`)
  const ends: [Endpoint, Endpoint][] = ids.flatMap(id => [
    [D(id, 'sda'), B('J3_5')], [D(id, 'scl'), B('J3_2')], [D(id, 'VIN'), B('J3_15')], [D(id, 'GND'), B('J3_14')],
  ] as [Endpoint, Endpoint][])
  return {
    version: 1,
    boardId: devkit.id,
    devices: ids.map((uid, i) => ({ uid, recipeId: 'bme280', x: 0, y: i * 100, ...(addrs[i] !== undefined ? { addr: addrs[i] } : {}) })),
    wires: ends.map(([a, b], i) => ({ id: `w${i + 1}`, a, b })),
  }
}
const dangers = (doc: CanvasDoc) => checkCanvas(devkit, doc).filter(i => i.level === 'danger')

test('添加同类 I²C 设备时自动选下一个空闲地址；地址用完后回到默认地址', () => {
  let doc: CanvasDoc = { version: 1, boardId: devkit.id, devices: [], wires: [] }
  const add = () => { const r = addDeviceTo(doc, { recipeId: 'bme280' }, 0, 0); doc = r.doc; return doc.devices.find(d => d.uid === r.uid)! }
  assert.equal(deviceAddr(add()), 0x76)
  assert.equal(deviceAddr(add()), 0x77)
  assert.equal(deviceAddr(add()), 0x76)
  // 非 I²C 设备不带地址
  assert.equal(addDeviceTo(doc, { recipeId: 'relay' }, 0, 0).doc.devices.at(-1)!.addr, undefined)
})

test('地址不同的两个 BME280 不报冲突；改过地址的设备给出跳线提示', () => {
  const doc = bmeBus(2, [0x76, 0x77])
  assert.deepEqual(dangers(doc), [])
  const info = checkCanvas(devkit, doc).find(i => i.uid === 'b2' && i.text.includes('0x77'))
  assert.ok(info)
  assert.match(info.text, /SDO/)
})

test('旧画布里没设地址的两个 BME280：danger，带一键修复（第 2 个改成 0x77）', () => {
  const issue = dangers(bmeBus(2)).find(i => i.text.includes('0x76'))
  assert.ok(issue)
  assert.equal(issue.uid, 'b2')
  assert.deepEqual(issue.fix, { uid: 'b2', addr: 0x77 })
  const fixed = setDeviceAddr(bmeBus(2), issue.fix!.uid, issue.fix!.addr)
  assert.deepEqual(dangers(fixed), [])
})

test('第 3 个 BME280 没有空闲地址：danger 提示 I²C 多路复用器，没有修复按钮', () => {
  const issue = dangers(bmeBus(3, [0x76, 0x77, 0x76])).find(i => i.text.includes('0x76'))
  assert.ok(issue)
  assert.match(issue.text, /TCA9548A/)
  assert.equal(issue.fix, undefined)
})

test('setDeviceAddr 只接受模块支持的地址', () => {
  const doc = bmeBus(1)
  assert.equal(deviceAddr(setDeviceAddr(doc, 'b1', 0x77).devices[0]), 0x77)
  assert.equal(setDeviceAddr(doc, 'b1', 0x50), doc)
})

test('代码与 #define 使用设备的地址', () => {
  const one = bmeBus(1, [0x77])
  assert.match(canvasSketch(devkit, one), /bme\.begin\(0x77/)
  const two = bmeBus(2, [0x76, 0x77])
  assert.match(canvasSketch(devkit, two), /#define BME280_2_ADDR 0x77/)
  assert.match(canvasDefines(devkit, two), /#define BME280_2_ADDR 0x77/)
  assert.doesNotMatch(canvasDefines(devkit, bmeBus(1)), /ADDR/)
})

test('导入校验：地址必须是模块支持的值', () => {
  const doc = bmeBus(2, [0x76, 0x77])
  const r = parseCanvas(exportCanvas(doc), BOARDS)
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(r.doc, doc)
  const bad = JSON.parse(exportCanvas(doc))
  bad.devices[1].addr = 0x50
  assert.equal(parseCanvas(JSON.stringify(bad), BOARDS).ok, false)
})
