import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Eraser, Plus, Send, X } from 'lucide-react'
import { serial, useSerialPort, type LineEnding } from '../../hooks/useSerialPort'
import { parseHex, parseLine, toHex } from '../../utils/serialParser'
import { createStore, useStore } from '../../utils/store'
import { Panel, Segmented, toast } from '../ui'

interface QuickCmd { id: number; label: string; payload: string }

const prefs = createStore({ view: 'ascii' as 'ascii' | 'hex', stamps: true, hideData: false, ending: '\n' as LineEnding, hexSend: false }, 'hw.console')
const quickStore = createStore<QuickCmd[]>([
  { id: 1, label: 'done', payload: '{"state":"done"}' },
  { id: 2, label: 'clear', payload: '{"state":"clear"}' },
  { id: 3, label: 'help', payload: 'help' },
], 'hw.quick')

const SHOWN = 400

export default function SerialConsole() {
  const session = useSerialPort()
  const p = useStore(prefs)
  const quick = useStore(quickStore)
  const [input, setInput] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ label: '', payload: '' })
  const history = useRef<string[]>([])
  const histIdx = useRef(-1)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const setPref = (x: Partial<typeof p>) => prefs.set(prev => ({ ...prev, ...x }))
  const online = session.status === 'connected' || session.status === 'mock'

  const entries = useMemo(() => {
    const list = p.hideData ? serial.log.filter(e => e.dir !== 'rx' || !parseLine(e.text)) : serial.log
    return list.slice(-SHOWN)
    // logVersion 变化代表日志数组被追加
  }, [session.logVersion, p.hideData])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [entries])

  useEffect(() => {
    if (!session.error) return
    toast(session.error)
    serial.dismissError()
  }, [session.error])

  const send = async (text: string) => {
    if (!text) return
    if (p.hexSend) {
      const bytes = parseHex(text)
      if (!bytes) { toast('HEX 格式错误，示例：AA 55 01 FF'); return }
      await serial.send(bytes, toHex(bytes))
    } else {
      await serial.sendText(text, p.ending)
    }
    history.current = [text, ...history.current.filter(h => h !== text)].slice(0, 30)
    histIdx.current = -1
  }

  const t0 = serial.t0
  const stamp = (t: number) => `${((t - t0) / 1000).toFixed(3).padStart(9, ' ')}`

  return (
    <Panel
      className="console"
      title="串口终端"
      bodyClass="flush console-body"
      extra={<>
        <Segmented size="sm" label="显示格式" value={p.view} onChange={view => setPref({ view })} options={[{ value: 'ascii', label: 'ASCII' }, { value: 'hex', label: 'HEX' }]} />
        <label className="check"><input type="checkbox" checked={p.stamps} onChange={e => setPref({ stamps: e.target.checked })} />时间戳</label>
        <label className="check" title="隐藏能被示波器解析成数值的行，只看日志"><input type="checkbox" checked={p.hideData} onChange={e => setPref({ hideData: e.target.checked })} />隐藏数据行</label>
        <button className="icon-btn sm" onClick={() => serial.clearLog()} aria-label="清空终端" title="清空终端"><Eraser size={14} /></button>
      </>}
    >
      <div className="console-log mono" ref={scroller} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }}>
        {entries.map(e => (
          <div key={e.id} className={`log-line ${e.dir}`}>
            {p.stamps && <span className="log-t">{stamp(e.t)}</span>}
            <span className="log-dir">{e.dir === 'rx' ? '←' : e.dir === 'tx' ? '→' : '•'}</span>
            <span className="log-text">{p.view === 'hex' && e.dir !== 'sys' ? toHex(e.bytes) : e.text}</span>
          </div>
        ))}
        {!entries.length && <div className="log-empty">串口输出会显示在这里。设备每行打印 <code>temp:26.5, bat:4.12</code>、<code>26.5,4.12</code> 或 <code>{'{"ax":0.12}'}</code>，示波器就会自动识别出曲线。</div>}
      </div>

      <div className="quick">
        {quick.map(q => (
          <span key={q.id} className="quick-cmd">
            <button onClick={() => send(q.payload)} disabled={!online} title={q.payload}>{q.label}</button>
            <button className="quick-del" onClick={() => quickStore.set(list => list.filter(x => x.id !== q.id))} aria-label={`删除 ${q.label}`}><X size={10} /></button>
          </span>
        ))}
        {adding ? (
          <form className="quick-add" onSubmit={e => { e.preventDefault(); if (!draft.payload) return; quickStore.set(list => [...list, { id: Date.now(), label: draft.label || draft.payload.slice(0, 12), payload: draft.payload }]); setDraft({ label: '', payload: '' }); setAdding(false) }}>
            <input autoFocus placeholder="名称" value={draft.label} onChange={e => setDraft({ ...draft, label: e.target.value })} />
            <input className="mono" placeholder='指令，如 {"led":1}' value={draft.payload} onChange={e => setDraft({ ...draft, payload: e.target.value })} />
            <button type="submit" className="btn sm primary">添加</button>
            <button type="button" className="btn sm" onClick={() => setAdding(false)}>取消</button>
          </form>
        ) : <button className="quick-new" onClick={() => setAdding(true)}><Plus size={12} />快捷指令</button>}
      </div>

      <form className="send-bar" onSubmit={e => { e.preventDefault(); void send(input); setInput('') }}>
        <input
          className="mono"
          value={input}
          placeholder={online ? (p.hexSend ? 'HEX：AA 55 01' : '发送文本，↑↓ 翻历史') : '先连接串口或启动模拟信号'}
          disabled={!online}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const n = Math.max(-1, Math.min(history.current.length - 1, histIdx.current + (e.key === 'ArrowUp' ? 1 : -1)))
              histIdx.current = n
              setInput(n < 0 ? '' : history.current[n])
            }
          }}
          aria-label="发送内容"
        />
        <label className="check"><input type="checkbox" checked={p.hexSend} onChange={e => setPref({ hexSend: e.target.checked })} />HEX</label>
        <select value={p.ending} onChange={e => setPref({ ending: e.target.value as LineEnding })} disabled={p.hexSend} aria-label="行尾">
          <option value="">无行尾</option>
          <option value={'\n'}>LF \n</option>
          <option value={'\r\n'}>CRLF \r\n</option>
        </select>
        <button type="submit" className="btn primary" disabled={!online}><Send size={14} />发送</button>
      </form>
    </Panel>
  )
}
