import { useEffect, useMemo, useRef, useState } from 'react'
import { Eraser, FileDown, FileUp, LayoutGrid, MoveHorizontal, Puzzle, ScanEye, Trash2, Unplug, Wand2 } from 'lucide-react'
import { boardById, BOARDS } from '../../data/boards'
import { autoWire } from '../../canvas/autowire'
import { checkCanvas, type CanvasIssue } from '../../canvas/checks'
import { arrange, EXP_MARGIN, placeDevice, placeNew, shiftForExpansion } from '../../canvas/layout'
import { expansionsFor, setExpansionV, withExpansion, type ExpV } from '../../canvas/expansion'
import { deviceAddr, deviceLabel, deviceSpec, disconnectDevice, setDeviceAddr, type CustomModule } from '../../canvas/model'
import { addDevice, canvasStore, clearDoc, deleteDevice, deleteWire, exportCanvas, parseCanvas, updateCanvas, useCanvas } from '../../canvas/store'
import { hex } from '../../data/peripherals'
import { usePinnedGpios } from '../../hooks/usePinnedPins'
import { boardStore, isTyping, useBoardId, useHotkey } from '../../hooks/useWorkbench'
import { Panel, toast } from '../ui'
import CanvasSidebar, { downloadText } from './CanvasSidebar'
import CanvasMenu, { type MenuItem } from './CanvasMenu'
import CanvasStage, { type MenuTarget, type Selection } from './CanvasStage'
import CustomModuleForm from './CustomModuleForm'
import RecipeLibrary from './RecipeLibrary'

export default function CanvasView() {
  const boardId = useBoardId()
  const board = boardById(boardId)
  const doc = useCanvas(boardId)
  const pinned = usePinnedGpios(board)
  // 选中与高亮都记住所属板卡：每块板的 uid 都从 d1 开始，切换板卡后不能沿用，否则 Delete 会删到另一块板上的同名设备
  const [selState, setSelState] = useState<{ boardId: string; selection: Selection; focus: { uid?: string; wireIds?: string[] } | null }>({ boardId, selection: null, focus: null })
  const selection = selState.boardId === boardId ? selState.selection : null
  const focus = selState.boardId === boardId ? selState.focus : null
  const setSelection = (s: Selection) => setSelState(prev => ({ boardId, selection: s, focus: prev.boardId === boardId ? prev.focus : null }))
  const setFocus = (f: { uid?: string; wireIds?: string[] } | null) => setSelState(prev => ({ boardId, selection: prev.boardId === boardId ? prev.selection : null, focus: f }))
  const [customOpen, setCustomOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [layoutNonce, setLayoutNonce] = useState(0)
  // 菜单记住打开时的板卡：切换板卡后不再显示，避免操作落到另一块板上同 uid 的设备
  const [menuState, setMenu] = useState<{ boardId: string; target: MenuTarget; x: number; y: number } | null>(null)
  // 菜单开着时设备被删掉（例如按了 Delete），菜单随之消失；状态也要清掉，否则新设备复用同一个 uid 时菜单会重新冒出来
  const targetGone = (m: typeof menuState) => m?.target.kind === 'device' && !doc.devices.some(d => d.uid === (m.target as { uid: string }).uid)
  const menu = menuState?.boardId === boardId && !targetGone(menuState) ? menuState : null
  useEffect(() => { if (targetGone(menuState)) setMenu(null) })
  // 换板时直接丢弃菜单，切回原板也不会再冒出来
  useEffect(() => { setMenu(m => (m && m.boardId !== boardId ? null : m)) }, [boardId])

  // 高亮查看同样记住板卡；设备被删掉后自动结束
  const [spotState, setSpot] = useState<{ boardId: string; uid: string } | null>(null)
  const spotlight = spotState?.boardId === boardId && doc.devices.some(d => d.uid === spotState.uid) ? spotState.uid : null
  const toggleSpot = (uid: string | null) => setSpot(uid && uid !== spotlight ? { boardId, uid } : null)
  // 菜单开着时 Esc 只关菜单
  useHotkey(e => e.key === 'Escape' && !!spotlight && !menu, () => setSpot(null))

  const issues = useMemo(() => checkCanvas(board, doc), [board, doc])
  const badWires = useMemo(() => new Set(issues.filter(i => i.level === 'danger').flatMap(i => i.wireIds ?? [])), [issues])

  const add = (source: { recipeId: string } | { custom: CustomModule }) => {
    const { x, y } = placeNew(board, doc.devices, !!doc.expansion)
    const uid = addDevice(boardId, source, x, y)
    setSelection({ kind: 'device', uid })
  }

  const removeSelected = () => {
    if (selection?.kind === 'wire') deleteWire(boardId, selection.id)
    if (selection?.kind === 'device') deleteDevice(boardId, selection.uid)
    setSelection(null)
    setFocus(null)
  }
  useHotkey(e => (e.key === 'Delete' || e.key === 'Backspace') && !isTyping(e) && !!selection, e => { e.preventDefault(); removeSelected() })

  const importFile = async (file: File) => {
    const r = parseCanvas(await file.text(), BOARDS)
    if (!r.ok) { toast(`导入失败：${r.error}`); return }
    const existing = canvasStore.get()[r.doc.boardId]
    if (existing?.devices.length && !window.confirm(`导入会覆盖 ${boardById(r.doc.boardId).name} 现有的画布（${existing.devices.length} 个设备），继续吗？`)) return
    canvasStore.set(all => ({ ...all, [r.doc.boardId]: r.doc }))
    boardStore.set(r.doc.boardId)
    setSelection(null)
    toast(`已导入 ${boardById(r.doc.boardId).name} 的画布`)
  }

  // 装上 / 替换 / 移除扩展板；装上或移除时设备整体平移，给三针组让位
  const pickExpansion = (id: string | null) => {
    const expWires = doc.wires.filter(w => w.a.kind === 'exp' || w.b.kind === 'exp').length
    if (id === null && expWires && !window.confirm(`移除扩展板会删除 ${expWires} 根接在三针组上的连线，继续吗？`)) return
    updateCanvas(boardId, d => {
      const had = !!d.expansion
      const next = withExpansion(d, board, id)
      return had === !!next.expansion ? next : shiftForExpansion(next, next.expansion ? EXP_MARGIN : -EXP_MARGIN)
    })
    setLayoutNonce(n => n + 1)
  }
  const setV = (v: ExpV) => updateCanvas(boardId, d => setExpansionV(d, v))

  const wireAll = () => updateCanvas(boardId, d => autoWire(board, d, pinned))
  const tidy = () => { updateCanvas(boardId, d => arrange(board, d)); setLayoutNonce(n => n + 1) }
  const clearWires = () => { if (window.confirm(`清空全部 ${doc.wires.length} 根连线？`)) updateCanvas(boardId, d => ({ ...d, wires: [] })) }

  const menuItems = (t: MenuTarget): MenuItem[] => t.kind === 'device'
    ? [
      { label: spotlight === t.uid ? '退出高亮' : '高亮查看', icon: <ScanEye size={13} />, onClick: () => toggleSpot(t.uid) },
      { label: '自动连线（此设备）', divider: true, icon: <Wand2 size={13} />, onClick: () => updateCanvas(boardId, d => autoWire(board, d, pinned, new Set([t.uid]))) },
      { label: '断开所有连线', icon: <Unplug size={13} />, onClick: () => updateCanvas(boardId, d => disconnectDevice(d, t.uid)) },
      { label: '移到合适的一侧', icon: <MoveHorizontal size={13} />, onClick: () => { updateCanvas(boardId, d => placeDevice(board, d, t.uid)); setLayoutNonce(n => n + 1) } },
      { label: '删除', icon: <Trash2 size={13} />, danger: true, divider: true, onClick: () => { deleteDevice(boardId, t.uid); setSelection(null) } },
    ]
    : [
      { label: '全局自动连线', icon: <Wand2 size={13} />, disabled: !doc.devices.length, onClick: wireAll },
      { label: '整理布局', icon: <LayoutGrid size={13} />, disabled: !doc.devices.length, onClick: tidy },
      { label: '清空连线', icon: <Unplug size={13} />, danger: true, divider: true, disabled: !doc.wires.length, onClick: clearWires },
      ...(doc.expansion ? [{ label: '移除扩展板', icon: <Trash2 size={13} />, danger: true, onClick: () => pickExpansion(null) }] : []),
    ]

  const selectedDevice = selection?.kind === 'device' ? doc.devices.find(d => d.uid === selection.uid) : undefined
  const selectedSpec = selectedDevice && deviceSpec(selectedDevice)
  const setAddr = (uid: string, addr: number) => updateCanvas(boardId, d => setDeviceAddr(d, uid, addr))

  return (
    <div className="wiring canvas-mode">
      <RecipeLibrary
        mode="add"
        onPick={id => add({ recipeId: id })}
        expansions={expansionsFor(boardId).map(e => ({ id: e.id, name: e.name, sub: e.regulator ?? '无稳压 · 电源沿用开发板', active: doc.expansion?.id === e.id }))}
        onPickExpansion={id => pickExpansion(doc.expansion?.id === id ? null : id)}
        top={<button className="custom-add" onClick={() => setCustomOpen(true)}><Puzzle size={14} />自定义模块…</button>}
      />

      <Panel
        className="canvas-panel"
        title={<span className="canvas-tools">
          <button className="btn primary sm" onClick={wireAll} disabled={!doc.devices.length}><Wand2 size={13} />自动连线</button>
          <button className="btn sm" onClick={tidy} disabled={!doc.devices.length} title="设备移到所接排针较多的一侧并按高度排列"><LayoutGrid size={13} />整理布局</button>
          <button className="btn sm" onClick={clearWires} disabled={!doc.wires.length}><Unplug size={13} />清空连线</button>
          <button className="btn sm" onClick={() => { if (!window.confirm(`清空画布上的 ${doc.devices.length} 个设备和全部连线？${doc.expansion ? '（扩展板保留）' : ''}`)) return; updateCanvas(boardId, clearDoc); setSelection(null) }} disabled={!doc.devices.length}><Eraser size={13} />清空画布</button>
          <button className="btn sm" onClick={() => downloadText(`canvas-${boardId}.json`, exportCanvas(doc), 'application/json')} disabled={!doc.devices.length && !doc.expansion}><FileDown size={13} />导出</button>
          <button className="btn sm" onClick={() => fileRef.current?.click()}><FileUp size={13} />导入</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = '' }} />
        </span>}
        extra={selection && <span className="sel-hint">
          {selection.kind === 'device' && selectedDevice ? deviceLabel(doc, selectedDevice) : '1 根连线'}
          {selectedDevice && selectedSpec?.i2cAddr && selectedSpec.i2cAddr.length > 1 && (
            <select className="addr-select" aria-label="I²C 地址" value={deviceAddr(selectedDevice)} onChange={e => setAddr(selectedDevice.uid, Number(e.target.value))}>
              {selectedSpec.i2cAddr.map((a, i) => <option key={a} value={a}>{hex(a)}{selectedSpec.addrHow?.[i] ? ` · ${selectedSpec.addrHow[i]}` : ''}</option>)}
            </select>
          )}
          <button className="icon-btn sm" onClick={removeSelected} aria-label="删除选中项" title="删除（Delete）"><Trash2 size={13} /></button>
        </span>}
        bodyClass="flush"
      >
        <CanvasStage board={board} doc={doc} spotlight={spotlight} onSpotlight={toggleSpot} layoutNonce={layoutNonce} onSetV={setV} onMenu={(target, x, y) => setMenu({ boardId, target, x, y })} badWires={badWires} focus={focus} selection={selection} onSelect={s => { setSelection(s); setFocus(null) }} />
      </Panel>

      <CanvasSidebar
        board={board}
        doc={doc}
        issues={issues}
        onFix={f => { setAddr(f.uid, f.addr); const d = doc.devices.find(v => v.uid === f.uid); toast(`${d ? deviceLabel(doc, d) : '设备'} 已改成 ${hex(f.addr)}，记得改模块上的跳线`) }}
        onFocus={(i: CanvasIssue) => {
          setFocus({ uid: i.uid, wireIds: i.wireIds })
          setSelection(i.wireIds?.length === 1 ? { kind: 'wire', id: i.wireIds[0] } : i.uid ? { kind: 'device', uid: i.uid } : null)
        }}
      />

      {menu && (
        <CanvasMenu
          x={menu.x}
          y={menu.y}
          title={menu.target.kind === 'device' ? (() => { const t = menu.target; const d = doc.devices.find(v => v.uid === t.uid); return d ? deviceLabel(doc, d) : undefined })() : board.name}
          items={menuItems(menu.target)}
          onClose={() => setMenu(null)}
        />
      )}
      {customOpen && <CustomModuleForm onClose={() => setCustomOpen(false)} onSubmit={m => { add({ custom: m }); setCustomOpen(false) }} />}
    </div>
  )
}
