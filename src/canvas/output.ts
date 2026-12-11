import type { BoardSpec } from '../data/boards'
import { chipParts, hex, type Role } from '../data/peripherals'
import { isBadNet, portName, primaryBus } from './checks'
import { chipVar, genericPortParts, portFit, portOf, rewriteForPorts, type PortMacros, type PortRef } from './ioexp'
import { customPrefix, deviceAddr, deviceLabel, devicePins, deviceSpec, instanceIndex, macroIdent, type CanvasDoc } from './model'
import { buildNets, isAnchored, type NetIndex } from './nets'
import { BUS_MACRO, mergeSketch, roleMacro, type SketchItem } from './sketch'

export interface ConnectionRow { device: string; pin: string; to: string }

function describeNet(board: BoardSpec, index: NetIndex, doc: CanvasDoc, uid: string, pin: string): string {
  const net = index.netOf({ kind: 'device', uid, pin })
  if (!net) return '未连接'
  const boardEnds = net.endpoints.flatMap(e => (e.kind === 'board' ? [board.pins.find(p => p.id === e.pinId)!] : []))
  if (boardEnds.length) {
    return boardEnds.map(p => (p.gpio !== undefined ? `GPIO${p.gpio}（${p.header}-${p.physicalPin}）` : p.label)).filter((v, i, a) => a.indexOf(v) === i).join(' + ')
  }
  const self = (e: { uid: string; pin: string }) => e.uid === uid && e.pin === pin
  const ports = net.ports.filter(p => !self(p))
  if (ports.length) return ports.map(p => portName(doc, p)).join(' + ')
  const others = net.endpoints.flatMap(e => {
    if (e.kind !== 'device' || self(e)) return []
    const dev = doc.devices.find(d => d.uid === e.uid)
    const role = dev && deviceSpec(dev).roles.find(r => r.id === e.pin)
    return dev ? [`${deviceLabel(doc, dev)} ${role?.name ?? e.pin}`] : []
  })
  // 扩展口这一行：列出接在上面的外设
  if (net.ports.some(self)) return others.join('、') || '空闲'
  return others.length ? `未连接（仅与 ${others.join('、')} 相连）` : '未连接'
}

export function connectionRows(board: BoardSpec, doc: CanvasDoc): ConnectionRow[] {
  const index = buildNets(board, doc)
  return doc.devices.flatMap(dev => {
    const spec = deviceSpec(dev)
    // 扩展口很多，空闲的不列出
    return devicePins(spec).filter(p => p.kind !== 'port' || index.netOf({ kind: 'device', uid: dev.uid, pin: p.pin }))
      .map(p => ({ device: deviceLabel(doc, dev), pin: p.label, to: describeNet(board, index, doc, dev.uid, p.pin) }))
  })
}

export function connectionMarkdown(rows: ConnectionRow[]): string {
  return ['| 设备 | 引脚 | 接到 |', '| --- | --- | --- |', ...rows.map(r => `| ${r.device} | ${r.pin} | ${r.to} |`)].join('\n')
}

type Resolved = { kind: 'gpio'; gpio: number } | { kind: 'port'; port: PortRef } | { kind: 'missing' } | { kind: 'conflict' }

/** 信号最终接到的 GPIO 或扩展口：网络有短接/冲突、总线信号不在主那一组、扩展口不适合这个信号时视为冲突 */
function resolver(board: BoardSpec, doc: CanvasDoc) {
  const index = buildNets(board, doc)
  const primary = primaryBus(doc, index)
  return (uid: string, role: Role): Resolved => {
    const net = index.netOf({ kind: 'device', uid, pin: role.id })
    if (!isAnchored(net)) return { kind: 'missing' }
    if (isBadNet(doc, net)) return { kind: 'conflict' }
    const port = portOf(doc, net)
    if (port) return portFit(port.kind, role) ? { kind: 'conflict' } : { kind: 'port', port }
    if (net.gpios.length !== 1) return { kind: 'conflict' }
    const g = net.gpios[0]
    if (role.bus && primary.get(role.bus) !== g) return { kind: 'conflict' }
    return { kind: 'gpio', gpio: g }
  }
}

const portLabel = (doc: CanvasDoc, port: PortRef) => portName(doc, { uid: port.dev.uid, pin: port.pin })

/** 汇总 #define：总线宏一次；第 1 个实例沿用配方宏名，之后的实例用编号宏；接在扩展口上的值是口号；有问题的信号只写注释 */
export function canvasDefines(board: BoardSpec, doc: CanvasDoc): string {
  const resolve = resolver(board, doc)
  const lines: string[] = []
  const busDone = new Set<string>()
  for (const dev of doc.devices) {
    const spec = deviceSpec(dev)
    const name = deviceLabel(doc, dev)
    const n = instanceIndex(doc, dev.uid)
    const prefix = dev.custom ? customPrefix(doc, dev) : spec.prefix
    for (const role of spec.roles) {
      const r = resolve(dev.uid, role)
      if (r.kind === 'missing' || r.kind === 'conflict') {
        lines.push(r.kind === 'conflict' ? `// 冲突：${name} ${role.name} 所在网络有短接或冲突，先在检查里处理` : `// 未连接：${name} ${role.name}`)
        continue
      }
      if (role.bus && r.kind === 'gpio') {
        if (!busDone.has(role.bus)) { busDone.add(role.bus); lines.push(`#define ${BUS_MACRO[role.bus]} ${r.gpio}`) }
        continue
      }
      const sig = macroIdent(role.name) || role.id.toUpperCase()
      const macro = spec.recipe ? roleMacro(spec.recipe, n, role.id) : n === 1 ? `${prefix}_${sig}` : `${prefix}_${n}_${sig}`
      if (r.kind === 'gpio') lines.push(`#define ${macro} ${r.gpio}`)
      else lines.push(`#define ${macro} ${r.port.index}   // ${portLabel(doc, r.port)}（${chipVar(doc, r.port.dev)}.${r.port.kind === 'pca9685' ? 'setPWM' : 'digitalWrite / digitalRead'}）`)
    }
    const addr = deviceAddr(dev)
    if (addr !== undefined && n > 1) lines.push(`#define ${prefix}_${n}_ADDR ${hex(addr)}`)
  }
  return lines.join('\n')
}

/**
 * 合并 .ino：只包含所有信号都已正确连通的内置配方设备。
 * 扩展芯片排在最前面先初始化；接在扩展口上的外设先尝试改写配方代码，改写不了就生成通用代码。
 */
export function canvasSketch(board: BoardSpec, doc: CanvasDoc): string {
  const resolve = resolver(board, doc)
  const notes: string[] = []
  const chips: SketchItem[] = []
  const items: SketchItem[] = []
  const plans = doc.devices.map(dev => {
    const spec = deviceSpec(dev)
    return { dev, spec, name: deviceLabel(doc, dev), index: instanceIndex(doc, dev.uid), roles: spec.roles.map(role => ({ role, r: resolve(dev.uid, role) })) }
  })
  const chipReady = new Set(plans.filter(p => p.spec.chip && p.roles.every(x => x.r.kind === 'gpio')).map(p => p.dev.uid))
  const servoOn = new Set(plans.flatMap(p => p.roles.flatMap(x => (x.r.kind === 'port' && x.role.expander === 'servo' ? [x.r.port.dev.uid] : []))))

  for (const { dev, spec, name, index, roles } of plans) {
    const pins: Record<string, number> = {}
    for (const { role, r } of roles) {
      if (r.kind === 'gpio') pins[role.id] = r.gpio
      if (r.kind === 'port') pins[role.id] = r.port.index
    }
    if (!spec.recipe) {
      const where = (r: Resolved) => (r.kind === 'gpio' ? `GPIO${r.gpio}` : r.kind === 'port' ? portLabel(doc, r.port) : '未连接/冲突')
      notes.push(`// 自定义模块 ${name}：${roles.map(({ role, r }) => `${role.name}=${where(r)}`).join('，')}`)
      continue
    }
    const bad = roles.filter(x => x.r.kind === 'missing' || x.r.kind === 'conflict')
    if (bad.length) { notes.push(`// 跳过 ${name}：${bad.map(x => x.role.name).join('、')} 未连接或有冲突`); continue }
    const addr = deviceAddr(dev)
    if (spec.chip) {
      chips.push({ recipe: spec.recipe, pins, index, addr, parts: chipParts(spec.chip.kind, chipVar(doc, dev), addr!, servoOn.has(dev.uid)) })
      continue
    }
    const onPorts = roles.flatMap(({ role, r }) => (r.kind === 'port' ? [{ role, port: r.port }] : []))
    const lost = onPorts.filter(x => !chipReady.has(x.port.dev.uid))
    if (lost.length) {
      const chip = deviceLabel(doc, lost[0].port.dev)
      notes.push(`// 跳过 ${name}：${lost.map(x => x.role.name).join('、')} 接在 ${chip} 上，但 ${chip} 的 I²C 没接好或有冲突`)
      continue
    }
    if (!onPorts.length) { items.push({ recipe: spec.recipe, pins, index, addr }); continue }
    if (index > 1) {
      // 同类第 2 个只给宏和 TODO，这里注明扩展口
      notes.push(`// ${name}：${onPorts.map(x => `${x.role.name} 接在 ${chipVar(doc, x.port.dev)} 的 ${x.port.pin}`).join('，')}，读写要用扩展芯片的函数`)
      items.push({ recipe: spec.recipe, pins, index, addr })
      continue
    }
    const recipe = spec.recipe
    const macros: PortMacros = new Map(onPorts.map(({ role, port }) => [roleMacro(recipe, 1, role.id), { obj: chipVar(doc, port.dev), kind: port.kind, role }]))
    const own = spec.roles.filter(r => !r.bus)
    const parts = rewriteForPorts(recipe.sketch(pins, addr), macros) ?? {
      ...genericPortParts(name, own.map(role => {
        const p = onPorts.find(x => x.role.id === role.id)?.port
        return { role, macro: roleMacro(recipe, 1, role.id), port: p && { obj: chipVar(doc, p.dev), kind: p.kind } }
      })),
      defines: own.map(r => [roleMacro(recipe, 1, r.id), r.id] as [string, string]),
    }
    items.push({ recipe, pins, index, addr, parts })
  }
  const code = mergeSketch(board, [...chips, ...items])
  return notes.length ? `${notes.join('\n')}\n\n${code}` : code
}
