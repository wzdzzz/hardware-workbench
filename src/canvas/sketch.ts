import type { BoardSpec } from '../data/boards'
import { hex, type BusSignal, type Recipe, type SketchParts } from '../data/peripherals'

/** addr：I²C 设备的地址，不传时用配方默认；parts：直接使用的代码片段（扩展芯片、接在扩展口上的外设），不走同类第 2 个只给 TODO 的规则 */
export interface SketchItem { recipe: Recipe; pins: Record<string, number>; index: number; addr?: number; parts?: SketchParts }

export const BUS_MACRO: Record<BusSignal, string> = {
  'i2c.sda': 'I2C_SDA', 'i2c.scl': 'I2C_SCL', 'spi.mosi': 'SPI_MOSI', 'spi.miso': 'SPI_MISO', 'spi.sck': 'SPI_SCK',
}

const indent = (text: string, n: number) => text.trim().split('\n').map(l => (l.trim() ? ' '.repeat(n) + l : '')).join('\n')

/** 第 2 个及以后实例的宏名：<PREFIX>_<n>_<ROLE> */
export const instanceMacro = (recipe: Recipe, index: number, roleId: string) => `${recipe.prefix}_${index}_${roleId.toUpperCase()}`

/** 某个信号的宏名：第 1 个实例沿用配方代码里的宏名，没有时用 <PREFIX>_<ROLE>；之后的实例用编号宏 */
export function roleMacro(recipe: Recipe, index: number, roleId: string): string {
  if (index > 1) return instanceMacro(recipe, index, roleId)
  return recipe.sketch({}).defines.find(([, r]) => r === roleId)?.[0] ?? `${recipe.prefix}_${roleId.toUpperCase()}`
}

/**
 * 把多个设备的代码片段合并成一份 .ino：
 * include 去重 → 总线宏 + 设备宏 → 各设备全局对象 → setup（串口、总线各初始化一次）→ loop（按 every 非阻塞调度）。
 * 同类设备只完整生成第 1 个实例，其余实例只给宏和 TODO。
 */
export function mergeSketch(board: BoardSpec, items: SketchItem[]): string {
  const includes = new Set<string>()
  const bus = new Map<BusSignal, number>()
  for (const { recipe, pins } of items) {
    for (const role of recipe.roles) if (role.bus && !bus.has(role.bus)) bus.set(role.bus, pins[role.id])
  }
  const i2c = bus.has('i2c.sda')
  const spi = bus.has('spi.mosi') || bus.has('spi.sck')
  if (i2c) includes.add('<Wire.h>')
  if (spi) includes.add('<SPI.h>')

  const defines: string[] = [...bus].map(([sig, g]) => `#define ${BUS_MACRO[sig]} ${g}`)
  const globals: string[] = []
  const setups: string[] = []
  const loops: string[] = []

  for (const { recipe, pins, index, addr, parts: given } of items) {
    if (index > 1 && !given) {
      const own = recipe.roles.filter(r => !r.bus)
      defines.push(...own.map(r => `#define ${instanceMacro(recipe, index, r.id)} ${pins[r.id]}`))
      if (addr !== undefined) defines.push(`#define ${instanceMacro(recipe, index, 'addr')} ${hex(addr)}`)
      globals.push(`// TODO: 第 ${index} 个 ${recipe.name}：参照第 1 个实例另建对象，引脚见 ${recipe.prefix}_${index}_*`)
      continue
    }
    const parts = given ?? recipe.sketch(pins, addr)
    parts.includes.forEach(i => includes.add(i))
    defines.push(...parts.defines.map(([macro, roleId]) => `#define ${macro} ${pins[roleId]}`))
    if (parts.globals.trim()) globals.push(`// ---- ${recipe.name} ----\n${parts.globals.trim()}`)
    if (parts.setup.trim()) setups.push(`  // ${recipe.name}\n${indent(parts.setup, 2)}`)
    if (parts.loop.trim()) {
      const t = `t_${recipe.id}${index > 1 ? `_${index}` : ''}`
      loops.push(parts.every
        ? `  // ${recipe.name}\n  static uint32_t ${t} = 0;\n  if (millis() - ${t} >= ${parts.every}) {\n    ${t} = millis();\n${indent(parts.loop, 4)}\n  }`
        : `  // ${recipe.name}\n${indent(parts.loop, 2)}`)
    }
  }

  const head = [
    `// Hardware Workbench 生成 · ${board.name}`,
    [...includes].map(i => `#include ${i}`).join('\n'),
    defines.join('\n'),
    ...globals,
  ].filter(Boolean)
  const busInit = [
    i2c ? '  Wire.begin(I2C_SDA, I2C_SCL);' : '',
    spi ? `  SPI.begin(SPI_SCK, ${bus.has('spi.miso') ? 'SPI_MISO' : '-1'}, SPI_MOSI);` : '',
  ].filter(Boolean)
  const setup = ['void setup() {', '  Serial.begin(115200);', ...busInit, ...setups, '}'].join('\n')
  const loop = ['void loop() {', ...loops, '}'].join('\n')
  return `${head.join('\n\n')}\n\n${setup}\n\n${loop}\n`
}

export const singleSketch = (board: BoardSpec, recipe: Recipe, pins: Record<string, number>) => mergeSketch(board, [{ recipe, pins, index: 1 }])
