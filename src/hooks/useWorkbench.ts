import { useEffect, useSyncExternalStore } from 'react'
import { BOARDS } from '../data/boards'
import { createStore, useStore } from '../utils/store'

export type Module = 'atlas' | 'lab' | 'scope' | 'wiring'
export type LabTool = 'battery' | 'adc' | 'pwm' | 'resistor'

export interface Route { module: Module; tool: LabTool }

const MODULES: Module[] = ['wiring', 'atlas', 'lab', 'scope']
const TOOLS: LabTool[] = ['battery', 'adc', 'pwm', 'resistor']

export function parseHash(hash: string): Route {
  const [m, t] = hash.replace(/^#\/?/, '').split('/')
  return {
    // 没有指定模块时进接线画布
    module: MODULES.includes(m as Module) ? (m as Module) : 'wiring',
    tool: TOOLS.includes(t as LabTool) ? (t as LabTool) : 'battery',
  }
}

export function navigate(module: Module, tool?: LabTool) {
  const next = module === 'lab' ? `#/lab/${tool ?? parseHash(location.hash).tool}` : `#/${module}`
  if (location.hash !== next) location.hash = next
}

const subscribeHash = (fn: () => void) => {
  window.addEventListener('hashchange', fn)
  return () => window.removeEventListener('hashchange', fn)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash, () => '')
  return parseHash(hash)
}

export const boardStore = createStore<string>(BOARDS[0].id, 'hw.board')
/** 当前在图谱中选中的引脚（按板卡记） */
export const selectionStore = createStore<Record<string, string | null>>({})

/** 外设接线模块当前选中的配方 */
export const recipeStore = createStore<string>('ssd1306', 'hw.recipe')

export const useBoardId = () => {
  const id = useStore(boardStore)
  return BOARDS.some(b => b.id === id) ? id : BOARDS[0].id
}

export const selectPin = (boardId: string, pinId: string | null) => selectionStore.set(s => ({ ...s, [boardId]: pinId }))

export function useSelectedPin(boardId: string) {
  return useStore(selectionStore)[boardId] ?? null
}

/** 在命令面板等处跳到某块板的某个引脚 */
export function revealPin(boardId: string, pinId: string) {
  boardStore.set(boardId)
  selectPin(boardId, pinId)
  navigate('atlas')
}

export function useHotkey(combo: (e: KeyboardEvent) => boolean, handler: (e: KeyboardEvent) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (combo(e)) handler(e) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
}

export const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}
