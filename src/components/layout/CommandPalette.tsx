import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Activity, Calculator, Cable, Cpu, CornerDownLeft, Download, Play, Plug, Search, Trash2 } from 'lucide-react'
import { BOARDS, primaryKind, WARNING_META } from '../../data/boards'
import { GROUPS, RECIPES } from '../../data/peripherals'
import { clearPinned } from '../../hooks/usePinnedPins'
import { serial } from '../../hooks/useSerialPort'
import { boardStore, navigate, recipeStore, revealPin, useBoardId } from '../../hooks/useWorkbench'
import { Kbd } from '../ui'

interface Item { id: string; group: string; title: string; sub?: string; hay: string; icon: ReactNode; rank: number; run: () => void }

/** 打分：所有关键词都要命中；标题前缀命中、当前板卡的引脚排在前面 */
function score(item: Item, terms: string[]): number {
  if (!terms.length) return item.rank
  const title = item.title.toLowerCase()
  let s = item.rank
  for (const t of terms) {
    if (!item.hay.includes(t)) return -1
    if (title === t || title === `gpio${t}`) s += 40
    else if (title.startsWith(t) || title.startsWith(`gpio${t}`)) s += 20
    else if (title.includes(t)) s += 8
  }
  return s
}

export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const boardId = useBoardId()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const items = useMemo<Item[]>(() => {
    const out: Item[] = []
    const add = (i: Omit<Item, 'hay'> & { keywords?: string }) => out.push({ ...i, hay: `${i.title} ${i.sub ?? ''} ${i.keywords ?? ''}`.toLowerCase() })
    add({ id: 'm-atlas', group: '模块', title: '板卡图谱', sub: '引脚复用、启动脚与接线陷阱', keywords: 'atlas pin board 引脚', icon: <Cpu size={15} />, rank: 30, run: () => navigate('atlas') })
    add({ id: 'm-scope', group: '模块', title: '串口示波器', sub: 'Web Serial 实时曲线与终端', keywords: 'scope serial 串口 示波器 uart', icon: <Activity size={15} />, rank: 30, run: () => navigate('scope') })
    add({ id: 'm-wiring', group: '模块', title: '外设接线', sub: `${RECIPES.length} 种外设的接线与代码`, keywords: 'wiring 接线 代码', icon: <Cable size={15} />, rank: 30, run: () => navigate('wiring') })
    const tools = [
      ['battery', '电池续航计算器', '深睡电流、唤醒周期、LDO 静态电流', 'battery 续航 功耗 deep sleep 电池'],
      ['adc', 'ADC 分压计算器', 'E24/E96 电阻对、漏电流、滤波电容', 'adc divider 分压 电阻'],
      ['pwm', 'PWM / 蜂鸣器', '频率、占空比、LEDC 位宽、试听', 'pwm ledc buzzer 蜂鸣器 舵机 servo'],
      ['resistor', '电阻解码器', '贴片丝印、EIA-96、色环', 'resistor smd 色环 丝印 eia'],
    ] as const
    for (const [id, title, sub, kw] of tools) add({ id: `t-${id}`, group: '电路实验室', title, sub, keywords: kw, icon: <Calculator size={15} />, rank: 25, run: () => navigate('lab', id) })
    for (const r of RECIPES) add({ id: `r-${r.id}`, group: `外设 · ${GROUPS.find(g => g.id === r.group)?.name}`, title: r.name, sub: r.part, keywords: `${r.desc} ${r.keywords ?? ''}`, icon: <Cable size={15} />, rank: 20, run: () => { recipeStore.set(r.id); navigate('wiring') } })
    add({ id: 'a-connect', group: '操作', title: '连接串口', sub: `波特率 ${serial.get().baud}`, keywords: 'connect serial 连接', icon: <Plug size={15} />, rank: 15, run: () => { navigate('scope'); void serial.connect() } })
    add({ id: 'a-mock', group: '操作', title: '启动模拟信号', sub: '无硬件体验示波器', keywords: 'mock demo 模拟', icon: <Play size={15} />, rank: 15, run: () => { navigate('scope'); serial.startMock() } })
    add({ id: 'a-csv', group: '操作', title: '导出示波器 CSV', keywords: 'export csv 导出', icon: <Download size={15} />, rank: 12, run: () => serial.exportCSV() })
    add({ id: 'a-clear', group: '操作', title: '清空引脚暂存栏', keywords: 'clear pinned 清空', icon: <Trash2 size={15} />, rank: 10, run: () => clearPinned() })
    for (const b of BOARDS) {
      if (b.id !== boardId) add({ id: `b-${b.id}`, group: '开发板', title: `切换到 ${b.name}`, sub: b.variant, keywords: b.chipModel, icon: <Cpu size={15} />, rank: 18, run: () => boardStore.set(b.id) })
      for (const p of b.pins) {
        const f = p.functions
        const fns = [f.adc, f.dac, f.touch, f.spi, f.i2c, f.uart, f.usb, f.jtag].filter(Boolean).join(' · ')
        add({
          id: `p-${b.id}-${p.id}`,
          group: b.id === boardId ? '引脚 · 当前板' : `引脚 · ${b.name}`,
          title: p.gpio !== undefined ? `GPIO${p.gpio}` : p.label,
          sub: [fns, b.id === boardId ? '' : b.name].filter(Boolean).join(' — ') || p.note,
          keywords: `${p.label} ${p.warnings.map(w => WARNING_META[w.type].name).join(' ')} ${b.name}`,
          icon: <i className={`kind-dot ${primaryKind(p)}`} />,
          rank: b.id === boardId ? 6 : 0,
          run: () => revealPin(b.id, p.id),
        })
      }
    }
    return out
  }, [boardId])

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return items.map(i => ({ i, s: score(i, terms) })).filter(x => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 60).map(x => x.i)
  }, [items, query])

  const run = (item: Item | undefined) => { if (!item) return; onClose(); item.run() }
  const move = (d: number) => {
    const next = (active + d + results.length) % Math.max(results.length, 1)
    setActive(next)
    listRef.current?.querySelector(`[data-idx="${next}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="全局搜索" onMouseDown={e => e.stopPropagation()}>
        <div className="palette-input">
          <Search size={16} />
          <input
            autoFocus
            value={query}
            placeholder="GPIO 号、功能（sda、adc1、dac）、计算器、外设…"
            onChange={e => { setQuery(e.target.value); setActive(0) }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
              else if (e.key === 'Enter') { e.preventDefault(); run(results[active]) }
              else if (e.key === 'Escape') { e.preventDefault(); onClose() }
            }}
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul className="palette-list" ref={listRef} role="listbox">
          {results.map((item, idx) => (
            <li key={item.id} data-idx={idx} role="option" aria-selected={idx === active} className={idx === active ? 'active' : ''} onMouseMove={() => setActive(idx)} onClick={() => run(item)}>
              <span className="palette-icon">{item.icon}</span>
              <span className="palette-text"><b>{item.title}</b>{item.sub && <small>{item.sub}</small>}</span>
              <span className="palette-group">{item.group}</span>
              {idx === active && <CornerDownLeft size={13} className="palette-enter" />}
            </li>
          ))}
          {!results.length && <li className="palette-empty">没有匹配项</li>}
        </ul>
      </div>
    </div>
  )
}
