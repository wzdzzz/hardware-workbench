import { useSyncExternalStore } from 'react'

export interface Store<T> {
  get: () => T
  set: (next: T | ((prev: T) => T)) => void
  subscribe: (fn: () => void) => () => void
}

/** 极简外部状态；传入 key 时持久化到 localStorage（读写失败时静默降级为内存状态） */
export function createStore<T>(initial: T, key?: string): Store<T> {
  let value = initial
  if (key) {
    try {
      const raw = localStorage.getItem(key)
      if (raw !== null) value = JSON.parse(raw) as T
    } catch { /* 无痕模式等场景 */ }
  }
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? (next as (prev: T) => T)(value) : next
      if (key) {
        try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 忽略 */ }
      }
      listeners.forEach(l => l())
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}
