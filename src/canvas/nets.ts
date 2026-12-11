import type { BoardSpec, PinDefinition } from '../data/boards'
import { expLink } from './expansion'
import { deviceSpec, endpointKey, type CanvasDoc, type Endpoint } from './model'

export type RailName = '3V3' | '5V' | 'GND'

export interface Net {
  id: number
  endpoints: Endpoint[]
  wireIds: string[]
  gpios: number[]
  rails: RailName[]
  /** 网络里 IO 扩展芯片的扩展口 */
  ports: { uid: string; pin: string }[]
}

export interface NetIndex {
  nets: Net[]
  netOf: (e: Endpoint) => Net | undefined
}

export function railOf(pin: PinDefinition): RailName | null {
  if (pin.categories.includes('ground')) return 'GND'
  if (pin.label === '3V3') return '3V3'
  if (pin.label === 'VIN' || pin.label === '5V') return '5V'
  return null
}

/** 并查集：所有被线连在一起的端点构成一个网络 */
export function buildNets(board: BoardSpec, doc: CanvasDoc): NetIndex {
  const parent = new Map<string, string>()
  const endpoint = new Map<string, Endpoint>()
  const find = (k: string): string => {
    let r = k
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(k, r)
    return r
  }
  const add = (e: Endpoint) => {
    const k = endpointKey(e)
    if (!parent.has(k)) { parent.set(k, k); endpoint.set(k, e) }
    return k
  }
  const union = (x: string, y: string) => {
    const a = find(x)
    const b = find(y)
    if (a !== b) parent.set(a, b)
  }
  for (const w of doc.wires) {
    union(add(w.a), add(w.b))
    // 扩展板三针组在电气上等同于对应的板卡排针
    for (const e of [w.a, w.b]) {
      const link = e.kind === 'exp' ? expLink(board, doc, e) : null
      if (link) union(add(e), add(link))
    }
  }

  const byRoot = new Map<string, Net>()
  for (const k of parent.keys()) {
    const root = find(k)
    let net = byRoot.get(root)
    if (!net) { net = { id: byRoot.size + 1, endpoints: [], wireIds: [], gpios: [], rails: [], ports: [] }; byRoot.set(root, net) }
    const e = endpoint.get(k)!
    net.endpoints.push(e)
    if (e.kind === 'board') {
      const pin = board.pins.find(p => p.id === e.pinId)
      if (pin?.gpio !== undefined && !net.gpios.includes(pin.gpio)) net.gpios.push(pin.gpio)
      const rail = pin && railOf(pin)
      if (rail && !net.rails.includes(rail)) net.rails.push(rail)
    }
    if (e.kind === 'device') {
      const dev = doc.devices.find(d => d.uid === e.uid)
      if (dev && deviceSpec(dev).chip?.ports.includes(e.pin)) net.ports.push({ uid: e.uid, pin: e.pin })
    }
  }
  for (const w of doc.wires) byRoot.get(find(endpointKey(w.a)))!.wireIds.push(w.id)

  return {
    nets: [...byRoot.values()],
    netOf: e => (parent.has(endpointKey(e)) ? byRoot.get(find(endpointKey(e))) : undefined),
  }
}

/** 网络是否接到了实际的引脚：GPIO、电源轨或扩展口 */
export const isAnchored = (net: Net | undefined): net is Net => !!net && (net.gpios.length > 0 || net.rails.length > 0 || net.ports.length > 0)

/** 设备某个信号最终接到的 GPIO；没接、接了多个 GPIO 或接到电源轨时返回 null */
export function signalGpio(index: NetIndex, uid: string, roleId: string): number | null {
  const net = index.netOf({ kind: 'device', uid, pin: roleId })
  return net && net.gpios.length === 1 && !net.rails.length ? net.gpios[0] : null
}
