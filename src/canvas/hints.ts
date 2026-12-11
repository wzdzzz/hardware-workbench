import { WARNING_META, type BoardSpec } from '../data/boards'
import { busDefault, NEED_FAIL, PIN_TIPS, suitable, trapFor, type BusSignal, type Rail, type Role } from '../data/peripherals'
import { deviceLabel, deviceSpec, endpointKey, type CanvasDoc, type DeviceSpec } from './model'
import { CHIP_NAME, portFit } from './ioexp'
import { expLink } from './expansion'
import { buildNets, isAnchored, railOf, type Net } from './nets'
import { primaryBus } from './checks'

export type Tier = 'recommended' | 'ok' | 'avoid'
/** rank：推荐项的排序位置（总线脚最前，其次按候选列表顺序） */
export interface PinHint { tier: Tier; reason: string; rank?: number }

export type HintTarget = { kind: 'signal'; role: Role } | { kind: 'supply'; rail: Rail; source?: boolean } | { kind: 'ground' }

const BUS_NAME = (bus: BusSignal) => (bus.startsWith('i2c') ? 'I²C' : 'SPI')
const RAIL_TIP: Record<Rail, string> = {
  '3V3': '电源：只能接 3.3 V，接 5V 会损坏器件',
  '5V': '电源：需要 5V（VIN / 5V 排针），接 3.3 V 可能工作不正常',
  either: '电源：3.3 V 或 5V 都可以，优先 3.3 V，信号电平和 ESP32 一致',
  ext: '电源：由外部电源供电，不接开发板',
}

const PORT_TIP: Record<NonNullable<DeviceSpec['chip']>['kind'], string> = {
  pcf8574: '扩展口（准双向）：接继电器、按键、指示灯等开关量；拉低能力强，高电平只有弱上拉。不能接 PWM、模拟量和时序敏感的信号',
  mcp23017: '扩展口：可设成带上拉的输入或推挽输出，接继电器、按键、LED 等开关量。不能接 PWM、模拟量和时序敏感的信号',
  pca9685: 'PWM 通道：接舵机信号、LED 调光、电机 PWM，也能当开关量输出；不能读输入',
}

/** 外设某个脚的说明：信号脚查表；电源脚按供电需求生成；地脚固定说明。自定义模块的信号脚没有说明时返回空串 */
export function pinTip(spec: DeviceSpec, pin: string): string {
  const override = spec.recipe && PIN_TIPS[spec.recipe.id]?.[pin]
  const supply = spec.supply.find(s => s.pin === pin)
  if (supply && override) return override
  if (supply) return supply.note ? `${RAIL_TIP[supply.rail]}（${supply.note}）` : RAIL_TIP[supply.rail]
  if (spec.grounds.includes(pin)) return '地线：接 GND，所有设备必须和开发板共地'
  if (spec.chip?.ports.includes(pin)) return PORT_TIP[spec.chip.kind]
  return (spec.recipe && PIN_TIPS[spec.recipe.id]?.[pin]) ?? ''
}

/**
 * 给开发板每个排针打分：外设这个脚接到这里是推荐、可用还是应当避免，并说明原因。
 * used：其它信号已占用的 GPIO → 占用者名称；bus：已在使用的总线 GPIO。
 */
export function hintsFor(board: BoardSpec, target: HintTarget, ctx: { used?: Map<number, string>; bus?: Map<BusSignal, number> } = {}): Map<string, PinHint> {
  const out = new Map<string, PinHint>()
  for (const pin of board.pins) {
    const rail = railOf(pin)
    const set = (tier: Tier, reason: string, rank?: number) => out.set(pin.id, { tier, reason, rank })

    if (target.kind === 'ground') {
      if (rail === 'GND') set('recommended', '公共地')
      else set('avoid', '地线只能接 GND')
      continue
    }

    if (target.kind === 'supply' && target.source) {
      // 电源输出（锂电模块）：经板载稳压进 5V/VIN；直接接 3V3 会把 4.2 V 加到 3.3 V 器件上
      if (rail === '5V') set(board.family === 'esp32' ? 'ok' : 'recommended', board.family === 'esp32' ? 'DevKit 的 AMS1117 压差约 1.1 V，电池进 VIN 只能得到约 2.6 V，建议外加低压差 LDO 接 3V3' : '经板载稳压给开发板供电')
      else if (rail === '3V3') set('avoid', '电池满电 4.2 V，直接接 3V3 会损坏器件，需先经低压差 LDO')
      else set('avoid', rail === 'GND' ? '地脚，电源接这里会短路' : '不是电源脚')
      continue
    }

    if (target.kind === 'supply') {
      const want = target.rail
      if (want === 'ext') set('avoid', '这个电源脚由外部电源供电，不接开发板')
      else if (rail === 'GND') set('avoid', '地脚，电源接这里会短路')
      else if (!rail) set('avoid', pin.gpio !== undefined ? 'GPIO 不能当电源' : '不是电源脚')
      else if (rail === '3V3') set(want === '5V' ? 'avoid' : 'recommended', want === '5V' ? '器件需要 5V，接 3.3 V 可能工作不正常' : '3.3 V 电源')
      else set(want === '3V3' ? 'avoid' : want === '5V' ? 'recommended' : 'ok', want === '3V3' ? '3.3 V 器件，接 5V 会损坏' : want === '5V' ? '5V 电源' : '5V 也可以，但模块上拉会到 5V')
      continue
    }

    const role = target.role
    if (pin.gpio === undefined) {
      set('avoid', pin.categories.includes('control') ? `${pin.label} 是复位脚，接信号会让板子反复重启` : rail === 'GND' ? '地脚，不能接信号' : '电源脚，不能接信号')
      continue
    }
    const g = pin.gpio
    const blocked = pin.warnings.find(w => w.type === 'PSRAM_OCCUPIED' || w.type === 'FLASH_OCCUPIED')
    const sharedBus = role.bus ? ctx.bus?.get(role.bus) : undefined
    if (blocked) set('avoid', `${WARNING_META[blocked.type].name}：${blocked.message}`)
    else if (!suitable(pin, role.need)) set('avoid', `GPIO${g} ${NEED_FAIL[role.need]}`)
    else if (ctx.used?.has(g) && sharedBus !== g) set('avoid', `已被 ${ctx.used.get(g)} 占用`)
    else if (sharedBus !== undefined && sharedBus !== g) set('avoid', `已有 ${BUS_NAME(role.bus!)} 总线在 GPIO${sharedBus}，接这里会拆成两组，代码只初始化一组`)
    else if (sharedBus === g) set('recommended', `与已有 ${BUS_NAME(role.bus!)} 设备共用这组总线`, -2)
    else if (role.bus && busDefault(board, role.bus) === g) set('recommended', `默认 ${BUS_NAME(role.bus)} 引脚`, -1)
    else {
      const trap = trapFor(board, pin, role)
      if (trap) set('avoid', `${WARNING_META[trap.type].name}：${trap.message}`)
      else if (role.prefer(board).includes(g)) set('recommended', '推荐', role.prefer(board).indexOf(g))
      else set('ok', '可用')
    }
  }
  return out
}

/** 画布里某个外设脚的分级：考虑其它设备已占用的 GPIO 和已有总线 */
export function canvasHints(board: BoardSpec, doc: CanvasDoc, uid: string, pin: string): Map<string, PinHint> {
  const dev = doc.devices.find(d => d.uid === uid)
  if (!dev) return new Map()
  const spec = deviceSpec(dev)
  const index = buildNets(board, doc)
  const self = index.netOf({ kind: 'device', uid, pin })
  const supply = spec.supply.find(s => s.pin === pin)
  if (supply) return guardWired(board, self, hintsFor(board, { kind: 'supply', rail: supply.rail, source: supply.source }))
  if (spec.grounds.includes(pin)) return guardWired(board, self, hintsFor(board, { kind: 'ground' }))
  const role = spec.roles.find(r => r.id === pin)
  if (!role) return new Map()

  const used = new Map<number, string>()
  for (const net of index.nets) {
    if (net === self || net.gpios.length !== 1) continue
    const owner = net.endpoints.find(e => e.kind === 'device')
    const ownerDev = owner?.kind === 'device' ? doc.devices.find(d => d.uid === owner.uid) : undefined
    if (!ownerDev || owner?.kind !== 'device') continue
    const ownerRole = deviceSpec(ownerDev).roles.find(r => r.id === owner.pin)
    used.set(net.gpios[0], `${deviceLabel(doc, ownerDev)} ${ownerRole?.name ?? owner.pin}`)
  }
  return guardWired(board, self, hintsFor(board, { kind: 'signal', role }, { used, bus: primaryBus(doc, index) }))
}

/** 源脚已经接到某个 GPIO / 电源轨时：再连线只是追加，接到别的 GPIO 或不同电源轨就会短接 */
function guardWired(board: BoardSpec, self: Net | undefined, hints: Map<string, PinHint>): Map<string, PinHint> {
  if (!isAnchored(self)) return hints
  const where = self.gpios.length ? `GPIO${self.gpios.join('/')}` : self.rails.length ? self.rails.join('/') : `扩展口 ${self.ports.map(p => p.pin).join('/')}`
  const out = new Map(hints)
  for (const pin of board.pins) {
    const rail = railOf(pin)
    const same = pin.gpio !== undefined ? self.gpios.includes(pin.gpio) : !!rail && self.rails.includes(rail) && !self.gpios.length
    if (same) out.set(pin.id, { tier: 'recommended', reason: '当前已接在这里', rank: -3 })
    else if (pin.gpio !== undefined || rail) out.set(pin.id, { tier: 'avoid', reason: `已接到 ${where}，再接这里会短接，先删除原连线` })
  }
  return out
}

/** 只统计 GPIO 排针：推荐按候选顺序在前，其余按编号 */
export function summarizeHints(board: BoardSpec, hints: Map<string, PinHint>) {
  const rec: { gpio: number; rank: number }[] = []
  const ok: number[] = []
  const avoid: { gpio: number; reason: string }[] = []
  for (const pin of board.pins) {
    const h = hints.get(pin.id)
    if (!h || pin.gpio === undefined) continue
    if (h.tier === 'recommended') rec.push({ gpio: pin.gpio, rank: h.rank ?? 99 })
    else if (h.tier === 'ok') ok.push(pin.gpio)
    else avoid.push({ gpio: pin.gpio, reason: h.reason })
  }
  return { recommended: rec.sort((a, b) => a.rank - b.rank || a.gpio - b.gpio).map(r => r.gpio), ok: ok.sort((a, b) => a - b), avoid: avoid.sort((a, b) => a.gpio - b.gpio) }
}

/** 扩展板三针组的分级：等同于它在电气上对应的板卡排针（S → GPIO，V → 跳帽电源，G → GND） */
export function expSlotHint(board: BoardSpec, doc: CanvasDoc, hints: Map<string, PinHint>, pinId: string, slot: 'S' | 'V' | 'G'): PinHint | undefined {
  const link = expLink(board, doc, { kind: 'exp', pinId, slot })
  return link?.kind === 'board' ? hints.get(link.pinId) : undefined
}

/**
 * 画布上所有扩展口对某个外设脚的分级（键为扩展口端点的 endpointKey）：
 * 适合且空闲推荐；已被别的信号占用、不适合这个信号、或外设脚已接到别处时避免。
 */
export function portHints(board: BoardSpec, doc: CanvasDoc, uid: string, pin: string): Map<string, PinHint> {
  const out = new Map<string, PinHint>()
  const dev = doc.devices.find(d => d.uid === uid)
  if (!dev) return out
  const role = deviceSpec(dev).roles.find(r => r.id === pin)
  const index = buildNets(board, doc)
  const self = index.netOf({ kind: 'device', uid, pin })
  const elsewhere = self && (self.gpios.length ? `GPIO${self.gpios.join('/')}` : self.rails.length ? self.rails.join('/') : self.ports.length ? `扩展口 ${self.ports.map(p => p.pin).join('/')}` : '')
  for (const chip of doc.devices) {
    const c = deviceSpec(chip).chip
    if (!c || chip.uid === uid) continue
    for (const p of c.ports) {
      const e = { kind: 'device' as const, uid: chip.uid, pin: p }
      const key = endpointKey(e)
      const net = index.netOf(e)
      const why = role ? portFit(c.kind, role) : '扩展口只接外设的信号脚，不能接电源或地'
      const owner = net?.endpoints.find(x => x.kind === 'device' && !(x.uid === chip.uid && x.pin === p) && !(x.uid === uid && x.pin === pin))
      const ownerDev = owner?.kind === 'device' ? doc.devices.find(d => d.uid === owner.uid) : undefined
      if (net && net === self) out.set(key, { tier: 'recommended', reason: '当前已接在这里', rank: -3 })
      else if (why) out.set(key, { tier: 'avoid', reason: why })
      else if (elsewhere) out.set(key, { tier: 'avoid', reason: `已接到 ${elsewhere}，再接这里会短接，先删除原连线` })
      else if (ownerDev && owner?.kind === 'device') out.set(key, { tier: 'avoid', reason: `已被 ${deviceLabel(doc, ownerDev)} ${deviceSpec(ownerDev).roles.find(r => r.id === owner.pin)?.name ?? owner.pin} 占用` })
      else out.set(key, { tier: 'recommended', reason: `${CHIP_NAME[c.kind]} 扩展口，代码里用 ${c.kind === 'pca9685' ? 'setPWM' : 'digitalWrite / digitalRead'} 读写` })
    }
  }
  return out
}
