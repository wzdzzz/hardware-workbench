import { useMemo } from 'react'
import type { BoardSpec } from '../data/boards'
import { createStore, useStore } from '../utils/store'

export interface PinnedPin { boardId: string; pinId: string }

const MAX_PINNED = 16

export const pinnedStore = createStore<PinnedPin[]>([], 'hw.pinned')

export const isPinned = (list: PinnedPin[], boardId: string, pinId: string) => list.some(p => p.boardId === boardId && p.pinId === pinId)

export function togglePinned(boardId: string, pinId: string) {
  pinnedStore.set(list => (isPinned(list, boardId, pinId)
    ? list.filter(p => !(p.boardId === boardId && p.pinId === pinId))
    : [...list, { boardId, pinId }].slice(-MAX_PINNED)))
}

export function unpin(boardId: string, pinId: string) {
  pinnedStore.set(list => list.filter(p => !(p.boardId === boardId && p.pinId === pinId)))
}

export function clearPinned(boardId?: string) {
  pinnedStore.set(list => (boardId ? list.filter(p => p.boardId !== boardId) : []))
}

export const usePinnedPins = () => useStore(pinnedStore)

/** 当前板暂存栏里的 GPIO（按暂存顺序） */
export function usePinnedGpios(board: BoardSpec): number[] {
  const pinned = usePinnedPins()
  return useMemo(() => pinned.filter(p => p.boardId === board.id).flatMap(p => {
    const g = board.pins.find(x => x.id === p.pinId)?.gpio
    return g === undefined ? [] : [g]
  }), [pinned, board])
}
