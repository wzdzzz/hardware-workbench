import assert from 'node:assert/strict'
import test from 'node:test'
import { BOARDS } from '../src/data/boards'
import { recipeById } from '../src/data/peripherals'
import { mergeSketch, singleSketch } from '../src/canvas/sketch'

const devkit = BOARDS[0]
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length

test('合并两个 I²C 设备：Wire.begin 只出现一次，include 去重', () => {
  const code = mergeSketch(devkit, [
    { recipe: recipeById('ssd1306'), pins: { sda: 21, scl: 22 }, index: 1 },
    { recipe: recipeById('bme280'), pins: { sda: 21, scl: 22 }, index: 1 },
  ])
  assert.equal(count(code, /Wire\.begin/g), 1)
  assert.equal(count(code, /#include <Wire\.h>/g), 1)
  assert.match(code, /#define I2C_SDA 21/)
  assert.equal(count(code, /Serial\.begin/g), 1)
})

test('SPI 设备共享总线：SPI.begin 一次；没有 MISO 的设备时 MISO 写 -1', () => {
  const tft = { recipe: recipeById('st7789'), pins: { mosi: 23, sck: 18, cs: 27, dc: 16, rst: 17, bl: 32 }, index: 1 }
  assert.match(mergeSketch(devkit, [tft]), /SPI\.begin\(SPI_SCK, -1, SPI_MOSI\)/)
  const both = mergeSketch(devkit, [tft, { recipe: recipeById('microsd'), pins: { mosi: 23, miso: 19, sck: 18, cs: 5 }, index: 1 }])
  assert.match(both, /#define SPI_MISO 19/)
  assert.match(both, /SPI\.begin\(SPI_SCK, SPI_MISO, SPI_MOSI\)/)
  assert.equal(count(both, /SPI\.begin/g), 1)
})

test('同类第 2 个实例只生成 TODO', () => {
  const ds = recipeById('ds18b20')
  const code = mergeSketch(devkit, [{ recipe: ds, pins: { data: 4 }, index: 1 }, { recipe: ds, pins: { data: 13 }, index: 2 }])
  assert.match(code, /#define DS18B20_2_DATA 13/)
  assert.match(code, /\/\/ TODO/)
  assert.equal(count(code, /OneWire oneWire\(/g), 1)
})

test('loop 按 every 非阻塞调度', () => {
  const r = recipeById('bme280')
  const every = r.sketch({ sda: 21, scl: 22 }).every
  assert.ok(every && every > 0)
  assert.match(singleSketch(devkit, r, { sda: 21, scl: 22 }), new RegExp(`millis\\(\\) - t_bme280 >= ${every}`))
})

test('单设备代码的关键行', () => {
  assert.match(singleSketch(devkit, recipeById('tp4056'), { adc: 34 }), /#define BAT_ADC_PIN 34/)
  assert.match(singleSketch(devkit, recipeById('ssd1306'), { sda: 21, scl: 22 }), /display\.begin\(SSD1306_SWITCHCAPVCC, 0x3C\)/)
})
