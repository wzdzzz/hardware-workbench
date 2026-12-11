import { canOutput, hazards, pinByGpio, WARNING_META, type BoardSpec, type PinDefinition } from '../boards'
import type { ChipFamily } from '../boards/schema'

/** 信号对引脚的要求 */
export type RoleNeed = 'output' | 'input' | 'input-pullup' | 'adc' | 'i2c'

/** 可与其它外设共用的总线信号（供“项目组合”合并引脚） */
export type BusSignal = 'i2c.sda' | 'i2c.scl' | 'spi.mosi' | 'spi.miso' | 'spi.sck'

export interface Role {
  id: string
  name: string
  need: RoleNeed
  /** 候选 GPIO，按优先级排列；都不可用时自动从板上找空闲引脚 */
  prefer: (board: BoardSpec) => number[]
  bus?: BusSignal
  /** 上电抖动会造成误动作（继电器、电机），启动脚/上电抖动脚升级为高危 */
  critical?: boolean
  /**
   * 能否接到 IO 扩展芯片的扩展口（白名单，不标记就必须直连 GPIO）：
   * io 开关量，任何扩展芯片（PCA9685 只能输出）；pwm 占空比、servo 舵机脉冲，只能接 PCA9685
   */
  expander?: 'io' | 'pwm' | 'servo'
}

export type ChipKind = 'pcf8574' | 'mcp23017' | 'pca9685'

export type RecipeGroup = 'display' | 'sensor' | 'actuator' | 'comm' | 'io' | 'expander'

export const GROUPS: { id: RecipeGroup; name: string }[] = [
  { id: 'display', name: '显示' },
  { id: 'sensor', name: '传感器' },
  { id: 'actuator', name: '执行器' },
  { id: 'comm', name: '通信 / 存储 / 音频' },
  { id: 'io', name: '输入 / 电源' },
  { id: 'expander', name: 'IO 扩展' },
]

/** 供电需求：3V3 / 5V 只能接对应电源轨，either 两者皆可，ext 为外部电源（不检查） */
export type Rail = '3V3' | '5V' | 'either' | 'ext'

/**
 * 可合并的代码片段。setup / loop 为不缩进的语句；
 * defines 为 [宏名, 角色 id]，总线信号不放进来（合并时统一生成 I2C_SDA、SPI_MOSI 等）。
 */
export interface SketchParts {
  includes: string[]
  defines: [string, string][]
  globals: string
  setup: string
  loop: string
  /** loop 的调度间隔（ms），不设则每轮 loop 都执行 */
  every?: number
}

export interface Recipe {
  id: string
  group: RecipeGroup
  name: string
  part: string
  desc: string
  keywords?: string
  /** 宏前缀，同类第 2 个起的实例用 <prefix>_<n>_<角色> */
  prefix: string
  /** Arduino 库管理器里要装的库，空数组表示只用核心库 */
  libs: string[]
  roles: Role[]
  /** source：这是电源输出（如锂电模块的 OUT+），给开发板供电 */
  supply: { pin: string; rail: Rail; note?: string; source?: boolean }[]
  grounds: string[]
  i2cAddr?: number[]
  /** 与 i2cAddr 一一对应：怎样把模块设成这个地址 */
  addrHow?: string[]
  /** IO 扩展芯片：扩展口（按代码里的编号顺序）与代码对象基名 */
  chip?: { kind: ChipKind; ports: string[]; obj: string }
  /** 典型工作电流（mA），用于估算 3.3 V 轨负载 */
  currentMa?: number
  parts: string[]
  notes: (board: BoardSpec) => string[]
  /** addr：I²C 设备的地址，不传时用 i2cAddr[0] */
  sketch: (pins: Record<string, number>, addr?: number) => SketchParts
}

export const NEED_LABEL: Record<RoleNeed, string> = {
  output: '可输出 IO',
  input: '任意输入',
  'input-pullup': '需内部上拉',
  adc: '需要 ADC',
  i2c: '任意可输出 IO',
}

/** I²C 地址写成 0x3C 形式 */
export const hex = (n: number) => `0x${n.toString(16).toUpperCase().padStart(2, '0')}`

/** 板上 5 V 引脚的丝印 */
export const fivePin = (b: BoardSpec) => (b.pins.some(p => p.label === 'VIN') ? 'VIN' : '5V')

/** 单设备接线图的固定连线：[外设脚, 开发板脚] */
export function supplyRows(board: BoardSpec, recipe: Recipe): [string, string][] {
  const rail = (r: Rail, note?: string) => (r === '5V' ? fivePin(board) : r === 'ext' ? note ?? '外部电源' : '3V3')
  return [...recipe.supply.map(s => [s.pin, rail(s.rail, s.note)] as [string, string]), ...recipe.grounds.map(g => [g, 'GND'] as [string, string])]
}

/** 按芯片家族给候选引脚 */
export const byFamily = (map: Record<ChipFamily, number[]>) => (b: BoardSpec) => map[b.family]

export const busPrefer = {
  sda: (b: BoardSpec) => [b.defaults.i2c.sda],
  scl: (b: BoardSpec) => [b.defaults.i2c.scl],
  mosi: (b: BoardSpec) => [b.defaults.spi.mosi],
  miso: (b: BoardSpec) => [b.defaults.spi.miso],
  sck: (b: BoardSpec) => [b.defaults.spi.sck],
  cs: (b: BoardSpec) => [b.defaults.spi.cs],
  uartRx: (b: BoardSpec) => [b.defaults.uart?.rx ?? b.defaults.spi.miso],
  uartTx: (b: BoardSpec) => [b.defaults.uart?.tx ?? b.defaults.spi.mosi],
}

export function suitable(pin: PinDefinition, need: RoleNeed): boolean {
  if (pin.gpio === undefined) return false
  if (pin.warnings.some(w => w.type === 'PSRAM_OCCUPIED' || w.type === 'FLASH_OCCUPIED')) return false
  switch (need) {
    case 'adc': return !!pin.functions.adc
    case 'input': return true
    case 'input-pullup': return pin.electrical.pullupSupported
    default: return canOutput(pin)
  }
}

const UPGRADE_FOR_CRITICAL = new Set(['STRAPPING', 'BOOT_GLITCH', 'CONSOLE_UART'])

export const busDefault = (board: BoardSpec, bus: BusSignal) => {
  const [kind, sig] = bus.split('.') as ['i2c' | 'spi', string]
  return (board.defaults[kind] as Record<string, number>)[sig]
}

/**
 * 该引脚对这个角色的接线陷阱（没有则为 null）。
 * 板卡规定的默认总线引脚不算陷阱（如 C3 的 I²C 8/9 本身是启动脚，但上拉正好满足启动电平）。
 */
export function trapFor(board: BoardSpec, pin: PinDefinition, role: Role): PinDefinition['warnings'][number] | null {
  if (role.bus && pin.gpio === busDefault(board, role.bus)) return null
  const relevant = hazards(pin).filter(w => !(w.type === 'ADC2_WIFI_CONFLICT' && role.need !== 'adc') && !(w.type === 'INPUT_ONLY' && (role.need === 'adc' || role.need === 'input')))
  if (relevant.length) return relevant[0]
  // 生成的代码都用 Serial 打印调试信息，调试串口脚一律不自动分配
  const uart = pin.warnings.find(w => w.type === 'CONSOLE_UART')
  if (uart) return uart
  return role.critical ? pin.warnings.find(w => UPGRADE_FOR_CRITICAL.has(w.type)) ?? null : null
}

const clean = (board: BoardSpec, pin: PinDefinition, role: Role) => !trapFor(board, pin, role)

/**
 * 依次填充角色：手动指定 > 暂存栏中合适的引脚 > 候选列表中干净的引脚 > 板上任意干净的空闲引脚 > 第一个候选。
 * taken 为已被其它设备占用的 GPIO，分配时跳过。
 */
export function assignPins(board: BoardSpec, recipe: Pick<Recipe, 'roles'>, pinnedGpios: number[], overrides: Record<string, number> = {}, taken: Set<number> = new Set()): Record<string, number> {
  const used = new Set<number>(taken)
  const result: Record<string, number> = {}
  for (const role of recipe.roles) {
    if (overrides[role.id] !== undefined) { result[role.id] = overrides[role.id]; used.add(overrides[role.id]) }
  }
  const pool = pinnedGpios.filter(g => !used.has(g))
  const ok = (g: number, role: Role, needClean: boolean) => {
    if (used.has(g)) return false
    const p = pinByGpio(board, g)
    return !!p && suitable(p, role.need) && (!needClean || clean(board, p, role))
  }
  for (const role of recipe.roles) {
    if (result[role.id] !== undefined) continue
    const idx = pool.findIndex(g => ok(g, role, false))
    let gpio: number | undefined
    if (idx >= 0) gpio = pool.splice(idx, 1)[0]
    gpio ??= role.prefer(board).find(g => ok(g, role, true))
    gpio ??= board.pins.find(p => p.gpio !== undefined && ok(p.gpio, role, true))?.gpio
    // 没有干净的脚时，退而求其次用空闲但有陷阱的脚（检查会提示）
    gpio ??= role.prefer(board).find(g => ok(g, role, false))
    gpio ??= board.pins.find(p => p.gpio !== undefined && ok(p.gpio, role, false))?.gpio
    gpio ??= role.prefer(board)[0]
    result[role.id] = gpio
    used.add(gpio)
  }
  return result
}

export type Issue = { level: 'danger' | 'caution' | 'info'; text: string }

export const NEED_FAIL: Record<RoleNeed, string> = {
  output: '不能输出',
  i2c: '不能输出',
  input: '不能使用',
  'input-pullup': '没有内部上拉，需外接上拉电阻',
  adc: '没有 ADC 功能',
}

/** 单个信号接到某 GPIO 时的问题（不含跨信号的重复占用） */
export function checkRole(board: BoardSpec, role: Role, gpio: number): Issue[] {
  const issues: Issue[] = []
  const pin = pinByGpio(board, gpio)
  if (!pin) return [{ level: 'danger', text: `${role.name}：GPIO${gpio} 没有引到这块板子的排针上` }]
  if (!suitable(pin, role.need)) issues.push({ level: 'danger', text: `${role.name}：GPIO${gpio} ${NEED_FAIL[role.need]}` })
  for (const w of pin.warnings) {
    if (role.need !== 'adc' && w.type === 'ADC2_WIFI_CONFLICT') continue
    if ((role.need === 'adc' || role.need === 'input') && w.type === 'INPUT_ONLY') continue
    if (role.need === 'input-pullup' && w.type === 'INPUT_ONLY') continue // 已由 NEED_FAIL 报过
    const level = role.critical && UPGRADE_FOR_CRITICAL.has(w.type) ? 'danger' : w.type === 'CONSOLE_UART' ? 'caution' : WARNING_META[w.type].level
    const extra = level === 'danger' && role.critical && UPGRADE_FOR_CRITICAL.has(w.type) ? '（上电期间会误动作）' : ''
    issues.push({ level, text: `${role.name} · GPIO${gpio} ${WARNING_META[w.type].name}${extra}：${w.message}` })
  }
  if (role.bus?.startsWith('spi.')) {
    const def = busDefault(board, role.bus)
    if (gpio !== def) issues.push({ level: 'info', text: `${role.name} 没用默认 SPI 引脚 GPIO${def}：经 GPIO 矩阵转接，高速时钟（> 26 MHz）可能不稳` })
  }
  return issues
}

export function checkAssignment(board: BoardSpec, recipe: Recipe, pins: Record<string, number>): Issue[] {
  const issues: Issue[] = []
  const seen = new Map<number, string>()
  for (const role of recipe.roles) {
    const gpio = pins[role.id]
    if (seen.has(gpio)) issues.push({ level: 'danger', text: `${role.name} 与 ${seen.get(gpio)} 用了同一个引脚 GPIO${gpio}` })
    seen.set(gpio, role.name)
    issues.push(...checkRole(board, role, gpio))
  }
  return issues
}
