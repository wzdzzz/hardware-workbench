import { useState } from 'react'
import { AlertTriangle, Copy, Info, Library, Pin, Wrench } from 'lucide-react'
import { boardById, pinByGpio } from '../../data/boards'
import { assignPins, checkAssignment, NEED_LABEL, PIN_TIPS, recipeById, supplyRows, type Recipe } from '../../data/peripherals'
import { singleSketch } from '../../canvas/sketch'
import { hintsFor, summarizeHints } from '../../canvas/hints'
import { usePinnedGpios } from '../../hooks/usePinnedPins'
import { recipeStore, revealPin, useBoardId } from '../../hooks/useWorkbench'
import { useStore } from '../../utils/store'
import { copyText, Panel } from '../ui'
import RecipeLibrary from './RecipeLibrary'

/** 开发板 ↔ 外设连线示意 */
function WiringDiagram({ recipe, pins, boardName, power }: { recipe: Recipe; pins: Record<string, number>; boardName: string; power: [string, string][] }) {
  const rows: { left: string; right: string; signal: boolean }[] = [
    ...power.map(([dev, board]) => ({ left: board, right: dev, signal: false })),
    ...recipe.roles.map(r => ({ left: `GPIO${pins[r.id]}`, right: r.name, signal: true })),
  ]
  const H = 70 + rows.length * 48
  return (
    <svg className="figure-svg wiring-svg" viewBox={`0 0 600 ${H}`} role="img" aria-label="接线示意">
      <rect className="chip-box" x={30} y={20} width={180} height={H - 40} rx={8} />
      <text className="part-label" x={120} y={44} textAnchor="middle">{boardName}</text>
      <rect className="chip-box periph" x={390} y={20} width={180} height={H - 40} rx={8} />
      <text className="part-label" x={480} y={44} textAnchor="middle">{recipe.name}</text>
      {rows.map((r, i) => {
        const y = 80 + i * 48
        const cls = r.signal ? 'signal' : r.left === 'GND' ? 'gnd' : 'pwr'
        return (
          <g key={`${r.left}-${r.right}`} className={`wire-row ${cls}`}>
            <circle cx={210} cy={y} r={5} />
            <circle cx={390} cy={y} r={5} />
            <path d={`M215 ${y}C300 ${y} 300 ${y} 385 ${y}`} />
            <text className="pin-name" x={196} y={y + 4} textAnchor="end">{r.left}</text>
            <text className="pin-name" x={404} y={y + 4}>{r.right}</text>
          </g>
        )
      })}
    </svg>
  )
}

export default function SingleDevice() {
  const boardId = useBoardId()
  const board = boardById(boardId)
  const recipeId = useStore(recipeStore)
  const recipe = recipeById(recipeId)
  const pinnedGpios = usePinnedGpios(board)
  const [overrides, setOverrides] = useState<Record<string, Record<string, number>>>({})

  const key = `${boardId}:${recipe.id}`
  const pins = assignPins(board, recipe, pinnedGpios, overrides[key])
  const issues = checkAssignment(board, recipe, pins)
  const code = singleSketch(board, recipe, pins)
  const fromPinned = (gpio: number) => pinnedGpios.includes(gpio)

  return (
    <div className="wiring">
      <RecipeLibrary
        mode="select"
        activeId={recipe.id}
        onPick={id => recipeStore.set(id)}
        footer={<p className="clip-tip"><Pin size={12} /> 当前板暂存了 {pinnedGpios.length} 个引脚，会按顺序优先填入合适的信号角色。</p>}
      />

      <div className="wiring-center">
        <Panel title={`${recipe.name} · 接线`} extra={<span className="muted">{recipe.part}</span>} bodyClass="figure-body">
          <p className="recipe-desc">{recipe.desc}</p>
          <WiringDiagram recipe={recipe} pins={pins} boardName={board.name} power={supplyRows(board, recipe)} />
        </Panel>
        <Panel title="信号引脚">
          <div className="role-grid">
            {recipe.roles.map(role => {
              const gpio = pins[role.id]
              const pin = pinByGpio(board, gpio)
              // 同一外设其它信号已用的脚视为占用
              const used = new Map(recipe.roles.filter(r => r.id !== role.id).map(r => [pins[r.id], r.name] as [number, string]))
              const hints = hintsFor(board, { kind: 'signal', role }, { used })
              const rec = summarizeHints(board, hints).recommended
              return (
                <div key={role.id} className="role">
                  <label htmlFor={`role-${role.id}`}>{role.name}<small>{role.bus ? `${role.bus.split('.')[0].toUpperCase()} 总线 · ` : ''}{NEED_LABEL[role.need]}{role.critical ? ' · 防误动作' : ''}</small></label>
                  <select id={`role-${role.id}`} value={gpio} onChange={e => setOverrides(o => ({ ...o, [key]: { ...o[key], [role.id]: Number(e.target.value) } }))}>
                    {board.pins.filter(p => p.gpio !== undefined).map(p => {
                      const h = hints.get(p.id)
                      const mark = h?.tier === 'recommended' ? ' · 推荐' : h?.tier === 'avoid' ? ` · 避免：${h.reason.split('：')[0]}` : ''
                      return <option key={p.id} value={p.gpio}>GPIO{p.gpio}{fromPinned(p.gpio!) ? ' ★暂存' : ''}{mark}</option>
                    })}
                  </select>
                  {PIN_TIPS[recipe.id]?.[role.id] && <p className="role-tip">{PIN_TIPS[recipe.id][role.id]}</p>}
                  <p className="role-rec"><b>推荐</b> <span className="mono">{rec.length ? rec.slice(0, 6).map(g => `GPIO${g}`).join(' ') : '没有完全合适的空闲引脚'}</span></p>
                  {pin && <button className="text-btn" onClick={() => revealPin(boardId, pin.id)}>在图谱中查看</button>}
                </div>
              )
            })}
          </div>
          {overrides[key] && <button className="text-btn" onClick={() => setOverrides(o => { const n = { ...o }; delete n[key]; return n })}>← 恢复自动分配</button>}
        </Panel>
      </div>

      <div className="wiring-right">
        <Panel title="检查" className="checks">
          {issues.filter(i => i.level !== 'info').length === 0 && <p className="callout ok"><Info size={14} />引脚选择没有发现冲突。</p>}
          {issues.map(i => <p key={i.text} className={`callout ${i.level}`}>{i.level === 'info' ? <Info size={14} /> : <AlertTriangle size={14} />}{i.text}</p>)}
          <h3 className="group-title"><Library size={13} />Arduino 库</h3>
          <p className="libs">{recipe.libs.length ? recipe.libs.map(l => <code key={l}>{l}</code>) : <span className="muted">只用 arduino-esp32 3.x 核心自带库</span>}</p>
          <h3 className="group-title"><Wrench size={13} />元件</h3>
          <ul className="note-list">{recipe.parts.map(p => <li key={p}>{p}</li>)}</ul>
          <h3 className="group-title">注意</h3>
          <ul className="note-list">{recipe.notes(board).map(n => <li key={n}>{n}</li>)}</ul>
        </Panel>
        <Panel title="Arduino 代码" className="code-panel" extra={<button className="text-btn" onClick={() => copyText(code, '已复制代码')}><Copy size={12} />复制</button>} bodyClass="flush">
          <pre className="code">{code}</pre>
        </Panel>
      </div>
    </div>
  )
}
