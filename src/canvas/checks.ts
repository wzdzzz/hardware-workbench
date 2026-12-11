import type { BoardSpec } from '../data/boards'
import { checkRole, hex, type BusSignal, type Issue } from '../data/peripherals'
import { deviceAddr, deviceLabel, deviceSpec, type CanvasDevice, type CanvasDoc } from './model'
import { expansionById } from './expansion'
import { CHIP_NAME, portFit, portOf } from './ioexp'
import { buildNets, isAnchored, type Net, type NetIndex } from './nets'
import { BUS_MACRO } from './sketch'

/** fix：一键修复（目前只有改 I²C 地址） */
export type CanvasIssue = Issue & { uid?: string; wireIds?: string[]; fix?: { uid: string; addr: number } }

/** 网络里接的设备信号脚 */
function netSignals(doc: CanvasDoc, net: Net): { label: string; bus?: BusSignal }[] {
  return net.endpoints.flatMap(e => {
    if (e.kind !== 'device') return []
    const dev = doc.devices.find(d => d.uid === e.uid)
    const role = dev && deviceSpec(dev).roles.find(r => r.id === e.pin)
    return role ? [{ label: `${deviceLabel(doc, dev)} ${role.name}`, bus: role.bus }] : []
  })
}

/** 网络本身有问题：短接多个 GPIO / 扩展口、电源轨短接、GPIO 或信号接到电源轨、扩展口接到 GPIO 或电源轨、多个不同用途的信号挤在一起 */
export function isBadNet(doc: CanvasDoc, net: Net): boolean {
  const signals = netSignals(doc, net)
  const sharedBus = signals.length > 1 && !!signals[0].bus && signals.every(x => x.bus === signals[0].bus)
  return net.gpios.length > 1 || net.rails.length > 1 || net.ports.length > 1 || (net.ports.length > 0 && (net.gpios.length > 0 || net.rails.length > 0)) ||
    (net.rails.length > 0 && (net.gpios.length > 0 || signals.length > 0)) || (signals.length > 1 && !sharedBus)
}

/** 扩展口在提示里的名字：PCF8574 P3（第 2 块起带序号） */
export const portName = (doc: CanvasDoc, p: { uid: string; pin: string }) => {
  const dev = doc.devices.find(d => d.uid === p.uid)
  return dev ? `${deviceLabel(doc, dev).replace(/ IO 扩展| PWM 扩展/, '')} ${p.pin}` : p.pin
}

/** 每种总线信号的“主”引脚：按设备顺序第一个接通的；代码只初始化这一组 */
export function primaryBus(doc: CanvasDoc, index: NetIndex): Map<BusSignal, number> {
  const map = new Map<BusSignal, number>()
  for (const dev of doc.devices) {
    for (const role of deviceSpec(dev).roles) {
      const net = role.bus && index.netOf({ kind: 'device', uid: dev.uid, pin: role.id })
      if (role.bus && net && net.gpios.length === 1 && !net.rails.length && !map.has(role.bus)) map.set(role.bus, net.gpios[0])
    }
  }
  return map
}

/** 基于网络的整体检查：连接完整性、冲突、短接、供电、I²C 地址、3.3 V 负载 */
export function checkCanvas(board: BoardSpec, doc: CanvasDoc): CanvasIssue[] {
  const index = buildNets(board, doc)
  const issues: CanvasIssue[] = []
  const signalsByNet = new Map<Net, { label: string; bus?: string }[]>()

  for (const dev of doc.devices) {
    const spec = deviceSpec(dev)
    const name = deviceLabel(doc, dev)
    const at = (pin: string) => index.netOf({ kind: 'device', uid: dev.uid, pin })

    for (const role of spec.roles) {
      const net = at(role.id)
      if (!isAnchored(net)) {
        issues.push({ level: 'caution', uid: dev.uid, text: `${name} · ${role.name} 未连接到开发板` })
        continue
      }
      if (net.rails.length) {
        issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · ${role.name} 是信号脚，却接到了 ${net.rails.join(' / ')}` })
        continue
      }
      const list = signalsByNet.get(net) ?? []
      list.push({ label: `${name} ${role.name}`, bus: role.bus })
      signalsByNet.set(net, list)
      const port = portOf(doc, net)
      if (port) {
        const why = portFit(port.kind, role)
        if (why) issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · ${role.name} 不能接 ${CHIP_NAME[port.kind]} 扩展口：${why}` })
        else if (port.kind === 'pca9685' && role.critical) {
          issues.push({ level: 'caution', uid: dev.uid, wireIds: net.wireIds, text: `${name} · ${role.name} 接在 PCA9685 上：芯片上电和初始化后输出低电平，低电平触发的模块（多数继电器）在程序写入前就会动作，开关量优先接 PCF8574 / MCP23017` })
        }
        continue
      }
      if (net.gpios.length === 1) {
        for (const i of checkRole(board, role, net.gpios[0])) issues.push({ ...i, uid: dev.uid, text: `${name} · ${i.text}` })
      }
    }

    for (const s of spec.supply) {
      if (s.rail === 'ext') continue
      const net = at(s.pin)
      const rail = net?.rails.length === 1 ? net.rails[0] : null
      if (net?.ports.length) issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · 电源脚 ${s.pin} 接到了扩展口，扩展口不能当电源` })
      else if (!net || (!net.rails.length && !net.gpios.length)) issues.push({ level: 'caution', uid: dev.uid, text: `${name} · ${s.pin} 没有接电源` })
      else if (rail === 'GND') issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · 电源脚 ${s.pin} 接到了 GND` })
      else if (net.gpios.length) issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · 电源脚 ${s.pin} 接到了 GPIO，GPIO 不能当电源` })
      else if (s.rail === '3V3' && rail === '5V') issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · ${s.pin} 只能接 3.3 V，接 5V 会损坏器件` })
      else if (s.rail === '5V' && rail === '3V3') issues.push({ level: 'caution', uid: dev.uid, wireIds: net.wireIds, text: `${name} · ${s.pin} 需要 5V，接 3.3 V 可能工作不正常` })
    }

    for (const g of spec.grounds) {
      const net = at(g)
      if (net?.ports.length) issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · 地线 ${g} 接到了扩展口` })
      else if (!net || (!net.rails.length && !net.gpios.length)) issues.push({ level: 'caution', uid: dev.uid, text: `${name} · ${g} 没有接地` })
      else if (!net.rails.includes('GND') || net.gpios.length) issues.push({ level: 'danger', uid: dev.uid, wireIds: net.wireIds, text: `${name} · 地线 ${g} 没有接到 GND` })
    }
  }

  for (const net of index.nets) {
    if (net.gpios.length > 1) issues.push({ level: 'danger', wireIds: net.wireIds, text: `GPIO${net.gpios.join(' 与 GPIO')} 被短接在一起` })
    if (net.rails.length > 1) issues.push({ level: 'danger', wireIds: net.wireIds, text: `${net.rails.join(' 与 ')} 被短接在一起` })
    if (net.rails.length && net.gpios.length) issues.push({ level: 'danger', wireIds: net.wireIds, text: `GPIO${net.gpios[0]} 被直接接到了 ${net.rails[0]}` })
    if (net.ports.length > 1) issues.push({ level: 'danger', wireIds: net.wireIds, text: `扩展口 ${net.ports.map(p => portName(doc, p)).join(' 与 ')} 被短接在一起` })
    if (net.ports.length && (net.gpios.length || net.rails.length)) {
      issues.push({ level: 'danger', wireIds: net.wireIds, text: `扩展口 ${portName(doc, net.ports[0])} 被接到了 ${net.gpios.length ? `GPIO${net.gpios[0]}` : net.rails[0]}，扩展口只接外设的信号脚` })
    }
    const signals = signalsByNet.get(net) ?? []
    const sharedBus = signals.length > 1 && signals[0].bus && signals.every(s => s.bus === signals[0].bus)
    if (signals.length > 1 && !sharedBus) {
      const where = net.gpios.length ? `GPIO${net.gpios[0]}` : net.ports.length ? portName(doc, net.ports[0]) : '同一网络'
      issues.push({ level: 'danger', wireIds: net.wireIds, text: `引脚冲突：${where} 同时接了 ${signals.map(s => s.label).join('、')}` })
    }
  }

  // 同一种总线信号分成多组引脚：合并代码只能初始化一组
  const primary = primaryBus(doc, index)
  const busGroups = new Map<BusSignal, Set<number>>()
  const busWires = new Map<BusSignal, string[]>()
  for (const dev of doc.devices) {
    for (const role of deviceSpec(dev).roles) {
      const net = role.bus && index.netOf({ kind: 'device', uid: dev.uid, pin: role.id })
      if (!role.bus || !net || net.gpios.length !== 1 || net.rails.length) continue
      busGroups.set(role.bus, (busGroups.get(role.bus) ?? new Set()).add(net.gpios[0]))
      if (net.gpios[0] !== primary.get(role.bus)) busWires.set(role.bus, [...(busWires.get(role.bus) ?? []), ...net.wireIds])
    }
  }
  for (const [sig, gpios] of busGroups) {
    if (gpios.size > 1) issues.push({ level: 'danger', wireIds: busWires.get(sig), text: `${BUS_MACRO[sig]} 分成了多组引脚（GPIO${[...gpios].join('、GPIO')}）：代码只会初始化 GPIO${primary.get(sig)}，其它设备请改接到同一组` })
  }

  // 同一网络里的供电需求互相矛盾
  for (const net of index.nets) {
    const need = net.endpoints.flatMap(e => {
      if (e.kind !== 'device') return []
      const dev = doc.devices.find(d => d.uid === e.uid)
      const s = dev && deviceSpec(dev).supply.find(x => x.pin === e.pin)
      return s && (s.rail === '3V3' || s.rail === '5V') ? [{ rail: s.rail, name: deviceLabel(doc, dev) }] : []
    })
    const only3 = need.find(n => n.rail === '3V3')
    const only5 = need.find(n => n.rail === '5V')
    if (only3 && only5) issues.push({ level: 'danger', wireIds: net.wireIds, text: `供电需求冲突：${only3.name} 只能接 3V3，${only5.name} 需要 5V，不能接在同一根电源线上` })
  }

  // I²C 地址：同一 SDA 网络上的地址不能重复
  const byBus = new Map<Net, CanvasDevice[]>()
  for (const dev of doc.devices) {
    const spec = deviceSpec(dev)
    const sda = spec.roles.find(r => r.bus === 'i2c.sda')
    const net = sda && index.netOf({ kind: 'device', uid: dev.uid, pin: sda.id })
    if (net && spec.i2cAddr?.length) byBus.set(net, [...(byBus.get(net) ?? []), dev])
  }
  const how = (dev: CanvasDevice, addr: number) => {
    const spec = deviceSpec(dev)
    return spec.addrHow?.[spec.i2cAddr!.indexOf(addr)]
  }
  for (const list of byBus.values()) {
    const taken = new Set(list.map(d => deviceAddr(d)!))
    const owner = new Map<number, CanvasDevice>()
    for (const dev of list) {
      const addr = deviceAddr(dev)!
      const prev = owner.get(addr)
      if (!prev) { owner.set(addr, dev); continue }
      // 先给后来的设备找空闲地址，它没有就试先来的那个
      const pick = [dev, prev].map(d => ({ d, alt: deviceSpec(d).i2cAddr!.find(a => !taken.has(a)) })).find(x => x.alt !== undefined)
      const head = `I²C 地址冲突 ${hex(addr)}：${deviceLabel(doc, prev)} 与 ${deviceLabel(doc, dev)}`
      if (pick) {
        const alt = pick.alt!
        taken.add(alt)
        const h = how(pick.d, alt)
        issues.push({ level: 'danger', uid: pick.d.uid, fix: { uid: pick.d.uid, addr: alt }, text: `${head}。把 ${deviceLabel(doc, pick.d)} 改成 ${hex(alt)}${h ? `（${h}）` : ''}，代码会跟着改` })
      } else {
        const opts = deviceSpec(dev).i2cAddr!.map(hex).join('、')
        issues.push({ level: 'danger', uid: dev.uid, text: `${head}。这种模块只有 ${opts} 可选，地址已用完，再多要加 TCA9548A I²C 多路复用器或换一条总线` })
      }
    }
  }
  // 改过地址的设备：提醒把模块上的跳线也改过来
  for (const dev of doc.devices) {
    const addr = deviceAddr(dev)
    const list = deviceSpec(dev).i2cAddr
    if (addr === undefined || addr === list![0]) continue
    const h = how(dev, addr)
    issues.push({ level: 'info', uid: dev.uid, text: `${deviceLabel(doc, dev)} 用地址 ${hex(addr)}${h ? `：${h}` : ''}` })
  }

  // 3.3 V 轨负载估算
  let load = 0
  for (const dev of doc.devices) {
    const spec = deviceSpec(dev)
    const on3v3 = spec.supply.some(s => s.rail !== 'ext' && index.netOf({ kind: 'device', uid: dev.uid, pin: s.pin })?.rails.includes('3V3'))
    if (on3v3) load += spec.currentMa ?? 0
  }
  // 带稳压的扩展板接管 3.3 V 供电
  const exp = expansionById(doc.expansion?.id)
  const budget = exp?.supply3v3Ma ?? board.specs.supply3v3Ma
  const source = exp?.supply3v3Ma ? exp.name : board.name
  if (load > budget) {
    issues.push({ level: 'caution', text: `3.3 V 轨负载约 ${load} mA，超过 ${source} 的余量 ${budget} mA，考虑外接稳压或改用 5V 供电的模块` })
  }

  return issues
}
