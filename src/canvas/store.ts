import type { BoardSpec } from '../data/boards'
import { RECIPES, type BusSignal, type Rail, type RoleNeed } from '../data/peripherals'
import { createStore, useStore } from '../utils/store'
import { expansionById } from './expansion'
import { buildNets } from './nets'
import { deviceAddr, devicePins, deviceSpec, emptyDoc, endpointKey, removeDevice, type CanvasDevice, type CanvasDoc, type CustomModule, type Endpoint } from './model'

// ---------- 纯函数 ----------

/** 清空设备和连线；扩展板是装在开发板上的，保留 */
export const clearDoc = (doc: CanvasDoc): CanvasDoc => ({ ...emptyDoc(doc.boardId), ...(doc.expansion ? { expansion: doc.expansion } : {}) })

export function withDoc(all: Record<string, CanvasDoc>, boardId: string, fn: (d: CanvasDoc) => CanvasDoc): Record<string, CanvasDoc> {
  return { ...all, [boardId]: fn(all[boardId] ?? emptyDoc(boardId)) }
}

const nextNum = (ids: string[]) => ids.reduce((m, id) => Math.max(m, Number(id.replace(/\D/g, '')) || 0), 0) + 1

export function addDeviceTo(doc: CanvasDoc, source: { recipeId: string } | { custom: CustomModule }, x: number, y: number): { doc: CanvasDoc; uid: string } {
  const uid = `d${nextNum(doc.devices.map(d => d.uid))}`
  const dev: CanvasDevice = { uid, ...source, x, y }
  // I²C 设备避开画布上已占用的地址；都被占用时用默认地址，由检查提示冲突
  const list = deviceSpec(dev).i2cAddr
  if (list?.length) {
    const used = new Set(doc.devices.map(deviceAddr))
    dev.addr = list.find(a => !used.has(a)) ?? list[0]
  }
  return { uid, doc: { ...doc, devices: [...doc.devices, dev] } }
}

const sameWire = (a: Endpoint, b: Endpoint, c: Endpoint, d: Endpoint) => {
  const [k1, k2, k3, k4] = [a, b, c, d].map(endpointKey)
  return (k1 === k3 && k2 === k4) || (k1 === k4 && k2 === k3)
}

/** 新增一根线；自连或已存在（不分方向）时原样返回 */
export function connectIn(doc: CanvasDoc, a: Endpoint, b: Endpoint): CanvasDoc {
  if (endpointKey(a) === endpointKey(b) || doc.wires.some(w => sameWire(w.a, w.b, a, b))) return doc
  return { ...doc, wires: [...doc.wires, { id: `w${nextNum(doc.wires.map(w => w.id))}`, a, b }] }
}

/**
 * 一根排线：信号脚接到扩展板某组的 S 时，若设备只有一个供电脚和一个地脚、都还没接、且电压与 V 排匹配，
 * 就把 V、G 一起接到同一组；不匹配时只接信号并返回提示。
 */
export function connectCable(board: BoardSpec, doc: CanvasDoc, a: Endpoint, b: Endpoint): { doc: CanvasDoc; note?: string } {
  let next = connectIn(doc, a, b)
  const [s, dev] = a.kind === 'exp' ? [a, b] : [b, a]
  if (next === doc || s.kind !== 'exp' || s.slot !== 'S' || dev.kind !== 'device' || !doc.expansion) return { doc: next }
  const device = doc.devices.find(d => d.uid === dev.uid)
  if (!device) return { doc: next }
  const spec = deviceSpec(device)
  if (!spec.roles.some(r => r.id === dev.pin)) return { doc: next }
  const supply = spec.supply.filter(x => x.rail !== 'ext')
  if (supply.length !== 1 || spec.grounds.length !== 1) return { doc: next }
  const index = buildNets(board, doc)
  const free = (pin: string) => !index.netOf({ kind: 'device', uid: dev.uid, pin })
  if (!free(supply[0].pin) || !free(spec.grounds[0])) return { doc: next }
  // 实物上一组 V/G 只能插一个排线头
  if (doc.wires.some(w => [w.a, w.b].some(e => e.kind === 'exp' && e.pinId === s.pinId && e.slot !== 'S'))) {
    return { doc: next, note: `这一组的 V/G 已被占用，只接了信号，${spec.name} 的电源和地请另接` }
  }
  const rail = supply[0].rail
  if (rail !== 'either' && rail !== doc.expansion.v) {
    return { doc: next, note: `${spec.name} 需要 ${rail === '5V' ? '5V' : '3.3 V'}，扩展板 V 排是 ${doc.expansion.v === '5V' ? '5V' : '3.3 V'}，只接了信号，电源请另接` }
  }
  next = connectIn(next, { kind: 'device', uid: dev.uid, pin: supply[0].pin }, { kind: 'exp', pinId: s.pinId, slot: 'V' })
  next = connectIn(next, { kind: 'device', uid: dev.uid, pin: spec.grounds[0] }, { kind: 'exp', pinId: s.pinId, slot: 'G' })
  // 排线插上去就是 5V：3.3/5V 两用的模块能工作，但自带上拉会把信号拉到 5V
  const note = rail === 'either' && doc.expansion.v === '5V' ? `V 排是 5V：${spec.name} 自带的上拉会把信号拉到 5V，ESP32 引脚不耐 5V，建议把 V 排切到 3.3V` : undefined
  return { doc: next, note }
}

export const exportCanvas = (doc: CanvasDoc) => JSON.stringify(doc, null, 2)

const NEEDS: RoleNeed[] = ['output', 'input', 'input-pullup', 'adc', 'i2c']
const RAILS: Rail[] = ['3V3', '5V', 'either', 'ext']
const BUSES: BusSignal[] = ['i2c.sda', 'i2c.scl', 'spi.mosi', 'spi.miso', 'spi.sck']
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function validCustom(c: unknown): c is CustomModule {
  return isObj(c) && typeof c.name === 'string' && !!c.name.trim() && RAILS.includes(c.rail as Rail) && Array.isArray(c.pins) &&
    c.pins.every(p => isObj(p) && typeof p.id === 'string' && typeof p.name === 'string' && NEEDS.includes(p.need as RoleNeed) && (p.bus === undefined || BUSES.includes(p.bus as BusSignal)))
}

/** 校验导入的 JSON；任何一处不合法都整体拒绝，不会写坏现有画布 */
export function parseCanvas(json: string, boards: BoardSpec[]): { ok: true; doc: CanvasDoc } | { ok: false; error: string } {
  let raw: unknown
  try { raw = JSON.parse(json) } catch { return { ok: false, error: '不是有效的 JSON 文件' } }
  if (!isObj(raw)) return { ok: false, error: '文件内容不是画布数据' }
  if (raw.version !== 1) return { ok: false, error: `不支持的画布版本：${String(raw.version)}` }
  const board = boards.find(b => b.id === raw.boardId)
  if (!board) return { ok: false, error: `未知的开发板：${String(raw.boardId)}` }
  if (!Array.isArray(raw.devices) || !Array.isArray(raw.wires)) return { ok: false, error: '缺少 devices 或 wires 列表' }
  let expansion: CanvasDoc['expansion']
  if (raw.expansion !== undefined) {
    const x = raw.expansion
    const spec = isObj(x) ? expansionById(String(x.id)) : undefined
    if (!isObj(x) || !spec || !spec.boardIds.includes(board.id)) return { ok: false, error: '扩展板型号不适配这块开发板' }
    if (!spec.vOptions.includes(x.v as '3V3' | '5V')) return { ok: false, error: `扩展板 V 排电压无效：${String(x.v)}` }
    expansion = { id: spec.id, v: x.v as '3V3' | '5V' }
  }

  const uids = new Set<string>()
  for (const d of raw.devices) {
    if (!isObj(d) || typeof d.uid !== 'string' || uids.has(d.uid) || typeof d.x !== 'number' || typeof d.y !== 'number') return { ok: false, error: '设备数据格式错误' }
    if (d.recipeId !== undefined ? !RECIPES.some(r => r.id === d.recipeId) : !validCustom(d.custom)) return { ok: false, error: `未知的设备类型：${String(d.recipeId ?? '自定义模块')}` }
    if (d.addr !== undefined && !deviceSpec(d as unknown as CanvasDevice).i2cAddr?.includes(d.addr as number)) return { ok: false, error: `设备 ${d.uid} 的 I²C 地址无效：${String(d.addr)}` }
    uids.add(d.uid)
  }
  const doc = raw as unknown as CanvasDoc
  const validEnd = (e: unknown): boolean => {
    if (!isObj(e)) return false
    if (e.kind === 'board') return board.pins.some(p => p.id === e.pinId)
    if (e.kind === 'exp') return !!expansion && ['S', 'V', 'G'].includes(e.slot as string) && board.pins.some(p => p.id === e.pinId && p.gpio !== undefined)
    if (e.kind !== 'device') return false
    const dev = doc.devices.find(d => d.uid === e.uid)
    return !!dev && devicePins(deviceSpec(dev)).some(p => p.pin === e.pin)
  }
  const wireIds = new Set<string>()
  for (const w of raw.wires) {
    if (!isObj(w) || typeof w.id !== 'string' || wireIds.has(w.id)) return { ok: false, error: '连线数据格式错误' }
    if (!validEnd(w.a) || !validEnd(w.b)) return { ok: false, error: `连线 ${w.id} 引用了不存在的设备或引脚` }
    wireIds.add(w.id)
  }
  return { ok: true, doc: { version: 1, boardId: board.id, devices: doc.devices, wires: doc.wires, ...(expansion ? { expansion } : {}) } }
}

// ---------- 状态 ----------

export const canvasStore = createStore<Record<string, CanvasDoc>>({}, 'hw.canvas')

export const useCanvas = (boardId: string): CanvasDoc => useStore(canvasStore)[boardId] ?? emptyDoc(boardId)

export const updateCanvas = (boardId: string, fn: (d: CanvasDoc) => CanvasDoc) => canvasStore.set(all => withDoc(all, boardId, fn))

export function addDevice(boardId: string, source: { recipeId: string } | { custom: CustomModule }, x: number, y: number): string {
  let uid = ''
  updateCanvas(boardId, d => { const r = addDeviceTo(d, source, x, y); uid = r.uid; return r.doc })
  return uid
}

export const connect = (boardId: string, a: Endpoint, b: Endpoint) => updateCanvas(boardId, d => connectIn(d, a, b))

/** 拖线落下：装了扩展板时按一根排线处理，返回需要提示的文字 */
export function cable(board: BoardSpec, a: Endpoint, b: Endpoint): string | undefined {
  let note: string | undefined
  updateCanvas(board.id, d => { const r = connectCable(board, d, a, b); note = r.note; return r.doc })
  return note
}
export const deleteWire = (boardId: string, id: string) => updateCanvas(boardId, d => ({ ...d, wires: d.wires.filter(w => w.id !== id) }))
export const deleteDevice = (boardId: string, uid: string) => updateCanvas(boardId, d => removeDevice(d, uid))
export const moveDevice = (boardId: string, uid: string, x: number, y: number) =>
  updateCanvas(boardId, d => ({ ...d, devices: d.devices.map(v => (v.uid === uid ? { ...v, x, y } : v)) }))
