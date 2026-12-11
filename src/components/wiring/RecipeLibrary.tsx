import { useState, type ReactNode } from 'react'
import { Check, Plus, Search, X } from 'lucide-react'
import { GROUPS, RECIPES } from '../../data/peripherals'
import { Panel } from '../ui'

/** 分组 + 搜索的外设列表；单设备模式下点选，画布模式下点 + 添加 */
export default function RecipeLibrary({ activeId, onPick, mode, top, footer, expansions, onPickExpansion }: {
  activeId?: string
  onPick: (id: string) => void
  mode: 'select' | 'add'
  top?: ReactNode
  footer?: ReactNode
  /** 画布模式下的扩展板分组：只列出适配当前开发板的型号 */
  expansions?: { id: string; name: string; sub: string; active: boolean }[]
  onPickExpansion?: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  return (
    <Panel className="recipe-list" title="外设" extra={<span className="mono muted">{RECIPES.length}</span>} bodyClass="flush">
      <div className="list-search">
        <Search size={14} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="名称 / 型号 / 接口" aria-label="搜索外设" />
        {query && <button className="icon-btn xs" onClick={() => setQuery('')} aria-label="清除搜索"><X size={12} /></button>}
      </div>
      {top}
      <div className="recipe-scroll">
        {!!expansions?.length && (!q || expansions.some(e => `${e.name} 扩展板 底板`.toLowerCase().includes(q))) && (
          <section>
            <h3 className="recipe-group">扩展板 · 选择一块</h3>
            <ul>
              {expansions.filter(e => !q || `${e.name} 扩展板 底板`.toLowerCase().includes(q)).map(e => (
                <li key={e.id}>
                  <button className={e.active ? 'active' : ''} onClick={() => onPickExpansion?.(e.id)} aria-label={e.active ? `移除扩展板 ${e.name}` : `选择扩展板 ${e.name}`} aria-pressed={e.active}>
                    <span className="recipe-text"><b>{e.name}</b><small>{e.sub}</small></span>
                    {e.active ? <Check size={14} className="recipe-add" /> : <Plus size={14} className="recipe-add" />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {GROUPS.map(g => {
          const items = RECIPES.filter(r => r.group === g.id && (!q || `${r.name} ${r.part} ${r.keywords ?? ''}`.toLowerCase().includes(q)))
          if (!items.length) return null
          return (
            <section key={g.id}>
              <h3 className="recipe-group">{g.name}</h3>
              <ul>
                {items.map(r => (
                  <li key={r.id}>
                    <button className={r.id === activeId ? 'active' : ''} onClick={() => onPick(r.id)} aria-label={mode === 'add' ? `添加 ${r.name}` : r.name}>
                      <span className="recipe-text"><b>{r.name}</b><small>{r.part}</small></span>
                      {mode === 'add' && <Plus size={14} className="recipe-add" />}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {footer}
    </Panel>
  )
}
