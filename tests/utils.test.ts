import assert from 'node:assert/strict'
import test from 'node:test'
import { formatOhms, nearestInSeries, seriesValues, solveDivider } from '../src/utils/e24Resistors'
import { batteryLife, ledcMaxResolution, pulseWaveCoefficients, pwmInfo } from '../src/utils/electronics'
import { SampleRing } from '../src/utils/ringBuffer'
import { decodeBands, decodeSmd, encodeBands } from '../src/utils/resistorCodes'
import { parseHex, parseLine, toHex } from '../src/utils/serialParser'

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`)

test('串口解析：键值对 / CSV / JSON / 日志行', () => {
  assert.deepEqual(parseLine('temp:26.5, bat:4.12, pwm:128'), { format: 'kv', values: [['temp', 26.5], ['bat', 4.12], ['pwm', 128]] })
  assert.deepEqual(parseLine('rssi=-61 snr = 7.5'), { format: 'kv', values: [['rssi', -61], ['snr', 7.5]] })
  assert.deepEqual(parseLine('26.5, 4.12, 128\r'), { format: 'csv', values: [['CH1', 26.5], ['CH2', 4.12], ['CH3', 128]] })
  assert.deepEqual(parseLine('1 -2.5e3\t3'), { format: 'csv', values: [['CH1', 1], ['CH2', -2500], ['CH3', 3]] })
  assert.deepEqual(parseLine('{"ax":0.12,"ay":-0.05,"name":"imu","g":{"z":9.8},"ok":true}'), { format: 'json', values: [['ax', 0.12], ['ay', -0.05], ['g.z', 9.8], ['ok', 1]] })
  assert.equal(parseLine('I (1234) app: tick 12'), null)
  assert.equal(parseLine('[  1234][I][main.cpp:12] boot'), null)
  assert.equal(parseLine('rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)'), null)
  assert.equal(parseLine(''), null)
})

test('HEX 收发转换', () => {
  assert.deepEqual(parseHex('AA 55 0x01 f'), Uint8Array.from([0xaa, 0x55, 0x01, 0x0f]))
  assert.equal(parseHex('zz'), null)
  assert.equal(toHex(Uint8Array.from([0, 15, 255])), '00 0F FF')
})

test('环形缓冲：容量回绕、缺失通道为 null、CSV 导出', () => {
  const r = new SampleRing(3)
  r.push(0, [['a', 1]])
  r.push(10, [['a', 2], ['b', 20]])
  r.push(20, [['b', 30]])
  r.push(30, [['a', 4]])
  const s = r.snapshot()
  assert.deepEqual(s.t, [10, 20, 30])
  assert.deepEqual(r.names, ['a', 'b'])
  assert.deepEqual(s.series, [[2, null, 4], [20, 30, null]])
  assert.equal(r.latest('b'), 30)
  assert.equal(r.toCSV(10), 'time_ms,a,b\n0.0,2,20\n10.0,,30\n20.0,4,')
  r.clear()
  assert.equal(r.snapshot().t.length, 0)
})

test('E24/E96 系列与格式化', () => {
  assert.equal(seriesValues('E24', 1e3, 9.99e3).length, 24)
  assert.equal(seriesValues('E96', 100, 999).length, 96)
  assert.equal(nearestInSeries(4600, 'E24'), 4700)
  assert.equal(formatOhms(4700), '4.7 kΩ')
  assert.equal(formatOhms(1e6), '1 MΩ')
  assert.equal(formatOhms(0.47), '0.47 Ω')
})

test('ADC 分压：锂电 4.2 V → 2.45 V 量程', () => {
  const opts = solveDivider({ vinMin: 3, vinMax: 4.2, vref: 2.45, maxLeakUa: 10, series: 'E24' })
  assert.ok(opts.length > 0)
  for (const o of opts) {
    assert.ok(o.vadcMax <= 2.45 * 0.95 + 1e-12)
    assert.ok(o.leakUa <= 10 + 1e-9)
  }
  // 首选兼顾利用率与阻抗：利用率 > 90%，且不推荐 MΩ 级
  assert.ok(opts[0].utilization > 0.9)
  assert.ok(opts[0].r1 + opts[0].r2 < 1e6, `${opts[0].r1} + ${opts[0].r2}`)
})

test('电池续航：深睡周期唤醒', () => {
  const r = batteryLife({ capacityMah: 2000, usablePct: 100, regulator: 'ldo', ldoQuiescentUa: 0, dcdcEfficiencyPct: 90, vbat: 3.7, vout: 3.3, activeMa: 120, activeS: 6, sleepUa: 10, periodMin: 1 })
  // 平均 = (120×6 + 0.01×54) / 60 = 12.009 mA
  close(r.loadAvgMa, 12.009)
  close(r.hours, 2000 / 12.009)
  close(r.share.active + r.share.sleep + r.share.regulator, 1)
  const ldo = batteryLife({ capacityMah: 2000, usablePct: 100, regulator: 'ldo', ldoQuiescentUa: 5000, dcdcEfficiencyPct: 90, vbat: 3.7, vout: 3.3, activeMa: 0, activeS: 0, sleepUa: 10, periodMin: 10 })
  // AMS1117 的 5 mA 静态电流远大于 10 µA 深睡
  assert.ok(ldo.share.regulator > 0.99)
  const dcdc = batteryLife({ capacityMah: 1000, usablePct: 100, regulator: 'dcdc', ldoQuiescentUa: 0, dcdcEfficiencyPct: 90, vbat: 3.7, vout: 3.3, activeMa: 100, activeS: 60, sleepUa: 0, periodMin: 1 })
  close(dcdc.batteryAvgMa, 100 * 3.3 / (3.7 * 0.9))
  close(dcdc.share.active, 1)
})

test('LEDC 分辨率与 PWM 量化', () => {
  assert.equal(ledcMaxResolution(5000, 20), 13)
  assert.equal(ledcMaxResolution(1000, 20), 16)
  assert.equal(ledcMaxResolution(50, 20), 20)
  assert.equal(ledcMaxResolution(50, 14), 14)
  assert.equal(ledcMaxResolution(20000, 14), 11)
  const p = pwmInfo(1000, 25, 14)
  close(p.periodUs, 1000)
  close(p.highUs, 250)
  assert.equal(p.bits, 14)
  assert.equal(p.dutyValue, 4096)
  const c = pulseWaveCoefficients(50, 4)
  close(c.real[2], 0, 1e-7)
  close(c.real[1], 2 / Math.PI, 1e-6)
})

test('贴片丝印解码', () => {
  const ok = (code: string, ohms: number, kind: string) => {
    const r = decodeSmd(code)
    assert.ok(r.ok, `${code} 解码失败`)
    if (r.ok) { assert.equal(r.ohms, ohms, code); assert.equal(r.kind, kind) }
  }
  ok('103', 10000, '3-digit')
  ok('470', 47, '3-digit')
  ok('4992', 49900, '4-digit')
  ok('4R7', 4.7, 'R-notation')
  ok('R10', 0.1, 'R-notation')
  ok('2k2', 2200, 'R-notation')
  ok('01C', 10000, 'EIA-96')
  ok('68X', 49.9, 'EIA-96')
  ok('000', 0, 'jumper')
  assert.equal(decodeSmd('97A').ok, false)
  assert.equal(decodeSmd('hello').ok, false)
})

test('色环编解码', () => {
  assert.deepEqual(decodeBands(['brown', 'black', 'orange', 'gold']), { ok: true, ohms: 10000, tolerance: '±5%' })
  assert.deepEqual(decodeBands(['yellow', 'violet', 'black', 'brown', 'brown']), { ok: true, ohms: 4700, tolerance: '±1%' })
  assert.deepEqual(decodeBands(['yellow', 'violet', 'gold', 'gold']), { ok: true, ohms: 4.7, tolerance: '±5%' })
  assert.equal(decodeBands(['gold', 'black', 'red', 'gold']).ok, false)
  assert.deepEqual(encodeBands(4700, 4), ['yellow', 'violet', 'red', 'gold'])
  assert.deepEqual(encodeBands(49900, 5), ['yellow', 'white', 'white', 'red', 'brown'])
  assert.deepEqual(encodeBands(0.47, 4), ['yellow', 'violet', 'silver', 'gold'])
  assert.equal(encodeBands(49900, 4), null)
})

test('阻值编码为贴片丝印', async () => {
  const { encodeSmd } = await import('../src/utils/resistorCodes')
  assert.deepEqual(encodeSmd(4700).map(c => c.code), ['472', '4701'])
  assert.deepEqual(encodeSmd(49900).map(c => c.code), ['4992', '68C'])
  assert.deepEqual(encodeSmd(4.7).map(c => c.code), ['4R7'])
  assert.deepEqual(encodeSmd(0.1).map(c => c.code), ['R10', '01Z'])
  assert.deepEqual(encodeSmd(0).map(c => c.code), ['000'])
})
