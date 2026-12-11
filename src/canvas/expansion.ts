import type { BoardSpec } from '../data/boards'
import type { CanvasDoc, Endpoint } from './model'

export type ExpV = '3V3' | '5V'

export interface ExpansionSpec {
  id: string
  name: string
  boardIds: string[]
  /** 板载稳压说明；null 表示没有稳压，电源沿用开发板 */
  regulator: string | null
  vOptions: ExpV[]
  defaultV: ExpV
  /** 有稳压时 3.3 V 轨留给外设的电流（已扣除 ESP32 自身） */
  supply3v3Ma?: number
  notes: string[]
}

/** 常见扩展底板；规格取市面常见值，以实物为准 */
export const EXPANSIONS: ExpansionSpec[] = [
  {
    id: 'esp32-30p-dc',
    name: 'ESP32 30P 扩展板（DC 供电）',
    boardIds: ['esp32-devkit-v1'],
    regulator: 'DC 6.5–12V → 5V/1A、3.3V/800mA',
    vOptions: ['3V3', '5V'],
    defaultV: '3V3',
    supply3v3Ma: 500,
    notes: ['每个 GPIO 引出 G/V/S 三针，V 排电压由跳帽统一切换。', '用 DC 座供电时不要同时插 USB 供电，部分批次没有防倒灌。'],
  },
  {
    id: 'esp32-30p-basic',
    name: 'ESP32 30P 引出板（无稳压）',
    boardIds: ['esp32-devkit-v1'],
    regulator: null,
    vOptions: ['3V3', '5V'],
    defaultV: '3V3',
    notes: ['只把排针引出成 G/V/S，电源来自开发板本身（USB 或 VIN）。'],
  },
  {
    id: 'esp32-s3-dc',
    name: 'ESP32-S3 DevKitC-1 扩展板',
    boardIds: ['esp32-s3-n16r8'],
    regulator: 'DC 6–12V → 5V/2A、3.3V/800mA',
    vOptions: ['3V3', '5V'],
    defaultV: '3V3',
    supply3v3Ma: 600,
    notes: ['每个 GPIO 引出 G/V/S 三针，V 排电压由跳帽切换。', 'GPIO35–37 被 PSRAM 占用，扩展板上同样不能用。'],
  },
  {
    id: 'c3-supermini-base',
    name: 'C3 SuperMini 扩展底板',
    boardIds: ['esp32-c3-supermini'],
    regulator: null,
    vOptions: ['3V3', '5V'],
    defaultV: '3V3',
    notes: ['把 SuperMini 的 13 个 GPIO 引出成 G/V/S，电源来自 USB-C。', '3.3 V 由 SuperMini 板载 LDO 提供，余量很小。'],
  },
]

export const expansionById = (id: string | undefined) => EXPANSIONS.find(e => e.id === id)
export const expansionsFor = (boardId: string) => EXPANSIONS.filter(e => e.boardIds.includes(boardId))

/** 扩展板引出三针组的 GPIO 排针 */
export const expansionPins = (board: BoardSpec) => board.pins.filter(p => p.gpio !== undefined)

const railPinId = (board: BoardSpec, rail: '3V3' | '5V' | 'GND', side?: 'left' | 'right') => {
  const match = (p: BoardSpec['pins'][number]) =>
    rail === 'GND' ? p.categories.includes('ground') : rail === '3V3' ? p.label === '3V3' : p.label === 'VIN' || p.label === '5V'
  return (board.pins.find(p => match(p) && (!side || p.side === side)) ?? board.pins.find(match))?.id
}

/** 三针组端点在电气上等同的板卡排针：S → 该 GPIO；V → 跳帽选定的电源排针；G → 同侧 GND */
export function expLink(board: BoardSpec, doc: CanvasDoc, e: Extract<Endpoint, { kind: 'exp' }>): Endpoint | null {
  if (!doc.expansion) return null
  const pin = board.pins.find(p => p.id === e.pinId)
  if (!pin || pin.gpio === undefined) return null
  if (e.slot === 'S') return { kind: 'board', pinId: pin.id }
  const id = e.slot === 'V' ? railPinId(board, doc.expansion.v) : railPinId(board, 'GND', pin.side)
  return id ? { kind: 'board', pinId: id } : null
}

/** 装上 / 替换 / 移除扩展板；移除时删掉接在三针组上的连线；不适配当前开发板的型号忽略 */
export function withExpansion(doc: CanvasDoc, board: BoardSpec, id: string | null): CanvasDoc {
  if (id === null) {
    const { expansion: _removed, ...rest } = doc
    return { ...rest, wires: doc.wires.filter(w => w.a.kind !== 'exp' && w.b.kind !== 'exp') }
  }
  const spec = expansionById(id)
  if (!spec || !spec.boardIds.includes(board.id)) return doc
  const v = doc.expansion && spec.vOptions.includes(doc.expansion.v) ? doc.expansion.v : spec.defaultV
  return { ...doc, expansion: { id, v } }
}

export function setExpansionV(doc: CanvasDoc, v: ExpV): CanvasDoc {
  const spec = expansionById(doc.expansion?.id)
  return spec && spec.vOptions.includes(v) ? { ...doc, expansion: { id: spec.id, v } } : doc
}
