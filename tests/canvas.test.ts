import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS, boardById } from '../src/data/boards'
import { checkCanvas } from '../src/canvas/checks'
import { removeDevice, type CanvasDoc, type Endpoint } from '../src/canvas/model'

const B = (pinId: string): Endpoint => ({ kind: 'board', pinId })
const D = (uid: string, pin: string): Endpoint => ({ kind: 'device', uid, pin })

/** devices: [uid, recipeId]；wires: [端点, 端点] */
export function makeDoc(boardId: string, devices: [string, string][], wires: [Endpoint, Endpoint][]): CanvasDoc {
  return {
    version: 1,
    boardId,
    devices: devices.map(([uid, recipeId], i) => ({ uid, recipeId, x: 0, y: i * 100 })),
    wires: wires.map(([a, b], i) => ({ id: `w${i + 1}`, a, b })),
  }
}

const devkit = BOARDS[0]
// DevKit V1：J3_5=GPIO21 J3_2=GPIO22 J2_9=GPIO26 J2_12=GPIO12 J3_14=GND J3_15=3V3 J2_15=VIN
const dangers = (doc: CanvasDoc) => checkCanvas(boardById(doc.boardId), doc).filter(i => i.level === 'danger')

test('两个设备的 SDA 接到同一个 GPIO：合法', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306'], ['b', 'bme280']], [
    [D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')], [D('b', 'sda'), B('J3_5')], [D('b', 'scl'), B('J3_2')],
    [D('o', 'VCC'), B('J3_15')], [D('o', 'GND'), B('J3_14')], [D('b', 'VIN'), B('J3_15')], [D('b', 'GND'), B('J3_14')],
  ])
  assert.deepEqual(checkCanvas(devkit, doc).filter(i => i.level !== 'info'), [])
})

test('两个普通信号接同一个 GPIO：danger 冲突', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')], [D('z', 'sig'), B('J2_9')]])
  const d = dangers(doc).find(i => i.text.includes('冲突'))
  assert.ok(d)
  assert.deepEqual([...(d.wireIds ?? [])].sort(), ['w1', 'w2'])
})

test('线把 GPIO21 与 GPIO22 短接：danger 短接', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306']], [[D('o', 'sda'), B('J3_5')], [D('o', 'sda'), B('J3_2')]])
  assert.ok(dangers(doc).some(i => i.text.includes('短接')))
})

test('信号接到 GND 排针：danger', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J3_14')]])
  assert.ok(dangers(doc).some(i => i.uid === 'r' && i.text.includes('GND')))
})

test('RC522 的 3.3V 接 VIN：danger；LCD1602 VCC 接 3V3：caution', () => {
  const rc = makeDoc(devkit.id, [['c', 'rc522']], [[D('c', '3.3V'), B('J2_15')]])
  assert.ok(dangers(rc).some(i => i.uid === 'c' && i.text.includes('5V')))
  const lcd = makeDoc(devkit.id, [['l', 'lcd1602']], [[D('l', 'VCC'), B('J3_15')]])
  assert.ok(checkCanvas(devkit, lcd).some(i => i.level === 'caution' && i.uid === 'l' && i.text.includes('5V')))
})

test('同一 I²C 网络两个 SSD1306：danger 地址冲突，提示 0x3D', () => {
  const doc = makeDoc(devkit.id, [['o1', 'ssd1306'], ['o2', 'ssd1306']], [
    [D('o1', 'sda'), B('J3_5')], [D('o1', 'scl'), B('J3_2')], [D('o2', 'sda'), D('o1', 'sda')], [D('o2', 'scl'), D('o1', 'scl')],
  ])
  assert.ok(dangers(doc).some(i => i.text.includes('0x3C') && i.text.includes('0x3D')))
})

test('C3 上 SD 卡 + RC522 + NEO-6M 都接 3V3：caution 超出 150 mA', () => {
  const c3 = boardById('esp32-c3-supermini')
  const doc = makeDoc(c3.id, [['s', 'microsd'], ['c', 'rc522'], ['g', 'neo6m']], [
    [D('s', 'VCC'), B('L_3')], [D('c', '3.3V'), B('L_3')], [D('g', 'VCC'), B('L_3')],
  ])
  assert.ok(checkCanvas(c3, doc).some(i => i.level === 'caution' && i.text.includes('150 mA')))
})

test('未连接的信号：caution 未连接', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [])
  assert.ok(checkCanvas(devkit, doc).some(i => i.level === 'caution' && i.uid === 'r' && i.text.includes('未连接')))
})

test('removeDevice 删除设备时同时删除它的连线', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')], [D('z', 'sig'), B('J2_8')], [D('r', 'VCC'), D('z', 'VCC')]])
  const next = removeDevice(doc, 'r')
  assert.deepEqual(next.devices.map(d => d.uid), ['z'])
  assert.deepEqual(next.wires.map(w => w.id), ['w2'])
})

test('单信号规则复用：继电器 IN 接 GPIO12 → danger 误动作', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J2_12')]])
  assert.ok(dangers(doc).some(i => i.uid === 'r' && i.text.includes('误动作')))
})

// ---------- Task 3：自动连线 ----------
import { autoWire } from '../src/canvas/autowire'
import { buildNets, railOf, signalGpio } from '../src/canvas/nets'
import { pinByGpio } from '../src/data/boards'

test('自动连线后三块板都没有 danger', () => {
  const sets: Record<string, string[]> = {
    'esp32-devkit-v1': ['ssd1306', 'bme280', 'st7789', 'relay', 'sg90'],
    'esp32-s3-n16r8': ['ssd1306', 'bme280', 'st7789', 'relay', 'sg90'],
    'esp32-c3-supermini': ['ssd1306', 'bme280', 'relay', 'button'],
  }
  for (const [boardId, recipes] of Object.entries(sets)) {
    const doc = autoWire(boardById(boardId), makeDoc(boardId, recipes.map((r, i) => [`d${i}`, r]), []), [])
    assert.deepEqual(dangers(doc), [], boardId)
    assert.ok(!checkCanvas(boardById(boardId), doc).some(i => i.text.includes('未连接') || i.text.includes('没有接')), boardId)
  }
})

test('已有手动连线保持不变，其它信号不占用它的 GPIO', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer'], ['m', 'tb6612']], [[D('r', 'in'), B('J2_10')]])
  const out = autoWire(devkit, doc, [])
  assert.deepEqual(out.wires[0], doc.wires[0])
  const idx = buildNets(devkit, out)
  const used = [signalGpio(idx, 'z', 'sig'), ...['pwma', 'ain1', 'ain2', 'stby'].map(r => signalGpio(idx, 'm', r))]
  assert.ok(used.every(g => g !== null && g !== 27), JSON.stringify(used))
  assert.equal(new Set(used).size, used.length)
})

test('总线复用：第二个 I²C 设备接到已用的 SDA/SCL', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306'], ['b', 'bme280']], [[D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')]])
  const idx = buildNets(devkit, autoWire(devkit, doc, []))
  assert.equal(signalGpio(idx, 'b', 'sda'), 21)
  assert.equal(signalGpio(idx, 'b', 'scl'), 22)
})

test('供电自动接到对应电源轨：either→3V3、5V→VIN，GND 接 GND，ext 不接', () => {
  const doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['s', 'sg90'], ['m', 'tb6612']], []), [])
  const idx = buildNets(devkit, doc)
  const rail = (uid: string, pin: string) => idx.netOf(D(uid, pin))?.rails ?? []
  assert.deepEqual(rail('o', 'VCC'), ['3V3'])
  assert.deepEqual(rail('s', 'VCC（红）'), ['5V'])
  assert.deepEqual(rail('s', 'GND（棕）'), ['GND'])
  assert.equal(idx.netOf(D('m', 'VM')), undefined)
})

test('自动连线幂等', () => {
  const once = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['r', 'relay']], []), [])
  assert.deepEqual(autoWire(devkit, once, []), once)
})

test('电源轨识别', () => {
  assert.equal(railOf(devkit.pins.find(p => p.label === 'VIN')!), '5V')
  assert.equal(railOf(pinByGpio(devkit, 21)!), null)
})

// ---------- Task 4：输出 ----------
import { canvasDefines, canvasSketch, connectionMarkdown, connectionRows } from '../src/canvas/output'

test('接线表：每个设备脚一行，未连接写“未连接”', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J2_10')]])
  const rows = connectionRows(devkit, doc)
  assert.deepEqual(rows.map(r => [r.pin, r.to]), [['VCC', '未连接'], ['IN', 'GPIO27（J2-10）'], ['GND', '未连接']])
  assert.match(connectionMarkdown(rows), /\| 继电器模块 \| IN \| GPIO27（J2-10） \|/)
})

test('#define 汇总：第二个 DS18B20 为 DS18B20_2_DATA，总线宏只出现一次', () => {
  const doc = makeDoc(devkit.id, [['t1', 'ds18b20'], ['t2', 'ds18b20'], ['o', 'ssd1306'], ['b', 'bme280']], [
    [D('t1', 'data'), B('J3_11')], [D('t2', 'data'), B('J2_13')],
    [D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')], [D('b', 'sda'), B('J3_5')], [D('b', 'scl'), B('J3_2')],
  ])
  const defs = canvasDefines(devkit, doc)
  assert.match(defs, /#define ONEWIRE_PIN 4/)
  assert.match(defs, /#define DS18B20_2_DATA 13/)
  assert.equal((defs.match(/#define I2C_SDA 21/g) ?? []).length, 1)
})

test('短接网络里的信号不生成 #define，写 // 冲突 注释', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J2_10')], [D('r', 'in'), B('J2_9')]])
  const defs = canvasDefines(devkit, doc)
  assert.doesNotMatch(defs, /#define RELAY_PIN/)
  assert.match(defs, /\/\/ 冲突/)
})

test('合并代码跳过有未连接信号的设备，并写 // 跳过 注释', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['o', 'ssd1306']], [[D('r', 'in'), B('J2_10')]])
  const code = canvasSketch(devkit, doc)
  assert.match(code, /#define RELAY_PIN 27/)
  assert.match(code, /\/\/ 跳过 SSD1306 OLED/)
  assert.doesNotMatch(code, /display\.begin/)
})

// ---------- Task 5：存储、导入导出 ----------
import { addDeviceTo, connectIn, exportCanvas, parseCanvas, withDoc } from '../src/canvas/store'

test('parseCanvas 拒绝损坏或不匹配的数据', () => {
  const good = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J2_10')]])
  const bad = (mut: (d: any) => void) => { const d = structuredClone(good) as any; mut(d); return parseCanvas(JSON.stringify(d), BOARDS) }
  assert.equal(parseCanvas('{oops', BOARDS).ok, false)
  assert.equal(bad(d => { d.version = 2 }).ok, false)
  assert.equal(bad(d => { d.boardId = 'arduino-uno' }).ok, false)
  assert.equal(bad(d => { d.devices[0].recipeId = 'nope' }).ok, false)
  assert.equal(bad(d => { d.wires[0].a.uid = 'ghost' }).ok, false)
  assert.equal(bad(d => { d.wires[0].b.pinId = 'J9_99' }).ok, false)
  assert.equal(bad(d => { d.wires[0].a.pin = 'NOPE' }).ok, false)
  const r = bad(d => { d.devices = 'x' })
  assert.ok(!r.ok && r.error.length > 0)
})

test('parseCanvas 接受 exportCanvas 的输出（往返一致）', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay']], [[D('r', 'in'), B('J2_10')]])
  doc.devices.push({ uid: 'c', custom: { name: '水泵', pins: [{ id: 'en', name: 'EN', need: 'output' }], rail: '5V' }, x: 10, y: 20 })
  const r = parseCanvas(exportCanvas(doc), BOARDS)
  assert.ok(r.ok)
  if (r.ok) assert.deepEqual(r.doc, doc)
})

test('不同板卡的画布互不影响', () => {
  const all = { [devkit.id]: makeDoc(devkit.id, [['r', 'relay']], []) }
  const next = withDoc(all, 'esp32-c3-supermini', d => addDeviceTo(d, { recipeId: 'buzzer' }, 0, 0).doc)
  assert.equal(next[devkit.id], all[devkit.id])
  assert.equal(next['esp32-c3-supermini'].devices.length, 1)
  assert.equal(next['esp32-c3-supermini'].boardId, 'esp32-c3-supermini')
})

test('connectIn 忽略自连和重复的线（不分方向）', () => {
  let doc = makeDoc(devkit.id, [['r', 'relay']], [])
  doc = connectIn(doc, D('r', 'in'), B('J2_10'))
  doc = connectIn(doc, B('J2_10'), D('r', 'in'))
  doc = connectIn(doc, D('r', 'in'), D('r', 'in'))
  assert.equal(doc.wires.length, 1)
  const added = addDeviceTo(doc, { recipeId: 'relay' }, 0, 0)
  assert.notEqual(added.uid, 'r')
  assert.equal(added.doc.devices.length, 2)
})

// ---------- 整理布局 ----------
import { arrange } from '../src/canvas/layout'

test('整理布局：设备移到所接排针较多的一侧，同侧不重叠', () => {
  // OLED 接的 21/22 在右排，继电器接的 26 在左排
  const doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['r', 'relay'], ['b', 'bme280']], []), [])
  doc.devices = doc.devices.map(d => ({ ...d, x: d.uid === 'o' ? -500 : 400 }))
  const out = arrange(devkit, doc)
  const at = (uid: string) => out.devices.find(d => d.uid === uid)!
  assert.ok(at('o').x > 0, 'OLED 应在右侧')
  assert.ok(at('b').x > 0, 'BME280 应在右侧')
  assert.ok(at('r').x < 0, '继电器应在左侧')
  const [first, second] = [at('o'), at('b')].sort((a, b) => a.y - b.y)
  assert.ok(second.y >= first.y + 60, '同侧设备不能重叠')
  assert.deepEqual(out.wires, doc.wires)
})

test('地线接到设备同侧的 GND', () => {
  // 右侧设备排在前面：旧的轮流分配会把它接到左排 GND（board.pins 中左排在前）
  const doc = makeDoc(devkit.id, [['r', 'buzzer'], ['l', 'relay']], [])
  doc.devices[0].x = 400
  doc.devices[1].x = -500
  const idx = buildNets(devkit, autoWire(devkit, doc, []))
  const gndSide = (uid: string) => idx.netOf(D(uid, 'GND'))!.endpoints.flatMap(e => (e.kind === 'board' ? [devkit.pins.find(p => p.id === e.pinId)!.side] : []))
  assert.deepEqual(gndSide('l'), ['left'])
  assert.deepEqual(gndSide('r'), ['right'])
})

// ---------- 最终审查修复 ----------
import { assignPins as assign } from '../src/data/peripherals'
const conflicts = (doc: CanvasDoc) => dangers(doc).filter(i => i.text.includes('冲突') && !i.text.includes('地址'))

test('C1 引脚紧张时自动连线不会复用已占用的 GPIO', () => {
  const c3 = boardById('esp32-c3-supermini')
  const a = autoWire(c3, makeDoc(c3.id, [['t', 'st7789'], ['s', 'microsd'], ['r', 'relay']], []), [])
  assert.deepEqual(conflicts(a), [])
  const many = ['st7789', 'microsd', 'rc522', 'inmp441', 'max98357', 'relay', 'tb6612', 'sg90']
  const b = autoWire(devkit, makeDoc(devkit.id, many.map((r, i) => [`d${i}`, r]), []), [])
  assert.deepEqual(conflicts(b), [])
  // 实在没有空闲引脚时留空（提示未连接），而不是接到已占用的脚
  const full = autoWire(c3, makeDoc(c3.id, ['st7789', 'microsd', 'rc522', 'relay', 'tb6612', 'ec11'].map((r, i) => [`d${i}`, r]), []), [])
  assert.deepEqual(conflicts(full), [])
  assert.ok(checkCanvas(c3, full).some(i => i.text.includes('未连接')))
})

test('C2 自动连线按网络处理：设备间直连不会被造成短接', () => {
  const sig = autoWire(devkit, makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), D('z', 'sig')]]), [])
  assert.ok(!dangers(sig).some(i => i.text.includes('短接')))
  const pwr = autoWire(devkit, makeDoc(devkit.id, [['l', 'lcd1602'], ['b', 'bme280']], [[D('l', 'VCC'), D('b', 'VIN')]]), [])
  assert.ok(!dangers(pwr).some(i => i.text.includes('短接')))
  assert.ok(checkCanvas(devkit, pwr).some(i => i.text.includes('供电') && i.text.includes('3V3') && i.text.includes('5V')))
})

test('I1 同一总线分成两组引脚：报 danger，输出不生成第二组设备', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306'], ['b', 'bme280']], [
    [D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')], [D('b', 'sda'), B('J3_10')], [D('b', 'scl'), B('J3_9')],
  ])
  assert.ok(dangers(doc).some(i => i.text.includes('I2C_SDA') || i.text.includes('I²C SDA')))
  const code = canvasSketch(devkit, doc)
  assert.doesNotMatch(code, /bme\.begin/)
  assert.match(code, /\/\/ 跳过 BME280/)
})

test('I2 两个普通信号接同一 GPIO：输出不生成这两个 #define', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')], [D('z', 'sig'), B('J2_9')]])
  const defs = canvasDefines(devkit, doc)
  assert.doesNotMatch(defs, /#define (RELAY|BUZZER)_PIN/)
  assert.match(defs, /\/\/ 冲突/)
  assert.doesNotMatch(canvasSketch(devkit, doc), /#define RELAY_PIN/)
})

test('I3 自定义模块的宏名唯一、合法、使用脚名', () => {
  const doc = makeDoc(devkit.id, [], [])
  doc.devices.push(
    { uid: 'p', custom: { name: '水泵', pins: [{ id: 'p1', name: 'EN', need: 'output' }], rail: '5V' }, x: 0, y: 0 },
    { uid: 's', custom: { name: '土壤湿度', pins: [{ id: 'p1', name: 'AO', need: 'adc' }], rail: '3V3' }, x: 0, y: 0 },
    { uid: 'n', custom: { name: '18B20', pins: [{ id: 'p1', name: 'DQ', need: 'output' }], rail: '3V3' }, x: 0, y: 0 },
  )
  doc.wires = [{ id: 'w1', a: D('p', 'p1'), b: B('J2_6') }, { id: 'w2', a: D('s', 'p1'), b: B('J2_4') }, { id: 'w3', a: D('n', 'p1'), b: B('J2_7') }]
  const macros = [...canvasDefines(devkit, doc).matchAll(/#define (\S+)/g)].map(m => m[1])
  assert.equal(macros.length, 3)
  assert.equal(new Set(macros).size, 3)
  for (const m of macros) assert.match(m, /^[A-Z_][A-Z0-9_]*$/)
  assert.ok(macros.some(m => m.endsWith('_EN')) && macros.some(m => m.endsWith('_AO')) && macros.some(m => m.endsWith('_DQ')))
})

test('I4 自定义模块可声明 I²C 总线，与 OLED 共用不报冲突', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306']], [[D('o', 'sda'), B('J3_5')], [D('o', 'scl'), B('J3_2')]])
  doc.devices.push({ uid: 'a', custom: { name: 'AHT20', pins: [{ id: 'p1', name: 'SDA', need: 'i2c', bus: 'i2c.sda' }, { id: 'p2', name: 'SCL', need: 'i2c', bus: 'i2c.scl' }], rail: '3V3' }, x: 0, y: 0 })
  doc.wires.push({ id: 'w9', a: D('a', 'p1'), b: B('J3_5') }, { id: 'w10', a: D('a', 'p2'), b: B('J3_2') })
  assert.deepEqual(conflicts(doc), [])
  const r = parseCanvas(exportCanvas(doc), BOARDS)
  assert.ok(r.ok)
  const bogus = JSON.parse(exportCanvas(doc))
  bogus.devices[1].custom.pins[0].bus = 'can.tx'
  assert.equal(parseCanvas(JSON.stringify(bogus), BOARDS).ok, false)
})

test('I5 自动分配避开调试串口脚', () => {
  const role = { id: 'a', name: 'A', need: 'input-pullup' as const, prefer: () => [1, 3, 27] }
  assert.equal(assign(devkit, { roles: [role] }, [])['a'], 27)
})

// ---------- 右键菜单：单设备操作 ----------
import { disconnectDevice } from '../src/canvas/model'
import { placeDevice } from '../src/canvas/layout'
import { deviceHeight } from '../src/canvas/layout'

test('只给指定设备自动连线：其它设备不动，已有连线不变', () => {
  const doc = makeDoc(devkit.id, [['o', 'ssd1306'], ['r', 'relay']], [])
  const out = autoWire(devkit, doc, [], new Set(['o']))
  assert.ok(out.wires.length > 0)
  assert.ok(out.wires.every(w => [w.a, w.b].every(e => e.kind !== 'device' || e.uid === 'o')))
  const manual = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')]])
  const z = autoWire(devkit, manual, [], new Set(['z']))
  assert.deepEqual(z.wires[0], manual.wires[0])
  assert.notEqual(signalGpio(buildNets(devkit, z), 'z', 'sig'), 26)
  assert.notEqual(signalGpio(buildNets(devkit, z), 'z', 'sig'), null)
})

test('disconnectDevice 只删除该设备的连线', () => {
  const doc = makeDoc(devkit.id, [['r', 'relay'], ['z', 'buzzer']], [[D('r', 'in'), B('J2_9')], [D('z', 'sig'), B('J2_8')], [D('r', 'VCC'), D('z', 'VCC')]])
  assert.deepEqual(disconnectDevice(doc, 'r').wires.map(w => w.id), ['w2'])
})

test('placeDevice 只移动该设备，且不与同侧设备重叠', () => {
  let doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['b', 'bme280'], ['m', 'mpu6050']], []), [])
  doc = arrange(devkit, doc)
  doc.devices = doc.devices.map(d => (d.uid === 'm' ? { ...d, x: -900, y: 500 } : d))
  const out = placeDevice(devkit, doc, 'm')
  const m = out.devices.find(d => d.uid === 'm')!
  assert.ok(m.x > 0, 'MPU6050 的 I²C 在右排，应移到右侧')
  for (const other of out.devices.filter(d => d.uid !== 'm')) {
    assert.deepEqual(other, doc.devices.find(d => d.uid === other.uid))
    const overlap = m.y < other.y + deviceHeight(other) && other.y < m.y + deviceHeight(m)
    assert.ok(!(other.x > 0 && overlap), `与 ${other.uid} 重叠`)
  }
})

// ---------- 整理布局：对齐到排针网格 ----------
import { boardPinPoints, devicePinY, snapY } from '../src/canvas/layout'
import { devicePins, deviceSpec } from '../src/canvas/model'

/** 设备脚与所接同侧排针在同一水平线上的连线数 */
function alignedWires(board: typeof devkit, doc: ReturnType<typeof arrange>) {
  const pts = boardPinPoints(board)
  let n = 0
  for (const w of doc.wires) {
    for (const [d, o] of [[w.a, w.b], [w.b, w.a]]) {
      if (d.kind !== 'device' || (o.kind !== 'board' && o.kind !== 'exp')) continue
      const dev = doc.devices.find(x => x.uid === d.uid)!
      const i = devicePins(deviceSpec(dev)).findIndex(p => p.pin === d.pin)
      if (dev.y + devicePinY(i) === pts.get(o.pinId)!.y) n++
    }
  }
  return n
}

test('整理布局：设备都落在排针网格上', () => {
  for (const board of BOARDS) {
    const doc = autoWire(board, makeDoc(board.id, [['o', 'ssd1306'], ['r', 'relay'], ['z', 'buzzer'], ['b', 'bme280']], []), [])
    for (const d of arrange(board, doc).devices) assert.equal(snapY(board, d.y), d.y, `${board.id} ${d.uid} 不在网格上`)
  }
})

test('整理布局：被挤下去的设备在剩下的位置里重新对齐', () => {
  // 蜂鸣器占了继电器的理想位置，继电器挤下去后改用 VIN 那根线对齐
  const doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['r', 'relay'], ['z', 'buzzer'], ['b', 'bme280']], []), [])
  const out = arrange(devkit, doc)
  assert.ok(alignedWires(devkit, out) >= out.devices.length, `对齐的连线太少：${alignedWires(devkit, out)}`)
})

test('整理布局：单个设备的信号脚与所接排针同一高度', () => {
  const doc = autoWire(devkit, makeDoc(devkit.id, [['r', 'relay']], []), [])
  const out = arrange(devkit, doc)
  const r = out.devices[0]
  const gpio = signalGpio(buildNets(devkit, out), 'r', 'in')!
  const pin = devkit.pins.find(p => p.gpio === gpio)!
  const i = devicePins(deviceSpec(r)).findIndex(p => p.pin === 'in')
  assert.equal(r.y + devicePinY(i), boardPinPoints(devkit).get(pin.id)!.y)
})

test('placeDevice 结果也在网格上', () => {
  let doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['m', 'mpu6050']], []), [])
  doc.devices = doc.devices.map(d => (d.uid === 'm' ? { ...d, x: -900, y: 517 } : d))
  const m = placeDevice(devkit, doc, 'm').devices.find(d => d.uid === 'm')!
  assert.equal(snapY(devkit, m.y), m.y)
})

// ---------- 高亮查看 ----------
import { deviceReach } from '../src/canvas/nets'

test('deviceReach：只含直接接在设备上的线，以及这些网络里的排针', () => {
  const doc = autoWire(devkit, makeDoc(devkit.id, [['o', 'ssd1306'], ['b', 'bme280'], ['r', 'relay']], []), [])
  const reach = deviceReach(devkit, doc, 'o')
  const touches = (id: string) => { const w = doc.wires.find(x => x.id === id)!; return [w.a, w.b].some(e => e.kind === 'device' && e.uid === 'o') }
  assert.ok(reach.wireIds.size > 0)
  assert.ok([...reach.wireIds].every(touches))
  assert.equal(reach.wireIds.size, doc.wires.filter(w => touches(w.id)).length)
  // OLED 的 SDA/SCL 排针在内，继电器的信号排针不在
  const pinKey = (gpio: number) => `b:${devkit.pins.find(p => p.gpio === gpio)!.id}`
  assert.ok(reach.ends.has(pinKey(21)) && reach.ends.has(pinKey(22)))
  assert.ok(!reach.ends.has(pinKey(signalGpio(buildNets(devkit, doc), 'r', 'in')!)))
  assert.ok([...reach.ends].every(k => !k.startsWith('d:')))
})
