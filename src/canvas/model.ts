import { recipeById, RECIPES, type BusSignal, type Rail, type Recipe, type Role, type RoleNeed } from '../data/peripherals'

export interface CustomModule {
  name: string
  pins: { id: string; name: string; need: RoleNeed; bus?: BusSignal }[]
  rail: Rail
}

export interface CanvasDevice {
  uid: string
  recipeId?: string
  custom?: CustomModule
  /** I²C 地址；不设时用配方的第一个地址 */
  addr?: number
  x: number
  y: number
}

/** exp：扩展板上某个 GPIO 引出的 G/V/S 三针 */
export type Endpoint = { kind: 'board'; pinId: string } | { kind: 'device'; uid: string; pin: string } | { kind: 'exp'; pinId: string; slot: 'S' | 'V' | 'G' }

export interface Wire { id: string; a: Endpoint; b: Endpoint }

export interface CanvasDoc {
  version: 1
  boardId: string
  devices: CanvasDevice[]
  wires: Wire[]
  expansion?: { id: string; v: '3V3' | '5V' }
}

/** 内置配方与自定义模块统一成同一形状 */
export interface DeviceSpec {
  name: string
  prefix: string
  roles: Role[]
  supply: Recipe['supply']
  grounds: string[]
  i2cAddr?: number[]
  addrHow?: string[]
  currentMa?: number
  /** IO 扩展芯片的扩展口 */
  chip?: Recipe['chip']
  recipe?: Recipe
}

/** 转成 C 宏可用的大写标识；非 ASCII 名称（如中文）会被清空 */
export const macroIdent = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '')

function macroBase(name: string) {
  const base = macroIdent(name) || 'CUSTOM'
  return /^\d/.test(base) ? `_${base}` : base
}

/** 自定义模块的宏前缀：不同名称清洗后撞车时追加序号（CUSTOM、CUSTOM2…） */
export function customPrefix(doc: CanvasDoc, dev: CanvasDevice): string {
  const base = macroBase(dev.custom!.name)
  const names = [...new Set(doc.devices.flatMap(d => (d.custom ? [d.custom.name] : [])))].filter(n => macroBase(n) === base)
  const k = names.indexOf(dev.custom!.name)
  return k > 0 ? `${base}${k + 1}` : base
}

export const emptyDoc = (boardId: string): CanvasDoc => ({ version: 1, boardId, devices: [], wires: [] })

export const endpointKey = (e: Endpoint) => (e.kind === 'board' ? `b:${e.pinId}` : e.kind === 'exp' ? `x:${e.pinId}:${e.slot}` : `d:${e.uid}:${e.pin}`)

export function deviceSpec(dev: CanvasDevice): DeviceSpec {
  if (dev.custom) {
    const c = dev.custom
    return {
      name: c.name,
      prefix: macroBase(c.name),
      // 自定义模块的普通开关量脚允许接扩展口，代码由用户自己写
      roles: c.pins.map(p => ({ id: p.id, name: p.name, need: p.need, bus: p.bus, prefer: () => [], ...(!p.bus && p.need !== 'adc' && p.need !== 'i2c' ? { expander: 'io' as const } : {}) })),
      supply: c.rail === 'ext' ? [] : [{ pin: 'VCC', rail: c.rail }],
      grounds: ['GND'],
    }
  }
  const r = RECIPES.find(x => x.id === dev.recipeId) ?? recipeById(dev.recipeId ?? '')
  return { name: r.name, prefix: r.prefix, roles: r.roles, supply: r.supply, grounds: r.grounds, i2cAddr: r.i2cAddr, addrHow: r.addrHow, currentMa: r.currentMa, chip: r.chip, recipe: r }
}

/** 设备当前的 I²C 地址；不是 I²C 设备时为 undefined */
export function deviceAddr(dev: CanvasDevice): number | undefined {
  const list = deviceSpec(dev).i2cAddr
  if (!list?.length) return undefined
  return dev.addr !== undefined && list.includes(dev.addr) ? dev.addr : list[0]
}

/** 改设备的 I²C 地址；模块不支持这个地址时原样返回 */
export function setDeviceAddr(doc: CanvasDoc, uid: string, addr: number): CanvasDoc {
  const dev = doc.devices.find(d => d.uid === uid)
  if (!dev || !deviceSpec(dev).i2cAddr?.includes(addr)) return doc
  return { ...doc, devices: doc.devices.map(d => (d.uid === uid ? { ...d, addr } : d)) }
}

/** 同类设备（同一配方或同名自定义模块）中的序号，从 1 开始 */
export function instanceIndex(doc: CanvasDoc, uid: string): number {
  const dev = doc.devices.find(d => d.uid === uid)
  if (!dev) return 1
  const same = doc.devices.filter(d => (dev.recipeId ? d.recipeId === dev.recipeId : d.custom?.name === dev.custom?.name))
  return same.findIndex(d => d.uid === uid) + 1
}

/** 设备显示名：第 2 个起带序号 */
export function deviceLabel(doc: CanvasDoc, dev: CanvasDevice): string {
  const n = instanceIndex(doc, dev.uid)
  return n > 1 ? `${deviceSpec(dev).name} #${n}` : deviceSpec(dev).name
}

/** 设备上所有可连线的脚：供电、信号、地，IO 扩展芯片还有扩展口 */
export function devicePins(spec: DeviceSpec): { pin: string; label: string; kind: 'supply' | 'signal' | 'ground' | 'port' }[] {
  return [
    ...spec.supply.map(s => ({ pin: s.pin, label: s.pin, kind: 'supply' as const })),
    ...spec.roles.map(r => ({ pin: r.id, label: r.name, kind: 'signal' as const })),
    ...spec.grounds.map(g => ({ pin: g, label: g, kind: 'ground' as const })),
    ...(spec.chip?.ports ?? []).map(p => ({ pin: p, label: p, kind: 'port' as const })),
  ]
}

/** 删除所有涉及该设备的连线，设备保留 */
export function disconnectDevice(doc: CanvasDoc, uid: string): CanvasDoc {
  const touches = (e: Endpoint) => e.kind === 'device' && e.uid === uid
  return { ...doc, wires: doc.wires.filter(w => !touches(w.a) && !touches(w.b)) }
}

export function removeDevice(doc: CanvasDoc, uid: string): CanvasDoc {
  const touches = (e: Endpoint) => e.kind === 'device' && e.uid === uid
  return { ...doc, devices: doc.devices.filter(d => d.uid !== uid), wires: doc.wires.filter(w => !touches(w.a) && !touches(w.b)) }
}
