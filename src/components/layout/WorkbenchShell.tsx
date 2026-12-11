import { useState, type ReactNode } from 'react'
import { Activity, Calculator, Cable, Cpu, PanelLeftClose, PanelLeftOpen, Pin, Search } from 'lucide-react'
import { BOARDS, boardById } from '../../data/boards'
import { usePinnedPins } from '../../hooks/usePinnedPins'
import { useSerialPort } from '../../hooks/useSerialPort'
import { boardStore, isTyping, navigate, useBoardId, useHotkey, type Module, type Route } from '../../hooks/useWorkbench'
import { createStore, useStore } from '../../utils/store'
import { Kbd, Toaster } from '../ui'
import CommandPalette from './CommandPalette'
import PinClip from './PinClip'

// 接线画布是首页，排第一（快捷键 1）
const NAV: { id: Module; name: string; sub: string; icon: typeof Cpu }[] = [
  { id: 'wiring', name: '外设接线', sub: 'Wiring', icon: Cable },
  { id: 'atlas', name: '板卡图谱', sub: 'Board Atlas', icon: Cpu },
  { id: 'lab', name: '电路实验室', sub: 'Circuit Lab', icon: Calculator },
  { id: 'scope', name: '串口示波器', sub: 'Live Scope', icon: Activity },
]

/** 侧边栏收起成图标栏（按浏览器记住） */
const navCollapsedStore = createStore<boolean>(false, 'hw.navCollapsed')

const STATUS_TEXT = { idle: '未连接', connecting: '连接中…', connected: '已连接', mock: '模拟信号' }

export default function WorkbenchShell({ route, children }: { route: Route; children: ReactNode }) {
  const boardId = useBoardId()
  const board = boardById(boardId)
  const pinned = usePinnedPins()
  const session = useSerialPort()
  const [palette, setPalette] = useState(false)
  const [clipOpen, setClipOpen] = useState(true)
  const navCollapsed = useStore(navCollapsedStore)

  useHotkey(e => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k', e => { e.preventDefault(); setPalette(p => !p) })
  useHotkey(e => !isTyping(e) && !e.ctrlKey && !e.metaKey && !e.altKey && ['1', '2', '3', '4'].includes(e.key), e => navigate(NAV[Number(e.key) - 1].id))

  const showClip = clipOpen && pinned.length > 0

  return (
    <div className={`app ${showClip ? 'with-clip' : ''} ${navCollapsed ? 'nav-collapsed' : ''}`}>
      <nav className="sidenav" aria-label="模块">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M12 2v5M12 17v5M2 12h5M17 12h5" /></svg>
          </span>
          <span className="brand-text"><b>WORKBENCH</b><small>硬件工作台</small></span>
        </div>
        <ul>
          {NAV.map((n, i) => (
            <li key={n.id}>
              <a href={n.id === 'lab' ? `#/lab/${route.tool}` : `#/${n.id}`} className={route.module === n.id ? 'active' : ''} title={navCollapsed ? `${n.name}（${i + 1}）` : undefined} aria-current={route.module === n.id ? 'page' : undefined}>
                <n.icon size={17} />
                <span><b>{n.name}</b><small>{n.sub}</small></span>
                <Kbd>{i + 1}</Kbd>
              </a>
            </li>
          ))}
        </ul>
        <div className="sidenav-foot">
          <p>纯前端，本地运行。串口仅在 Chrome / Edge 可用。</p>
          <button className="icon-btn nav-toggle" onClick={() => navCollapsedStore.set(c => !c)} aria-label={navCollapsed ? '展开侧边栏' : '收起侧边栏'} aria-expanded={!navCollapsed} title={navCollapsed ? '展开侧边栏' : '收起侧边栏'}>
            {navCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      </nav>

      <header className="topbar">
        <label className="board-select">
          <span className="sr-only">当前开发板</span>
          <Cpu size={15} />
          <select value={boardId} onChange={e => boardStore.set(e.target.value)}>
            {BOARDS.map(b => <option key={b.id} value={b.id}>{b.name} · {b.variant}</option>)}
          </select>
        </label>
        <span className="topbar-spec mono">{board.chipModel} · {board.specs.usableGpioCount} GPIO · {board.specs.operatingVoltage}</span>

        <button className="search-trigger" onClick={() => setPalette(true)}>
          <Search size={15} />
          <span>搜索引脚、计算器、外设…</span>
          <Kbd>Ctrl K</Kbd>
        </button>

        <a className={`serial-chip ${session.status}`} href="#/scope" title="串口状态">
          <i />
          <span>{STATUS_TEXT[session.status]}</span>
          {session.status === 'connected' && <span className="mono">{session.baud}</span>}
        </a>

        <button className={`icon-btn clip-toggle ${showClip ? 'active' : ''}`} onClick={() => setClipOpen(o => !o)} aria-label="引脚暂存栏" title={pinned.length ? '显示/隐藏引脚暂存栏' : '在图谱中点“固定”把引脚放进暂存栏'} disabled={!pinned.length}>
          <Pin size={16} />
          {pinned.length > 0 && <b className="mono">{pinned.length}</b>}
        </button>
      </header>

      <main className="main">{children}</main>

      {showClip && <PinClip onClose={() => setClipOpen(false)} />}
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <Toaster />
    </div>
  )
}
