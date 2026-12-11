import { esp32C3SuperMini } from './esp32-c3-supermini'
import { esp32DevkitV1 } from './esp32-devkit-v1'
import { esp32S3N16R8 } from './esp32-s3-n16r8'
import { WARNING_META, type BoardSpec, type PinDefinition, type WarningLevel } from './schema'

export const BOARDS: BoardSpec[] = [esp32DevkitV1, esp32S3N16R8, esp32C3SuperMini]

export const boardById = (id: string) => BOARDS.find(b => b.id === id) ?? BOARDS[0]

export const pinByGpio = (board: BoardSpec, gpio: number) => board.pins.find(p => p.gpio === gpio)

export type PinFilter = 'all' | 'analog' | 'comm' | 'pwm' | 'power' | 'hazard'

export const PIN_FILTERS: { id: PinFilter; name: string }[] = [
  { id: 'all', name: '全部引脚' },
  { id: 'analog', name: '模拟 ADC/DAC' },
  { id: 'comm', name: '通信 UART/I²C/SPI' },
  { id: 'pwm', name: 'PWM' },
  { id: 'power', name: '电源/控制' },
  { id: 'hazard', name: '接线陷阱' },
]

/** 会让外设接线出问题的警告（纯提示性的 info 不算陷阱） */
export const hazards = (pin: PinDefinition) => pin.warnings.filter(w => WARNING_META[w.type].level !== 'info')

export function matchesFilter(pin: PinDefinition, filter: PinFilter) {
  switch (filter) {
    case 'all': return true
    case 'analog': return !!(pin.functions.adc || pin.functions.dac)
    case 'comm': return pin.categories.includes('comm')
    case 'pwm': return !!pin.functions.pwm
    case 'power': return pin.categories.some(c => c === 'power' || c === 'ground' || c === 'control')
    case 'hazard': return hazards(pin).length > 0
  }
}

export function matchesQuery(pin: PinDefinition, query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (/^\d+$/.test(q)) return pin.gpio === Number(q)
  const f = pin.functions
  const hay = [pin.label, pin.gpio !== undefined ? `gpio${pin.gpio} io${pin.gpio}` : '', f.adc, f.dac, f.touch, f.spi, f.i2c, f.uart, f.usb, f.jtag, ...(f.other ?? []), ...pin.warnings.map(w => WARNING_META[w.type].name)]
  return hay.some(s => s && s.toLowerCase().includes(q))
}

export function worstLevel(pin: PinDefinition): WarningLevel | null {
  const levels = pin.warnings.map(w => WARNING_META[w.type].level)
  return levels.includes('danger') ? 'danger' : levels.includes('caution') ? 'caution' : levels.includes('info') ? 'info' : null
}

/** 主色类别：用于引脚着色 */
export function primaryKind(pin: PinDefinition): 'power' | 'ground' | 'control' | 'analog' | 'comm' | 'gpio' | 'blocked' {
  if (pin.warnings.some(w => w.type === 'FLASH_OCCUPIED' || w.type === 'PSRAM_OCCUPIED')) return 'blocked'
  if (pin.categories.includes('power')) return 'power'
  if (pin.categories.includes('ground')) return 'ground'
  if (pin.categories.includes('control')) return 'control'
  if (pin.categories.includes('comm')) return 'comm'
  if (pin.categories.includes('analog')) return 'analog'
  return 'gpio'
}

export const canOutput = (pin: PinDefinition) => pin.gpio !== undefined && !pin.warnings.some(w => w.type === 'INPUT_ONLY' || w.type === 'FLASH_OCCUPIED' || w.type === 'PSRAM_OCCUPIED')

export { WARNING_META }
export type { BoardSpec, PinDefinition }
