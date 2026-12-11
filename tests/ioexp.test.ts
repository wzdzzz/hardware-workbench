import assert from 'node:assert/strict'
import test from 'node:test'
import { recipeById } from '../src/data/peripherals'

// ---------- Task 1：配方 ----------
test('三种扩展芯片配方', () => {
  const pcf = recipeById('pcf8574')
  const mcp = recipeById('mcp23017')
  const pca = recipeById('pca9685')
  assert.equal(pcf.id, 'pcf8574')
  assert.deepEqual(pcf.chip!.ports, ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'])
  assert.equal(mcp.chip!.ports.length, 16)
  assert.equal(mcp.chip!.ports[0], 'A0')
  assert.equal(mcp.chip!.ports[15], 'B7')
  assert.equal(pca.chip!.ports.length, 16)
  assert.equal(pca.chip!.ports[2], 'PWM2')
  assert.ok(pca.supply.some(s => s.pin === 'V+' && s.rail === 'ext'))
  for (const [r, first] of [[pcf, 0x20], [mcp, 0x20], [pca, 0x40]] as const) {
    assert.equal(r.i2cAddr![0], first)
    assert.equal(r.i2cAddr!.length, 8)
    assert.equal(r.addrHow!.length, 8)
    assert.equal(r.group, 'expander')
  }
})

test('白名单标记', () => {
  const role = (id: string, r: string) => recipeById(id).roles.find(x => x.id === r)!.expander
  assert.equal(role('relay', 'in'), 'io')
  assert.equal(role('button', 'btn'), 'io')
  assert.equal(role('sg90', 'sig'), 'servo')
  assert.equal(role('tb6612', 'pwma'), 'pwm')
  assert.equal(role('tb6612', 'ain1'), 'io')
  assert.equal(role('dht22', 'data'), undefined)
  assert.equal(role('hcsr04', 'echo'), undefined)
})

// ---------- Task 2：网络与检查 ----------
import { BOARDS } from '../src/data/boards'
import { checkCanvas } from '../src/canvas/checks'
import type { CanvasDoc, Endpoint } from '../src/canvas/model'
import { removeDevice } from '../src/canvas/model'

const devkit = BOARDS[0]
// DevKit V1：J3_5=GPIO21 J3_2=GPIO22 J2_9=GPIO26 J3_14=GND J3_15=3V3 J2_15=VIN
const B = (pinId: string): Endpoint => ({ kind: 'board', pinId })
const D = (uid: string, pin: string): Endpoint => ({ kind: 'device', uid, pin })

/** 扩展芯片 x（I²C 与电源接好）+ 其它设备；wires 只写额外连线 */
export function chipDoc(chip: string, devices: [string, string][], wires: [Endpoint, Endpoint][], extraChips: [string, string, number][] = []): CanvasDoc {
  const chips: [string, string, number | undefined][] = [['x', chip, undefined], ...extraChips]
  const base: [Endpoint, Endpoint][] = chips.flatMap(([uid]) => [[D(uid, 'sda'), B('J3_5')], [D(uid, 'scl'), B('J3_2')], [D(uid, 'VCC'), B('J3_15')], [D(uid, 'GND'), B('J3_14')]] as [Endpoint, Endpoint][])
  return {
    version: 1,
    boardId: devkit.id,
    devices: [
      ...chips.map(([uid, recipeId, addr], i) => ({ uid, recipeId, x: 300, y: i * 400, ...(addr !== undefined ? { addr } : {}) })),
      ...devices.map(([uid, recipeId], i) => ({ uid, recipeId, x: -400, y: i * 150 })),
    ],
    wires: [...base, ...wires].map(([a, b], i) => ({ id: `w${i + 1}`, a, b })),
  }
}
const issuesOf = (doc: CanvasDoc) => checkCanvas(devkit, doc)
const dangers = (doc: CanvasDoc) => issuesOf(doc).filter(i => i.level === 'danger')
const relayPowered = (uid: string, port: string): [Endpoint, Endpoint][] => [[D(uid, 'in'), D('x', port)], [D(uid, 'VCC'), B('J2_15')], [D(uid, 'GND'), B('J3_14')]]

test('继电器接 PCF8574 P3：无 danger，也不算未连接', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3'))
  assert.deepEqual(dangers(doc), [])
  assert.ok(!issuesOf(doc).some(i => i.text.includes('未连接')))
})

test('DHT22 接扩展口：danger，要求直连 GPIO', () => {
  const doc = chipDoc('pcf8574', [['t', 'dht22']], [[D('t', 'data'), D('x', 'P0')]])
  assert.ok(dangers(doc).some(i => i.uid === 't' && i.text.includes('直连')))
})

test('舵机接 PCF8574：danger 提示换 PCA9685；按键接 PCA9685：danger 不能读输入', () => {
  const servo = chipDoc('pcf8574', [['s', 'sg90']], [[D('s', 'sig'), D('x', 'P1')]])
  assert.ok(dangers(servo).some(i => i.uid === 's' && i.text.includes('PCA9685')))
  const btn = chipDoc('pca9685', [['k', 'button']], [[D('k', 'btn'), D('x', 'PWM0')]])
  assert.ok(dangers(btn).some(i => i.uid === 'k' && i.text.includes('输入')))
  const ok = chipDoc('pca9685', [['s', 'sg90']], [[D('s', 'sig'), D('x', 'PWM0')]])
  assert.ok(!dangers(ok).some(i => i.uid === 's'))
})

test('扩展口与 GPIO 连在一起、两个继电器挤一个口、电源脚接扩展口：都是 danger', () => {
  const short = chipDoc('pcf8574', [['r', 'relay']], [...relayPowered('r', 'P3'), [D('x', 'P3'), B('J2_9')]])
  assert.ok(dangers(short).some(i => i.text.includes('P3')))
  const two = chipDoc('pcf8574', [['r', 'relay'], ['q', 'relay']], [...relayPowered('r', 'P3'), ...relayPowered('q', 'P3')])
  assert.ok(dangers(two).some(i => i.text.includes('冲突')))
  const pwr = chipDoc('pcf8574', [['t', 'dht22']], [[D('t', 'VCC'), D('x', 'P5')]])
  assert.ok(dangers(pwr).some(i => i.uid === 't' && i.text.includes('扩展口')))
})

test('删除扩展芯片后接在扩展口上的外设回到未连接', () => {
  const doc = removeDevice(chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3')), 'x')
  assert.ok(issuesOf(doc).some(i => i.uid === 'r' && i.text.includes('未连接')))
})

// ---------- Task 3：输出 ----------
import { canvasDefines, canvasSketch, connectionRows } from '../src/canvas/output'

test('继电器接 PCF8574 P3：代码用 pcf 读写，#define 是口号', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3'))
  const code = canvasSketch(devkit, doc)
  assert.match(code, /#include <Adafruit_PCF8574\.h>/)
  assert.match(code, /Adafruit_PCF8574 pcf;/)
  assert.match(code, /pcf\.begin\(0x20, &Wire\)/)
  assert.match(code, /pcf\.digitalWrite\(RELAY_PIN/)
  assert.match(code, /#define RELAY_PIN 3/)
  assert.doesNotMatch(code, /(^|[^.\w])pinMode\(RELAY_PIN/m)
  assert.doesNotMatch(code, /(^|[^.\w])digitalWrite\(RELAY_PIN/m)
  // Wire.begin 在扩展芯片初始化之前
  assert.ok(code.indexOf('Wire.begin') < code.indexOf('pcf.begin'))
  assert.match(canvasDefines(devkit, doc), /#define RELAY_PIN 3 .*PCF8574 P3/)
})

test('SG90 接 PCA9685：50 Hz，按角度输出脉冲', () => {
  const doc = chipDoc('pca9685', [['s', 'sg90']], [[D('s', 'sig'), D('x', 'PWM2')], [D('s', 'VCC（红）'), B('J2_15')], [D('s', 'GND（棕）'), B('J3_14')]])
  const code = canvasSketch(devkit, doc)
  assert.match(code, /pwm\.setPWMFreq\(50\)/)
  assert.match(code, /pwm\.setPWM\(SERVO_PIN/)
  assert.match(code, /#define SERVO_PIN 2/)
  assert.doesNotMatch(code, /ledcAttach/)
})

test('TB6612 一半接 MCP23017、PWMA 接 PCA9685：通用代码 + TODO', () => {
  const doc = chipDoc('mcp23017', [['m', 'tb6612']], [
    [D('m', 'ain1'), D('x', 'A0')], [D('m', 'ain2'), D('x', 'A1')], [D('m', 'stby'), D('x', 'A2')], [D('m', 'pwma'), D('p', 'PWM0')],
    [D('m', 'VCC'), B('J3_15')], [D('m', 'GND'), B('J3_14')],
  ], [['p', 'pca9685', 0x40]])
  assert.deepEqual(dangers(doc), [])
  const code = canvasSketch(devkit, doc)
  assert.match(code, /TODO/)
  assert.match(code, /mcp\.pinMode\(AIN1, OUTPUT\)/)
  assert.match(code, /pwm\.setPWM\(PWMA/)
  assert.match(code, /pwm\.setPWMFreq\(1000\)/)
})

test('两块 PCF8574：pcf 与 pcf2 都初始化，第 2 个继电器注明接在 pcf2', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay'], ['q', 'relay']], [...relayPowered('r', 'P3'), [D('q', 'in'), D('y', 'P0')], [D('q', 'VCC'), B('J2_15')], [D('q', 'GND'), B('J3_14')]], [['y', 'pcf8574', 0x21]])
  const code = canvasSketch(devkit, doc)
  assert.match(code, /pcf\.begin\(0x20/)
  assert.match(code, /pcf2\.begin\(0x21/)
  assert.match(code, /#define RELAY_2_IN 0/)
  assert.match(code, /pcf2/)
})

test('扩展芯片的 I²C 没接好：接在它上面的外设跳过并注明', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3'))
  doc.wires = doc.wires.filter(w => !(w.a.kind === 'device' && w.a.uid === 'x' && w.a.pin === 'sda'))
  const code = canvasSketch(devkit, doc)
  assert.match(code, /跳过 继电器模块.*PCF8574/)
  assert.doesNotMatch(code, /RELAY_PIN/)
})

test('接线表：继电器 IN 显示接到 PCF8574 P3，扩展口一行显示接了谁，空闲口不列出', () => {
  const rows = connectionRows(devkit, chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3')))
  assert.equal(rows.find(r => r.device === '继电器模块' && r.pin === 'IN')!.to, 'PCF8574 P3')
  assert.equal(rows.find(r => r.pin === 'P3')!.to, '继电器模块 IN')
  assert.equal(rows.filter(r => r.pin === 'P0').length, 0)
})

// ---------- Task 4：自动连线与提示 ----------
import { boardById } from '../src/data/boards'
import { autoWire } from '../src/canvas/autowire'
import { buildNets, isAnchored } from '../src/canvas/nets'
import { portHints } from '../src/canvas/hints'
import { endpointKey } from '../src/canvas/model'

test('C3 引脚不够：多出来的继电器自动落到 PCF8574 的扩展口上', () => {
  const c3 = boardById('esp32-c3-supermini')
  const relays = Array.from({ length: 12 }, (_, i) => ({ uid: `r${i}`, recipeId: 'relay', x: -400, y: i * 100 }))
  const doc = autoWire(c3, { version: 1, boardId: c3.id, devices: [{ uid: 'x', recipeId: 'pcf8574', x: 300, y: 0 }, ...relays], wires: [] }, [])
  const idx = buildNets(c3, doc)
  assert.ok(relays.every(r => isAnchored(idx.netOf(D(r.uid, 'in')))))
  const onPorts = relays.filter(r => idx.netOf(D(r.uid, 'in'))!.ports.length)
  assert.ok(onPorts.length >= 1)
  assert.ok(!checkCanvas(c3, doc).some(i => i.level === 'danger' && /扩展口|PCF8574/.test(i.text)))
})

test('有 PCA9685 时舵机接到 PWM 口；没有时照常接 GPIO', () => {
  const servo = { uid: 's', recipeId: 'sg90', x: -400, y: 0 }
  const withPca = autoWire(devkit, { version: 1, boardId: devkit.id, devices: [{ uid: 'p', recipeId: 'pca9685', x: 300, y: 0 }, servo], wires: [] }, [])
  assert.deepEqual(buildNets(devkit, withPca).netOf(D('s', 'sig'))!.ports, [{ uid: 'p', pin: 'PWM0' }])
  const alone = autoWire(devkit, { version: 1, boardId: devkit.id, devices: [servo], wires: [] }, [])
  assert.equal(buildNets(devkit, alone).netOf(D('s', 'sig'))!.gpios.length, 1)
})

test('拖线提示：空闲扩展口推荐、已占用避免、不适合的信号全部避免', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay'], ['q', 'relay'], ['t', 'dht22']], relayPowered('r', 'P3'))
  const h = portHints(devkit, doc, 'q', 'in')
  assert.equal(h.get(endpointKey(D('x', 'P0')))!.tier, 'recommended')
  assert.equal(h.get(endpointKey(D('x', 'P3')))!.tier, 'avoid')
  const t = portHints(devkit, doc, 't', 'data')
  assert.ok([...t.values()].every(v => v.tier === 'avoid'))
  assert.equal(t.size, 8)
})

test('信号已接在扩展口上：开发板排针全部避免', async () => {
  const { canvasHints } = await import('../src/canvas/hints')
  const doc = chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3'))
  const h = canvasHints(devkit, doc, 'r', 'in')
  assert.equal(h.get('J2_9')!.tier, 'avoid')
  assert.match(h.get('J2_9')!.reason, /扩展口/)
})

// ---------- 最终审查修复 ----------
test('C1 两个外设在同一块 PCA9685 上当开关量：helper 只定义一次', () => {
  const doc = chipDoc('pca9685', [['r', 'relay'], ['m', 'tb6612']], [
    ...relayPowered('r', 'PWM0'), [D('m', 'ain1'), D('x', 'PWM1')], [D('m', 'ain2'), D('x', 'PWM2')], [D('m', 'stby'), D('x', 'PWM3')], [D('m', 'pwma'), B('J2_9')],
  ])
  const code = canvasSketch(devkit, doc)
  assert.equal((code.match(/void pwmDigital\(/g) ?? []).length, 1)
  assert.match(code, /pwmDigital\(AIN1/)
  assert.match(code, /pwmDigital\(RELAY_PIN/)
})

test('I1 PCF8574 初始化后先把所有口写回高电平', () => {
  const code = canvasSketch(devkit, chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P3')))
  assert.ok(code.indexOf('pcf.digitalWriteByte(0xFF)') > code.indexOf('pcf.begin('))
  assert.ok(code.indexOf('pcf.digitalWriteByte(0xFF)') < code.indexOf('pcf.digitalWrite(RELAY_PIN'))
})

test('I2 开关量优先接 PCF/MCP；继电器接 PCA9685 给出上电误动作提示', () => {
  const relays = Array.from({ length: 22 }, (_, i) => ({ uid: `r${i}`, recipeId: 'relay', x: -400, y: i * 100 }))
  const doc = autoWire(devkit, { version: 1, boardId: devkit.id, devices: [{ uid: 'p', recipeId: 'pca9685', x: 300, y: 0 }, { uid: 'x', recipeId: 'pcf8574', x: 300, y: 500 }, ...relays], wires: [] }, [])
  const idx = buildNets(devkit, doc)
  const used = relays.flatMap(r => idx.netOf(D(r.uid, 'in'))?.ports ?? [])
  assert.ok(used.length > 0)
  const firstPca = used.findIndex(p => p.uid === 'p')
  assert.ok(firstPca === -1 || used.filter(p => p.uid === 'x').length === 8, 'PCF8574 用完之前不该用 PCA9685')
  const onPca = chipDoc('pca9685', [['r', 'relay']], relayPowered('r', 'PWM0'))
  assert.ok(checkCanvas(devkit, onPca).some(i => i.level === 'caution' && i.uid === 'r' && i.text.includes('上电')))
})

test('I3 信号已接在一个扩展口上，再拖到另一个扩展口：避免', () => {
  const doc = chipDoc('pcf8574', [['r', 'relay']], relayPowered('r', 'P0'))
  const h = portHints(devkit, doc, 'r', 'in')
  assert.equal(h.get(endpointKey(D('x', 'P1')))!.tier, 'avoid')
  assert.equal(h.get(endpointKey(D('x', 'P0')))!.tier, 'recommended')
})

test('用户暂存的脚即使有陷阱，自动连线也不改接扩展口', () => {
  const doc = autoWire(devkit, { version: 1, boardId: devkit.id, devices: [{ uid: 'r', recipeId: 'relay', x: -400, y: 0 }, { uid: 'x', recipeId: 'pcf8574', x: 300, y: 0 }], wires: [] }, [12])
  assert.deepEqual(buildNets(devkit, doc).netOf(D('r', 'in'))!.gpios, [12])
})
