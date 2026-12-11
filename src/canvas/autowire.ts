import { pinByGpio, type BoardSpec } from '../data/boards'
import { assignPins, trapFor, type BusSignal, type ChipKind, type Rail, type Role } from '../data/peripherals'
import { portFit } from './ioexp'
import { isLeft } from './layout'
import { deviceSpec, type CanvasDoc, type Endpoint, type Wire } from './model'
import { buildNets, isAnchored, railOf, signalGpio, type Net, type NetIndex, type RailName } from './nets'

const isFloating = (net: Net | undefined) => !isAnchored(net)

/** 网络里各设备脚的类型与供电需求 */
function netMembers(doc: CanvasDoc, net: Net | undefined) {
  const kinds = new Set<'signal' | 'supply' | 'ground'>()
  const rails = new Set<Rail>()
  for (const e of net?.endpoints ?? []) {
    if (e.kind !== 'device') continue
    const dev = doc.devices.find(d => d.uid === e.uid)
    if (!dev) continue
    const spec = deviceSpec(dev)
    const supply = spec.supply.find(s => s.pin === e.pin)
    if (supply) { kinds.add('supply'); rails.add(supply.rail) }
    else if (spec.grounds.includes(e.pin)) kinds.add('ground')
    else kinds.add('signal')
  }
  return { kinds, rails }
}

/**
 * 只补全还没接到开发板的网络，已有连线保持原样。按网络处理：一个悬空网络（包括设备之间直连的）只接一根线到板子。
 * 总线信号复用已有总线的 GPIO；其它信号避开所有已占用的 GPIO，实在没有空闲引脚就留空；
 * 供电按网络内的需求接 3V3 或 5V，需求互相矛盾（3V3 与 5V）时不接；地线接设备同侧的 GND。
 * only：只给这些设备连线（右键菜单）。
 */
export function autoWire(board: BoardSpec, doc: CanvasDoc, pinnedGpios: number[], only?: Set<string>): CanvasDoc {
  const wires: Wire[] = [...doc.wires]
  let index: NetIndex = buildNets(board, doc)
  let seq = wires.reduce((m, w) => Math.max(m, Number(w.id.replace(/\D/g, '')) || 0), 0) + 1
  const connect = (a: Endpoint, b: Endpoint) => {
    wires.push({ id: `w${seq++}`, a, b })
    index = buildNets(board, { ...doc, wires })
  }
  // 装了扩展板时，信号接到该 GPIO 的三针组 S 上
  const exp = doc.expansion
  const boardPin = (gpio: number): Endpoint => (exp ? { kind: 'exp', pinId: pinByGpio(board, gpio)!.id, slot: 'S' } : { kind: 'board', pinId: pinByGpio(board, gpio)!.id })

  const taken = new Set(index.nets.flatMap(n => n.gpios))
  const bus = new Map<BusSignal, number>()
  for (const dev of doc.devices) {
    for (const role of deviceSpec(dev).roles) {
      const g = role.bus && signalGpio(index, dev.uid, role.id)
      if (role.bus && g != null && !bus.has(role.bus)) bus.set(role.bus, g)
    }
  }

  const railPin = (rail: RailName, side?: 'left' | 'right') =>
    board.pins.find(p => railOf(p) === rail && (!side || p.side === side))?.id ?? board.pins.find(p => railOf(p) === rail)?.id

  for (const dev of doc.devices) {
    // 只连指定设备时，其它设备跳过；占用和总线仍按全图计算
    if (only && !only.has(dev.uid)) continue
    const spec = deviceSpec(dev)
    const at = (pin: string): Endpoint => ({ kind: 'device', uid: dev.uid, pin })
    const floatingSignal = (pin: string) => {
      const net = index.netOf(at(pin))
      return isFloating(net) && !netMembers(doc, net).kinds.has('supply') && !netMembers(doc, net).kinds.has('ground')
    }

    // 设备信号所在的三针组里，这一针还没被占用的那组（总线上第 2 个设备会落到 SCL 那组，再多就接板上排针）
    const groupPin = (slot: 'V' | 'G') => {
      for (const role of spec.roles) {
        const g = signalGpio(index, dev.uid, role.id)
        const id = g != null ? pinByGpio(board, g)?.id : undefined
        if (id && !wires.some(w => [w.a, w.b].some(e => e.kind === 'exp' && e.pinId === id && e.slot === slot))) return id
      }
      return undefined
    }

    // 空闲且适合这个信号的扩展口（only：只找某种芯片）；开关量先找 PCF8574 / MCP23017，PCA9685 上电输出低电平，放最后
    const freePort = (role: Role, only?: ChipKind): Endpoint | null => {
      const chips = [...doc.devices].sort((a, b) => Number(deviceSpec(a).chip?.kind === 'pca9685') - Number(deviceSpec(b).chip?.kind === 'pca9685'))
      for (const chip of chips) {
        const c = deviceSpec(chip).chip
        if (!c || (only && c.kind !== only) || portFit(c.kind, role)) continue
        const pin = c.ports.find(p => !index.netOf({ kind: 'device', uid: chip.uid, pin: p }))
        if (pin) return { kind: 'device', uid: chip.uid, pin }
      }
      return null
    }

    const pending: Role[] = []
    for (const role of spec.roles) {
      if (!floatingSignal(role.id)) continue
      // 画布上有 PCA9685 时，舵机优先接它
      const servoPort = role.expander === 'servo' ? freePort(role, 'pca9685') : null
      if (servoPort) { connect(at(role.id), servoPort); continue }
      const shared = role.bus && bus.get(role.bus)
      if (shared != null) connect(at(role.id), boardPin(shared))
      else pending.push(role)
    }
    if (pending.length) {
      const pins = assignPins(board, { roles: pending }, pinnedGpios, {}, taken)
      for (const role of pending) {
        const g = pins[role.id]
        if (!floatingSignal(role.id)) continue
        // 分到已占用的脚说明没有空闲引脚，分到有陷阱的脚说明没有干净的引脚：有扩展口就改接扩展口，否则留空 / 照接（检查会提示）
        const pin = pinByGpio(board, g)
        const noGpio = !pin || taken.has(g)
        // 用户暂存的脚是明确的选择，有陷阱也照接
        const port = noGpio || (trapFor(board, pin, role) && !pinnedGpios.includes(g)) ? freePort(role) : null
        if (port) { connect(at(role.id), port); continue }
        if (noGpio) continue
        connect(at(role.id), boardPin(g))
        taken.add(g)
        if (role.bus) bus.set(role.bus, g)
      }
    }

    for (const s of spec.supply) {
      if (s.rail === 'ext') continue
      const net = index.netOf(at(s.pin))
      if (!isFloating(net)) continue
      const { kinds, rails } = netMembers(doc, net)
      rails.add(s.rail) // 还没接线时网络不存在，自己的需求也要算上
      if (kinds.has('signal') || kinds.has('ground') || rails.has('ext') || (rails.has('3V3') && rails.has('5V'))) continue
      // 扩展板上：目标电压（需要 5V 的接 5V，其余包括 either 都优先 3.3 V）与 V 排一致才接同组的 V，否则接板上的电源排针
      const group = exp && groupPin('V')
      const fits = exp && exp.v === (rails.has('5V') ? '5V' : '3V3')
      if (group && fits) { connect(at(s.pin), { kind: 'exp', pinId: group, slot: 'V' }); continue }
      const target = railPin(rails.has('5V') ? '5V' : '3V3')
      if (target) connect(at(s.pin), { kind: 'board', pinId: target })
    }

    for (const g of spec.grounds) {
      const net = index.netOf(at(g))
      if (!isFloating(net)) continue
      const { kinds } = netMembers(doc, net)
      if (kinds.has('signal') || kinds.has('supply')) continue
      const group = exp && groupPin('G')
      if (group) { connect(at(g), { kind: 'exp', pinId: group, slot: 'G' }); continue }
      const target = railPin('GND', isLeft(dev) ? 'left' : 'right')
      if (target) connect(at(g), { kind: 'board', pinId: target })
    }
  }
  return { ...doc, wires }
}
