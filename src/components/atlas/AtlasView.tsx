import { useMemo, useState } from 'react'
import { Pin, Search, X } from 'lucide-react'
import { boardById, hazards, matchesFilter, matchesQuery, PIN_FILTERS, primaryKind, worstLevel, type PinFilter } from '../../data/boards'
import { isPinned, togglePinned, usePinnedPins } from '../../hooks/usePinnedPins'
import { isTyping, selectPin, useBoardId, useHotkey, useSelectedPin } from '../../hooks/useWorkbench'
import { Panel } from '../ui'
import BoardRenderer from './BoardRenderer'
import PinInspector from './PinInspector'

export default function AtlasView() {
  const boardId = useBoardId()
  const board = boardById(boardId)
  const selectedId = useSelectedPin(boardId)
  const pinned = usePinnedPins()
  const [filter, setFilter] = useState<PinFilter>('all')
  const [query, setQuery] = useState('')

  const pin = board.pins.find(p => p.id === selectedId) ?? null
  const isActive = useMemo(() => (p: (typeof board.pins)[number]) => matchesFilter(p, filter) && matchesQuery(p, query), [filter, query])
  const pinnedIds = useMemo(() => new Set(pinned.filter(p => p.boardId === boardId).map(p => p.pinId)), [pinned, boardId])
  const counts = useMemo(() => Object.fromEntries(PIN_FILTERS.map(f => [f.id, board.pins.filter(p => matchesFilter(p, f.id)).length])), [board])
  // 列表顺序：左排从上到下，再右排从上到下
  const ordered = board.pins
  const visible = ordered.filter(isActive)

  useHotkey(e => !isTyping(e) && (e.key === 'ArrowDown' || e.key === 'ArrowUp'), e => {
    e.preventDefault()
    const list = visible.length ? visible : ordered
    const idx = list.findIndex(p => p.id === selectedId)
    const next = list[(idx + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
    selectPin(boardId, next.id)
    document.querySelector(`[data-pin="${next.id}"]`)?.scrollIntoView({ block: 'nearest' })
  })
  useHotkey(e => !isTyping(e) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !!pin, e => {
    // 跳到对侧同一行
    e.preventDefault()
    const side = e.key === 'ArrowLeft' ? 'left' : 'right'
    const target = board.pins.find(p => p.side === side && p.physicalPin === pin!.physicalPin)
    if (target) selectPin(boardId, target.id)
  })
  useHotkey(e => !isTyping(e) && e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !!pin, () => togglePinned(boardId, pin!.id))
  useHotkey(e => e.key === 'Escape' && !document.querySelector('.palette'), () => { selectPin(boardId, null); setQuery('') })

  return (
    <div className="atlas">
      <Panel
        className="pin-list"
        title="引脚索引"
        extra={<span className="mono muted">{visible.length} / {board.pins.length}</span>}
        bodyClass="flush"
      >
        <div className="list-search">
          <Search size={14} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="GPIO 号 / sda / adc1 / 启动脚" aria-label="搜索引脚" />
          {query && <button className="icon-btn xs" onClick={() => setQuery('')} aria-label="清除搜索"><X size={12} /></button>}
        </div>
        <ul className="pin-rows">
          {ordered.map(p => {
            const active = isActive(p)
            if (!active) return null
            const lvl = worstLevel(p)
            const f = p.functions
            const summary = [f.dac, f.adc, f.i2c, f.spi, f.uart, f.usb].filter(Boolean).slice(0, 2).join(' · ') || p.note?.slice(0, 22) || ''
            return (
              <li key={p.id}>
                <button data-pin={p.id} className={`pin-row ${p.id === selectedId ? 'active' : ''}`} onClick={() => selectPin(boardId, p.id === selectedId ? null : p.id)}>
                  <i className={`kind-dot ${primaryKind(p)}`} />
                  <b className="mono">{p.gpio !== undefined ? p.gpio : p.label}</b>
                  <span>{summary}</span>
                  {pinnedIds.has(p.id) && <Pin size={11} className="pinned-icon" />}
                  {lvl && lvl !== 'info' && <em className={`lvl ${lvl}`}>{hazards(p).length}</em>}
                </button>
              </li>
            )
          })}
          {!visible.length && <li className="empty">没有匹配的引脚</li>}
        </ul>
      </Panel>

      <section className="atlas-stage">
        <div className="filter-bar" role="group" aria-label="引脚筛选">
          {PIN_FILTERS.map(f => (
            <button key={f.id} className={`chip ${filter === f.id ? 'active' : ''} ${f.id === 'hazard' ? 'hazard' : ''}`} onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}>
              {f.name}<span className="mono">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <BoardRenderer board={board} selectedId={selectedId} pinnedIds={pinnedIds} isActive={isActive} filter={filter} onSelect={p => selectPin(boardId, p.id === selectedId ? null : p.id)} />
        <div className="legend" aria-label="图例">
          {(['power', 'ground', 'control', 'gpio', 'analog', 'comm', 'blocked'] as const).map(k => (
            <span key={k}><i className={`kind-dot ${k}`} />{{ power: '电源', ground: '地', control: '复位', gpio: '数字', analog: '模拟', comm: '通信', blocked: '占用' }[k]}</span>
          ))}
          <span><i className="lvl-dot danger" />高危</span>
          <span><i className="lvl-dot caution" />注意</span>
        </div>
      </section>

      <PinInspector board={board} pin={pin} pinned={!!pin && isPinned(pinned, boardId, pin.id)} onTogglePin={() => pin && togglePinned(boardId, pin.id)} />
    </div>
  )
}
