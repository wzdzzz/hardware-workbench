import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Copy, Download, Info } from 'lucide-react'
import type { BoardSpec } from '../../data/boards'
import type { CanvasIssue } from '../../canvas/checks'
import type { CanvasDoc } from '../../canvas/model'
import { canvasDefines, canvasSketch, connectionMarkdown, connectionRows } from '../../canvas/output'
import { hex } from '../../data/peripherals'
import { copyText, Panel, Segmented } from '../ui'

type Tab = 'checks' | 'table' | 'defines' | 'code'

export function downloadText(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

const ORDER = { danger: 0, caution: 1, info: 2 }

export default function CanvasSidebar({ board, doc, issues, onFocus, onFix }: { board: BoardSpec; doc: CanvasDoc; issues: CanvasIssue[]; onFocus: (i: CanvasIssue) => void; onFix: (fix: NonNullable<CanvasIssue['fix']>) => void }) {
  const [tab, setTab] = useState<Tab>('checks')
  const sorted = [...issues].sort((a, b) => ORDER[a.level] - ORDER[b.level])
  const bad = issues.filter(i => i.level === 'danger').length
  const warn = issues.filter(i => i.level === 'caution').length

  const rows = tab === 'table' ? connectionRows(board, doc) : []
  const defines = tab === 'defines' ? canvasDefines(board, doc) : ''
  const code = tab === 'code' ? canvasSketch(board, doc) : ''

  return (
    <Panel
      className="canvas-side"
      title={<Segmented size="sm" label="输出" value={tab} onChange={setTab} options={[
        { value: 'checks', label: <>检查{bad + warn > 0 && <i className={`tab-badge ${bad ? 'danger' : 'caution'}`}>{bad + warn}</i>}</> },
        { value: 'table', label: '接线表' },
        { value: 'defines', label: '#define' },
        { value: 'code', label: '代码' },
      ]} />}
      extra={
        tab === 'table' ? <button className="text-btn" onClick={() => copyText(connectionMarkdown(connectionRows(board, doc)), '已复制接线表（Markdown）')}><Copy size={12} />复制</button>
          : tab === 'defines' ? <button className="text-btn" onClick={() => copyText(defines, '已复制 #define')}><Copy size={12} />复制</button>
            : tab === 'code' ? <>
              <button className="text-btn" onClick={() => copyText(code, '已复制代码')}><Copy size={12} />复制</button>
              <button className="text-btn" onClick={() => downloadText(`${board.id}.ino`, code)}><Download size={12} />.ino</button>
            </> : null
      }
      bodyClass={tab === 'code' || tab === 'defines' ? 'flush' : ''}
    >
      {tab === 'checks' && (
        <div className="canvas-checks">
          {!doc.devices.length && <p className="muted">画布是空的。</p>}
          {doc.devices.length > 0 && !bad && !warn && <p className="callout ok"><CheckCircle2 size={14} />接线完整，没有发现冲突。</p>}
          {sorted.map((i, k) => (
            <div key={`${k}-${i.text}`} className={`callout ${i.level} issue`}>
              <button className="issue-main" onClick={() => onFocus(i)} disabled={!i.uid && !i.wireIds?.length}>
                {i.level === 'info' ? <Info size={14} /> : <AlertTriangle size={14} />}<span>{i.text}</span>
              </button>
              {i.fix && <button className="btn sm issue-fix" onClick={() => onFix(i.fix!)}>改成 {hex(i.fix.addr)}</button>}
            </div>
          ))}
        </div>
      )}
      {tab === 'table' && (
        <table className="conn-table">
          <thead><tr><th>设备</th><th>引脚</th><th>接到</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={r.to.startsWith('未连接') ? 'missing' : ''}>
                <td>{i === 0 || rows[i - 1].device !== r.device ? r.device : ''}</td>
                <td className="mono">{r.pin}</td>
                <td className="mono">{r.to}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'defines' && <pre className="code fill">{defines || '// 还没有接到开发板的信号'}</pre>}
      {tab === 'code' && <pre className="code fill">{code}</pre>}
    </Panel>
  )
}
