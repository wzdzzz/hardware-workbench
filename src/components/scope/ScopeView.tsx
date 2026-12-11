import { useEffect, useState } from 'react'
import { Download, Eraser, Pause, Play, Plug, PlugZap, RotateCcw, Square, Waves } from 'lucide-react'
import { BAUD_RATES, serial, useSerialPort } from '../../hooks/useSerialPort'
import type { MockFormat } from '../../utils/mockSignal'
import { Panel, Segmented } from '../ui'
import SerialConsole from './SerialConsole'
import SerialScope, { CHANNEL_COLORS, type CursorInfo } from './SerialScope'

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.abs(v) >= 1000 ? v.toFixed(0) : +v.toPrecision(5))

/** 每 150 ms 刷新一次通道最新值，避免高频重渲染 */
function useTicker(ms: number) {
  const [, setN] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => setN(n => n + 1), ms)
    return () => window.clearInterval(id)
  }, [ms])
}

function ChannelList({ channels, hidden, toggle, cursor }: { channels: string[]; hidden: Set<string>; toggle: (n: string) => void; cursor: CursorInfo }) {
  useTicker(150)
  const hovering = cursor.x !== null
  return (
    <ul className="channels">
      {channels.map((name, i) => {
        const value = hovering ? cursor.values[i] : serial.ring.latest(name)
        return (
          <li key={name}>
            <button className={hidden.has(name) ? 'off' : ''} onClick={() => toggle(name)} aria-pressed={!hidden.has(name)} title="点击显示/隐藏">
              <i style={{ background: CHANNEL_COLORS[i % CHANNEL_COLORS.length] }} />
              <span>{name}</span>
              <b className="mono">{fmt(value)}</b>
            </button>
          </li>
        )
      })}
      {!channels.length && <li className="empty">暂无通道</li>}
    </ul>
  )
}

export default function ScopeView() {
  const s = useSerialPort()
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [windowS, setWindowS] = useState<number | null>(10)
  const [cursor, setCursor] = useState<CursorInfo>({ x: null, values: [], marker: null })
  const busy = s.status === 'connecting'
  const live = s.status === 'connected' || s.status === 'mock'

  const toggle = (name: string) => setHidden(h => { const n = new Set(h); if (n.has(name)) n.delete(name); else n.add(name); return n })

  return (
    <div className="scope">
      <div className="toolbar">
        <div className="tb-group">
          <select value={s.baud} onChange={e => serial.setBaud(Number(e.target.value))} disabled={s.status === 'connected'} aria-label="波特率">
            {BAUD_RATES.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          {s.status === 'connected'
            ? <button className="btn" onClick={() => serial.disconnect()}><PlugZap size={14} />断开</button>
            : <button className="btn primary" onClick={() => serial.connect()} disabled={busy || s.status === 'mock' || !serial.supported} title={serial.supported ? '' : '需要 Chrome / Edge'}><Plug size={14} />{busy ? '连接中…' : '连接串口'}</button>}
          <button className="btn" onClick={() => serial.resetBoard()} disabled={s.status !== 'connected'} title="通过 RTS 拉低 EN 复位 ESP32"><RotateCcw size={14} />复位板子</button>
        </div>
        <div className="tb-group">
          {s.status === 'mock'
            ? <button className="btn active" onClick={() => serial.stopMock()}><Square size={13} />停止模拟</button>
            : <button className="btn" onClick={() => serial.startMock()} disabled={s.status === 'connected'}><Waves size={14} />模拟信号演示</button>}
          <select value={s.mockFormat} onChange={e => serial.setMockFormat(e.target.value as MockFormat)} aria-label="模拟输出格式" title="模拟信号的输出格式，用来验证三种解析器">
            <option value="kv">key:value</option>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
          </select>
        </div>
        <div className="tb-group">
          <button className={`btn ${s.capturing ? '' : 'warn'}`} onClick={() => serial.setCapturing(!s.capturing)}>{s.capturing ? <Pause size={14} /> : <Play size={14} />}{s.capturing ? '暂停捕获' : '继续捕获'}</button>
          <Segmented size="sm" label="时间窗" value={windowS ?? 0} onChange={v => setWindowS(v || null)} options={[{ value: 5, label: '5s' }, { value: 10, label: '10s' }, { value: 30, label: '30s' }, { value: 0, label: '全部' }]} />
          <button className="btn" onClick={() => serial.exportCSV()} disabled={!s.channels.length}><Download size={14} />导出 CSV</button>
          <button className="icon-btn" onClick={() => { serial.clearData(); setHidden(new Set()) }} aria-label="清空曲线" title="清空曲线"><Eraser size={15} /></button>
        </div>
        {!serial.supported && <span className="tb-note">当前浏览器不支持 Web Serial，只能用模拟信号</span>}
        {s.status === 'connected' && <span className="tb-note ok mono">{s.portLabel} @ {s.baud}</span>}
      </div>

      <div className="scope-main">
        <Panel className="plot-panel" title={<>实时曲线 <span className={`live-dot ${live && s.capturing ? 'on' : ''}`} /></>} extra={<span className="mono muted">{serial.ring.capacity} 点/通道 · 点击放置参考游标 A</span>} bodyClass="flush">
          <SerialScope channels={s.channels} hidden={hidden} windowS={windowS} onCursor={setCursor} />
          {!s.channels.length && (
            <div className="scope-empty">
              <Waves size={28} />
              <p>{live ? '已在接收，但还没有可解析的数值行' : '连接串口，或先点“模拟信号演示”'}</p>
              <small>每行一组数据即可：<code>temp:26.5, bat:4.12</code> · <code>26.5,4.12</code> · <code>{'{"ax":0.12}'}</code></small>
            </div>
          )}
        </Panel>
        <Panel className="side-panel" title="通道">
          <ChannelList channels={s.channels} hidden={hidden} toggle={toggle} cursor={cursor} />
          <h3 className="group-title">游标测量</h3>
          <dl className="kv">
            <div><dt>游标 T</dt><dd className="mono">{cursor.x !== null ? `${cursor.x.toFixed(3)} s` : '—'}</dd></div>
            <div><dt>参考 A</dt><dd className="mono">{cursor.marker !== null ? `${cursor.marker.toFixed(3)} s` : '点击曲线放置'}</dd></div>
            <div><dt>ΔT</dt><dd className="mono copper">{cursor.x !== null && cursor.marker !== null ? `${((cursor.x - cursor.marker) * 1000).toFixed(1)} ms` : '—'}</dd></div>
            <div><dt>1/ΔT</dt><dd className="mono">{cursor.x !== null && cursor.marker !== null && cursor.x !== cursor.marker ? `${(1 / Math.abs(cursor.x - cursor.marker)).toFixed(2)} Hz` : '—'}</dd></div>
          </dl>
          <p className="field-hint">悬停读多通道数值；暂停捕获后测量更方便。再次点击 A 附近可移除。</p>
        </Panel>
      </div>

      <SerialConsole />
    </div>
  )
}
