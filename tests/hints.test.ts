import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS, pinByGpio, type BoardSpec } from '../src/data/boards'
import { PIN_TIPS, RECIPES, recipeById } from '../src/data/peripherals'
import { canvasHints, hintsFor, pinTip, summarizeHints, type PinHint } from '../src/canvas/hints'
import { deviceSpec, type CanvasDoc, type Endpoint } from '../src/canvas/model'

const devkit = BOARDS[0]
const B = (pinId: string): Endpoint => ({ kind: 'board', pinId })
const D = (uid: string, pin: string): Endpoint => ({ kind: 'device', uid, pin })
const at = (board: BoardSpec, hints: Map<string, PinHint>, gpio: number) => hints.get(pinByGpio(board, gpio)!.id)!
const role = (recipeId: string, roleId: string) => recipeById(recipeId).roles.find(r => r.id === roleId)!

function doc(devices: [string, string][], wires: [Endpoint, Endpoint][]): CanvasDoc {
  return { version: 1, boardId: devkit.id, devices: devices.map(([uid, recipeId]) => ({ uid, recipeId, x: 0, y: 0 })), wires: wires.map(([a, b], i) => ({ id: `w${i + 1}`, a, b })) }
}

test('每个内置配方的信号脚都有说明', () => {
  for (const r of RECIPES) for (const role of r.roles) assert.ok(PIN_TIPS[r.id]?.[role.id]?.trim(), `${r.id}.${role.id}`)
})

test('HC-SR04 ECHO：仅输入脚可用，启动脚和调试串口避免，电源排针避免', () => {
  const h = hintsFor(devkit, { kind: 'signal', role: role('hcsr04', 'echo') })
  for (const g of [34, 35, 36, 39]) assert.notEqual(at(devkit, h, g).tier, 'avoid', `GPIO${g}`)
  assert.equal(at(devkit, h, 12).tier, 'avoid')
  assert.match(at(devkit, h, 12).reason, /启动/)
  assert.match(at(devkit, h, 1).reason, /串口/)
  assert.equal(h.get('J3_15')!.tier, 'avoid')
})

test('按键不能接没有上拉的 GPIO34', () => {
  const h = at(devkit, hintsFor(devkit, { kind: 'signal', role: role('button', 'btn') }), 34)
  assert.equal(h.tier, 'avoid')
  assert.match(h.reason, /上拉/)
})

test('SSD1306 SDA 推荐默认 GPIO21', () => {
  const h = at(devkit, hintsFor(devkit, { kind: 'signal', role: role('ssd1306', 'sda') }), 21)
  assert.equal(h.tier, 'recommended')
  assert.match(h.reason, /默认/)
})

test('画布：被继电器占用的 GPIO26 对蜂鸣器为避免', () => {
  const d = doc([['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')]])
  const h = at(devkit, canvasHints(devkit, d, 'z', 'sig'), 26)
  assert.equal(h.tier, 'avoid')
  assert.match(h.reason, /继电器/)
})

test('画布：第二个 I²C 设备推荐接已有总线', () => {
  const d = doc([['o', 'ssd1306'], ['b', 'bme280']], [[D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')]])
  const h = at(devkit, canvasHints(devkit, d, 'b', 'sda'), 21)
  assert.equal(h.tier, 'recommended')
  assert.match(h.reason, /共用/)
})

test('电源脚：3V3 器件接 VIN 避免；either 器件 3V3 推荐、VIN 可用；地脚只接 GND', () => {
  const rc = hintsFor(devkit, { kind: 'supply', rail: '3V3' })
  assert.equal(rc.get('J3_15')!.tier, 'recommended')
  assert.equal(rc.get('J2_15')!.tier, 'avoid')
  const either = hintsFor(devkit, { kind: 'supply', rail: 'either' })
  assert.equal(either.get('J3_15')!.tier, 'recommended')
  assert.equal(either.get('J2_15')!.tier, 'ok')
  const gnd = hintsFor(devkit, { kind: 'ground' })
  assert.equal(gnd.get('J3_14')!.tier, 'recommended')
  assert.equal(gnd.get('J3_5')!.tier, 'avoid')
})

test('说明文字：信号、电源、地；自定义模块没有说明时为空串', () => {
  const rc = deviceSpec({ uid: 'c', recipeId: 'rc522', x: 0, y: 0 })
  assert.match(pinTip(rc, 'ss'), /片选/)
  assert.match(pinTip(rc, '3.3V'), /3\.3/)
  assert.match(pinTip(rc, 'GND'), /地/)
  const custom = { uid: 'x', custom: { name: '泵', pins: [{ id: 'p1', name: 'EN', need: 'output' as const }], rail: '5V' as const }, x: 0, y: 0 }
  assert.equal(pinTip(deviceSpec(custom), 'p1'), '')
  const d: CanvasDoc = { version: 1, boardId: devkit.id, devices: [custom], wires: [] }
  assert.ok(canvasHints(devkit, d, 'x', 'p1').size > 0)
})

test('汇总：推荐按候选顺序排列，避免附原因', () => {
  const s = summarizeHints(devkit, hintsFor(devkit, { kind: 'signal', role: role('ws2812', 'din') }))
  assert.deepEqual(s.recommended.slice(0, 3), [13, 27, 4])
  assert.ok(s.avoid.some(a => a.gpio === 12 && /启动/.test(a.reason)))
  assert.ok(!s.ok.includes(13))
})

// ---------- 最终审查修复 ----------
import { checkCanvas } from '../src/canvas/checks'
import { connectIn } from '../src/canvas/store'

test('I1 已有总线时，其它脚对同一总线信号为避免；接推荐脚后检查无 danger', () => {
  const d = doc([['o', 'ssd1306'], ['b', 'bme280']], [[D('o', 'sda'), B('J2_6')], [D('o', 'scl'), B('J2_7')]])
  const h = canvasHints(devkit, d, 'b', 'sda')
  assert.equal(at(devkit, h, 32).tier, 'recommended')
  assert.equal(at(devkit, h, 21).tier, 'avoid')
  assert.match(at(devkit, h, 21).reason, /两组|已有/)
  for (const g of summarizeHints(devkit, h).recommended) {
    const wired = connectIn(d, D('b', 'sda'), B(pinByGpio(devkit, g)!.id))
    assert.ok(!checkCanvas(devkit, wired).some(i => i.level === 'danger'), `GPIO${g}`)
  }
})

test('I2 源脚已接线时：当前排针为推荐，其它 GPIO / 电源为避免（防短接）', () => {
  const d = doc([['r', 'relay'], ['o', 'ssd1306']], [[D('r', 'in'), B('J2_9')], [D('o', 'VCC'), B('J3_15')]])
  const h = canvasHints(devkit, d, 'r', 'in')
  assert.equal(at(devkit, h, 26).tier, 'recommended')
  assert.match(at(devkit, h, 26).reason, /当前已接/)
  assert.equal(at(devkit, h, 4).tier, 'avoid')
  assert.match(at(devkit, h, 4).reason, /短接/)
  const v = canvasHints(devkit, d, 'o', 'VCC')
  assert.equal(v.get('J2_15')!.tier, 'avoid')
  assert.equal(v.get('J3_15')!.tier, 'recommended')
  // 地线接到另一个 GND 排针不算短接
  const g = doc([['o', 'ssd1306']], [[D('o', 'GND'), B('J3_14')]])
  assert.notEqual(canvasHints(devkit, g, 'o', 'GND').get('J2_14')!.tier, 'avoid')
})

test('I4 TP4056 OUT+ 是电源输出：说明含“输出”，S3 上 5V 推荐、3V3 避免', () => {
  const tp = deviceSpec({ uid: 't', recipeId: 'tp4056', x: 0, y: 0 })
  assert.match(pinTip(tp, 'OUT+'), /输出/)
  const s3 = BOARDS.find(b => b.id === 'esp32-s3-n16r8')!
  const d: CanvasDoc = { version: 1, boardId: s3.id, devices: [{ uid: 't', recipeId: 'tp4056', x: 0, y: 0 }], wires: [] }
  const h = canvasHints(s3, d, 't', 'OUT+')
  assert.equal(h.get(s3.pins.find(p => p.label === '5V')!.id)!.tier, 'recommended')
  assert.equal(h.get(s3.pins.find(p => p.label === '3V3')!.id)!.tier, 'avoid')
})
