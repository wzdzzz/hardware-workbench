import { useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { NEED_LABEL, type BusSignal, type Rail, type RoleNeed } from '../../data/peripherals'
import type { CustomModule } from '../../canvas/model'

const RAIL_LABEL: Record<Rail, string> = { '3V3': '3.3 V', '5V': '5 V', either: '3.3 V 或 5 V', ext: '外部供电' }

/** 下拉选项：普通需求 + 可与其它设备共用的总线信号 */
const KINDS: { value: string; label: string; need: RoleNeed; bus?: BusSignal }[] = [
  ...(['output', 'input', 'input-pullup', 'adc'] as RoleNeed[]).map(n => ({ value: n, label: NEED_LABEL[n], need: n })),
  { value: 'i2c.sda', label: 'I²C SDA（共用总线）', need: 'i2c', bus: 'i2c.sda' },
  { value: 'i2c.scl', label: 'I²C SCL（共用总线）', need: 'i2c', bus: 'i2c.scl' },
  { value: 'spi.mosi', label: 'SPI MOSI（共用总线）', need: 'output', bus: 'spi.mosi' },
  { value: 'spi.miso', label: 'SPI MISO（共用总线）', need: 'input', bus: 'spi.miso' },
  { value: 'spi.sck', label: 'SPI SCK（共用总线）', need: 'output', bus: 'spi.sck' },
]

/** 定义清单外的模块：名称、供电、信号脚 */
export default function CustomModuleForm({ onSubmit, onClose }: { onSubmit: (m: CustomModule) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [rail, setRail] = useState<Rail>('3V3')
  const [pins, setPins] = useState<{ name: string; kind: string }[]>([{ name: 'SIG', kind: 'output' }])
  const valid = name.trim() && pins.length && pins.every(p => p.name.trim()) && new Set(pins.map(p => p.name.trim())).size === pins.length

  return (
    <div className="info-overlay" onMouseDown={onClose}>
      <form
        className="modal panel"
        role="dialog"
        aria-modal="true"
        aria-label="自定义模块"
        onMouseDown={e => e.stopPropagation()}
        onSubmit={e => {
          e.preventDefault()
          if (!valid) return
          onSubmit({ name: name.trim(), rail, pins: pins.map((p, i) => { const k = KINDS.find(x => x.value === p.kind)!; return { id: `p${i + 1}`, name: p.name.trim(), need: k.need, ...(k.bus ? { bus: k.bus } : {}) } }) })
        }}
      >
        <header className="panel-head">
          <h2>自定义模块</h2>
          <div className="panel-extra"><button type="button" className="icon-btn sm" onClick={onClose} aria-label="关闭"><X size={14} /></button></div>
        </header>
        <div className="panel-body modal-body">
          <label className="form-row">名称<input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="例如：水泵驱动板" /></label>
          <label className="form-row">供电
            <select value={rail} onChange={e => setRail(e.target.value as Rail)}>
              {(Object.keys(RAIL_LABEL) as Rail[]).map(r => <option key={r} value={r}>{RAIL_LABEL[r]}</option>)}
            </select>
          </label>
          <h3 className="group-title">信号脚（VCC / GND 会自动加上）</h3>
          {pins.map((p, i) => (
            <div className="pin-def" key={i}>
              <input value={p.name} onChange={e => setPins(ps => ps.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} placeholder="脚名" aria-label={`第 ${i + 1} 个脚名`} />
              <select value={p.kind} onChange={e => setPins(ps => ps.map((x, k) => (k === i ? { ...x, kind: e.target.value } : x)))} aria-label={`第 ${i + 1} 个脚的需求`}>
                {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              <button type="button" className="icon-btn sm" onClick={() => setPins(ps => ps.filter((_, k) => k !== i))} disabled={pins.length === 1} aria-label="删除这个脚"><Trash2 size={13} /></button>
            </div>
          ))}
          <button type="button" className="text-btn" onClick={() => setPins(ps => [...ps, { name: '', kind: 'output' }])}><Plus size={12} />添加信号脚</button>
          {!valid && name && <p className="field-hint danger-text">脚名不能为空或重复。</p>}
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>取消</button>
          <button type="submit" className="btn primary" disabled={!valid}>放到画布</button>
        </footer>
      </form>
    </div>
  )
}
