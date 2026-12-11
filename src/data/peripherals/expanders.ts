import { busPrefer, hex, type ChipKind, type Recipe, type SketchParts } from './types'

const i2cRoles = () => [
  { id: 'sda', name: 'SDA', need: 'i2c' as const, bus: 'i2c.sda' as const, prefer: busPrefer.sda },
  { id: 'scl', name: 'SCL', need: 'i2c' as const, bus: 'i2c.scl' as const, prefer: busPrefer.scl },
]

/** A0–A2 三位地址脚的 8 种组合（基址 + 0…7） */
const addrRange = (base: number) => Array.from({ length: 8 }, (_, i) => base + i)
const addrPins = (high: string, dflt: string) => Array.from({ length: 8 }, (_, i) => {
  const set = ['A0', 'A1', 'A2'].filter((_, b) => i & (1 << b))
  return set.length ? `${set.join('、')} ${high}` : dflt
})

/** 扩展芯片对象的声明与初始化；obj 为变量名（pcf、pcf2…），servo 为 true 时 PCA9685 用 50 Hz */
export function chipParts(kind: ChipKind, obj: string, addr: number, servo = false): SketchParts {
  const a = hex(addr)
  if (kind === 'pcf8574') {
    return {
      includes: ['<Adafruit_PCF8574.h>'],
      defines: [],
      globals: `Adafruit_PCF8574 ${obj};`,
      // 库的写缓存初值是 0，第一次写某个口会把其它口一起拉低：先整体写回高电平（上电状态）
      setup: `if (!${obj}.begin(${a}, &Wire)) Serial.println("PCF8574 not found at ${a}");\n${obj}.digitalWriteByte(0xFF);   // 所有口回到高电平，低电平触发的继电器保持断开`,
      loop: '',
    }
  }
  if (kind === 'mcp23017') {
    return { includes: ['<Adafruit_MCP23X17.h>'], defines: [], globals: `Adafruit_MCP23X17 ${obj};`, setup: `if (!${obj}.begin_I2C(${a}, &Wire)) Serial.println("MCP23017 not found at ${a}");`, loop: '' }
  }
  return {
    includes: ['<Adafruit_PWMServoDriver.h>'],
    defines: [],
    globals: `Adafruit_PWMServoDriver ${obj}(${a}, Wire);\nvoid ${obj}Digital(uint8_t ch, bool high) { ${obj}.setPWM(ch, high ? 4096 : 0, high ? 0 : 4096); }   // 当开关量用：全开 / 全关`,
    setup: `${obj}.begin();
${obj}.setOscillatorFrequency(27000000);
${obj}.setPWMFreq(${servo ? 50 : 1000});   // ${servo ? '有舵机：50 Hz，所有通道共用' : '调光 / 调速 1 kHz；接舵机要改成 50'}`,
    loop: '',
  }
}

/** 单个外设页的示例：在第 0 个扩展口上闪烁 / 渐变 */
const demo = (kind: ChipKind, obj: string) => (_pins: Record<string, number>, addr?: number): SketchParts => {
  const base = chipParts(kind, obj, addr ?? (kind === 'pca9685' ? 0x40 : 0x20))
  if (kind === 'pca9685') {
    return { ...base, loop: `static uint16_t duty = 0;\nduty = (duty + 256) % 4096;\n${obj}.setPWM(0, 0, duty);   // 通道 0 渐亮`, every: 50 }
  }
  return {
    ...base,
    // PCF8574 没有方向寄存器，直接写电平；MCP23017 要先设成输出
    setup: kind === 'mcp23017' ? `${base.setup}\n${obj}.pinMode(0, OUTPUT);` : base.setup,
    loop: `static bool on = false;\non = !on;\n${obj}.digitalWrite(0, on ? LOW : HIGH);   // ${kind === 'pcf8574' ? 'P0' : 'A0'} 闪烁`,
    every: 500,
  }
}

export const EXPANDERS: Recipe[] = [
  {
    id: 'pcf8574',
    group: 'expander',
    name: 'PCF8574 IO 扩展',
    part: '8 路准双向 IO · I²C',
    desc: 'I²C 转 8 路开关量，适合继电器、按键、指示灯。只能做开关量，不能 PWM、不能读模拟量。',
    keywords: 'pcf8574 io 扩展 引脚不够 扩展板 gpio',
    prefix: 'PCF8574',
    libs: ['Adafruit PCF8574'],
    roles: i2cRoles(),
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    i2cAddr: addrRange(0x20),
    addrHow: addrPins('接 VCC', 'A0–A2 跳帽都接 GND（默认）'),
    currentMa: 1,
    parts: ['模块自带 I²C 上拉，接 3.3 V 时信号电平和 ESP32 一致'],
    notes: () => [
      '扩展口是准双向口：输出低电平能灌 25 mA，输出高电平只有约 100 µA 弱上拉。低电平触发的继电器模块没问题，LED 要接成 VCC→电阻→LED→P 口（写 LOW 点亮）。',
      '上电时所有口为高电平，低电平触发的继电器不会误吸合。',
      'A0–A2 跳帽决定地址 0x20–0x27；芯片丝印是 PCF8574A 的话地址是 0x38–0x3F。',
    ],
    sketch: demo('pcf8574', 'pcf'),
    chip: { kind: 'pcf8574', ports: ['P0', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'], obj: 'pcf' },
  },
  {
    id: 'mcp23017',
    group: 'expander',
    name: 'MCP23017 IO 扩展',
    part: '16 路 IO · I²C',
    desc: 'I²C 转 16 路 IO，每路可设推挽输出或带上拉的输入，比 PCF8574 驱动能力强。',
    keywords: 'mcp23017 mcp23s17 io 扩展 引脚不够 gpio',
    prefix: 'MCP23017',
    libs: ['Adafruit MCP23017 Arduino Library'],
    roles: i2cRoles(),
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    i2cAddr: addrRange(0x20),
    addrHow: addrPins('接 VCC', 'A0–A2 都接 GND（默认）'),
    currentMa: 1,
    parts: ['RESET 脚必须接高电平：多数模块已上拉，裸芯片要直接接 VCC'],
    notes: () => [
      '每个口可设输入（内部 100 kΩ 上拉）或推挽输出，单口最大 25 mA。',
      'Adafruit 库里 A0–A7 是 0–7，B0–B7 是 8–15。',
      'RESET 悬空时芯片会时好时坏，先查这个脚。',
    ],
    sketch: demo('mcp23017', 'mcp'),
    chip: { kind: 'mcp23017', ports: [...Array.from({ length: 8 }, (_, i) => `A${i}`), ...Array.from({ length: 8 }, (_, i) => `B${i}`)], obj: 'mcp' },
  },
  {
    id: 'pca9685',
    group: 'expander',
    name: 'PCA9685 PWM 扩展',
    part: '16 路 12 位 PWM · I²C',
    desc: '一次带 16 个舵机或 16 路调光 / 调速，所有通道共用一个频率。只能输出，不能读输入。',
    keywords: 'pca9685 pwm 舵机 servo 调光 扩展',
    prefix: 'PCA9685',
    libs: ['Adafruit PWM Servo Driver Library'],
    roles: i2cRoles(),
    supply: [{ pin: 'VCC', rail: 'either' }, { pin: 'V+', rail: 'ext', note: '舵机 / LED 电源 5–6 V，接蓝色端子' }],
    grounds: ['GND'],
    i2cAddr: addrRange(0x40),
    addrHow: addrPins('焊盘短接', 'A0–A5 焊盘都不焊（默认）'),
    currentMa: 10,
    parts: ['V+ 端子并 470–1000 µF 电解电容，舵机多时电源要 5 V / 每个舵机 1 A 起'],
    notes: () => [
      '所有通道共用一个频率：舵机 50 Hz，LED 调光可用 1 kHz，混用时只能二选一。',
      '舵机电源接 V+ 端子，不要从开发板取电；GND 必须和开发板共地。',
      '芯片还会响应 0x70 的广播地址，同一总线别放 0x70 的设备（例如 TCA9548A 的默认地址）。',
    ],
    sketch: demo('pca9685', 'pwm'),
    chip: { kind: 'pca9685', ports: Array.from({ length: 16 }, (_, i) => `PWM${i}`), obj: 'pwm' },
  },
]
