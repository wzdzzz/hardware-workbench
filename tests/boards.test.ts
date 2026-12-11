import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS, canOutput, hazards, matchesFilter, matchesQuery, pinByGpio } from '../src/data/boards'
import { assignPins, checkAssignment, RECIPES } from '../src/data/peripherals'
import { singleSketch } from '../src/canvas/sketch'

for (const board of BOARDS) {
  test(`${board.id}: 引脚 id 与 GPIO 不重复，两侧排针数与布局一致`, () => {
    const ids = board.pins.map(p => p.id)
    assert.equal(new Set(ids).size, ids.length)
    const gpios = board.pins.flatMap(p => (p.gpio === undefined ? [] : [p.gpio]))
    assert.equal(new Set(gpios).size, gpios.length)
    assert.equal(board.pins.filter(p => p.side === 'left').length, board.layout.rows)
    assert.equal(board.pins.filter(p => p.side === 'right').length, board.layout.rows)
  })

  test(`${board.id}: 规格里的可用 GPIO / ADC 数与引脚数据一致`, () => {
    const usable = board.pins.filter(p => p.gpio !== undefined && !p.warnings.some(w => w.type === 'FLASH_OCCUPIED' || w.type === 'PSRAM_OCCUPIED'))
    assert.equal(usable.length, board.specs.usableGpioCount)
    assert.equal(board.pins.filter(p => p.functions.adc).length, board.specs.adcChannels)
  })

  test(`${board.id}: 默认 I²C/SPI/LED 引脚都在排针上且可输出`, () => {
    const d = board.defaults
    for (const g of [d.i2c.sda, d.i2c.scl, d.spi.mosi, d.spi.sck, d.spi.cs, ...(d.led ? [d.led.gpio] : [])]) {
      const pin = pinByGpio(board, g)
      assert.ok(pin, `GPIO${g} 不在排针上`)
      assert.ok(canOutput(pin), `GPIO${g} 不能输出`)
    }
  })

  test(`${board.id}: 每个外设配方的默认分配都可用`, () => {
    for (const recipe of RECIPES) {
      const pins = assignPins(board, recipe, [])
      const errors = checkAssignment(board, recipe, pins).filter(i => i.level === 'danger')
      assert.deepEqual(errors, [], `${recipe.id}: ${JSON.stringify(errors)}`)
    }
  })
}

test('ESP32 DevKit V1 关键引脚数据', () => {
  const b = BOARDS.find(x => x.id === 'esp32-devkit-v1')!
  assert.equal(b.specs.usableGpioCount, 25)
  for (const g of [34, 35, 36, 39]) assert.ok(!canOutput(pinByGpio(b, g)!), `GPIO${g} 应为仅输入`)
  assert.ok(pinByGpio(b, 12)!.warnings.some(w => w.type === 'STRAPPING'))
  assert.ok(pinByGpio(b, 25)!.functions.dac)
  // 右排从天线端起第一脚是 GPIO23，最后是 3V3
  const right = b.pins.filter(p => p.side === 'right')
  assert.equal(right[0].gpio, 23)
  assert.equal(right.at(-1)!.label, '3V3')
})

test('ESP32-S3 N16R8 的 PSRAM 脚被标为占用', () => {
  const b = BOARDS.find(x => x.id === 'esp32-s3-n16r8')!
  for (const g of [35, 36, 37]) {
    const pin = pinByGpio(b, g)!
    assert.ok(pin.warnings.some(w => w.type === 'PSRAM_OCCUPIED'))
    assert.ok(!canOutput(pin))
  }
})

test('筛选与搜索', () => {
  const b = BOARDS[0]
  assert.ok(b.pins.filter(p => matchesFilter(p, 'hazard')).every(p => hazards(p).length > 0))
  assert.ok(b.pins.filter(p => matchesFilter(p, 'analog')).every(p => p.functions.adc || p.functions.dac))
  assert.deepEqual(b.pins.filter(p => matchesQuery(p, '21')).map(p => p.gpio), [21])
  assert.ok(b.pins.filter(p => matchesQuery(p, 'sda')).some(p => p.gpio === 21))
  assert.ok(b.pins.filter(p => matchesQuery(p, 'dac')).length === 2)
})

test('暂存引脚优先填入外设角色，不合适的被跳过', () => {
  const b = BOARDS[0]
  const tp = RECIPES.find(r => r.id === 'tp4056')!
  // GPIO23 没有 ADC，应跳过；GPIO32 有 ADC1
  assert.deepEqual(assignPins(b, tp, [23, 32]), { adc: 32 })
  const oled = RECIPES.find(r => r.id === 'ssd1306')!
  // 仅输入的 GPIO34 不能当 SDA
  assert.deepEqual(assignPins(b, oled, [34, 18, 19]), { sda: 18, scl: 19 })
  const issues = checkAssignment(b, oled, { sda: 34, scl: 34 })
  assert.ok(issues.some(i => i.level === 'danger' && i.text.includes('同一个引脚')))
  assert.ok(issues.some(i => i.level === 'danger' && i.text.includes('不能输出')))
})

test('每个外设配方：角色 id 唯一，生成的代码包含分配到的引脚且没有 undefined', () => {
  for (const recipe of RECIPES) {
    const ids = recipe.roles.map(r => r.id)
    assert.equal(new Set(ids).size, ids.length, recipe.id)
    for (const board of BOARDS) {
      const pins = assignPins(board, recipe, [])
      assert.equal(new Set(Object.values(pins)).size, recipe.roles.length, `${recipe.id}@${board.id} 引脚重复`)
      const code = singleSketch(board, recipe, pins)
      assert.ok(!code.includes('undefined') && !code.includes('NaN'), `${recipe.id}@${board.id}`)
      for (const g of Object.values(pins)) assert.match(code, new RegExp(`\\b${g}\\b`), `${recipe.id}@${board.id} 缺少 GPIO${g}`)
    }
  }
})

test('角色类型：仅输入脚可做 ECHO，不能做按键；继电器避开启动脚', () => {
  const b = BOARDS[0]
  const hc = RECIPES.find(r => r.id === 'hcsr04')!
  assert.deepEqual(checkAssignment(b, hc, { trig: 16, echo: 34 }).filter(i => i.level === 'danger'), [])
  const btn = RECIPES.find(r => r.id === 'button')!
  assert.ok(checkAssignment(b, btn, { btn: 34 }).some(i => i.level === 'danger' && i.text.includes('上拉')))
  const relay = RECIPES.find(r => r.id === 'relay')!
  assert.ok(checkAssignment(b, relay, { in: 12 }).some(i => i.level === 'danger' && i.text.includes('误动作')))
  assert.ok(checkAssignment(b, relay, { in: 14 }).some(i => i.level === 'danger'))
  // 默认分配不会落到启动脚 / 上电抖动脚
  const tb = RECIPES.find(r => r.id === 'tb6612')!
  for (const board of BOARDS) {
    const pins = assignPins(board, tb, [])
    for (const g of Object.values(pins)) {
      const pin = pinByGpio(board, g)!
      assert.ok(!pin.warnings.some(w => ['STRAPPING', 'BOOT_GLITCH', 'CONSOLE_UART'].includes(w.type)), `${board.id} GPIO${g}`)
    }
  }
})

test('C3 的 I²C 使用板卡默认 8/9', () => {
  const c3 = BOARDS.find(x => x.id === 'esp32-c3-supermini')!
  assert.deepEqual(assignPins(c3, RECIPES.find(r => r.id === 'bme280')!, []), { sda: 8, scl: 9 })
})

test('非默认 SPI 引脚给出提示', () => {
  const b = BOARDS[0]
  const sd = RECIPES.find(r => r.id === 'microsd')!
  assert.ok(checkAssignment(b, sd, { mosi: 13, miso: 19, sck: 18, cs: 27 }).some(i => i.level === 'info' && i.text.includes('SPI')))
  assert.ok(!checkAssignment(b, sd, { mosi: 23, miso: 19, sck: 18, cs: 27 }).some(i => i.text.includes('默认 SPI')))
})
