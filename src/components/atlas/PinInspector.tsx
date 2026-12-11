import { AlertTriangle, Copy, Info, Pin, PinOff, ShieldAlert } from 'lucide-react'
import { primaryKind, WARNING_META, type BoardSpec, type PinDefinition } from '../../data/boards'
import { copyText, Panel } from '../ui'

const FN_ROWS: [keyof PinDefinition['functions'], string][] = [
  ['adc', 'ADC'], ['dac', 'DAC'], ['touch', '触摸'], ['i2c', 'I²C'], ['spi', 'SPI'], ['uart', 'UART'], ['usb', 'USB'], ['jtag', 'JTAG'], ['rtc', 'RTC'],
]

const KIND_NAME = { power: '电源', ground: '地', control: '控制', analog: '模拟', comm: '通信', gpio: '数字 IO', blocked: '占用' }

function describe(board: BoardSpec, pin: PinDefinition) {
  const f = pin.functions
  const fns = FN_ROWS.flatMap(([k, n]) => (f[k] && typeof f[k] === 'string' ? [`${n} ${f[k]}`] : []))
  return [
    `${board.name} ${pin.header}-${pin.physicalPin} ${pin.label}${pin.gpio !== undefined ? ` (GPIO${pin.gpio})` : ''}`,
    fns.length ? `复用：${fns.join('、')}${f.pwm ? '、PWM' : ''}` : '',
    ...pin.warnings.map(w => `⚠ ${WARNING_META[w.type].name}：${w.message}`),
    pin.note ?? '',
  ].filter(Boolean).join('\n')
}

export default function PinInspector({ board, pin, pinned, onTogglePin }: { board: BoardSpec; pin: PinDefinition | null; pinned: boolean; onTogglePin: () => void }) {
  if (!pin) return <BoardSummary board={board} />
  const f = pin.functions
  const kind = primaryKind(pin)
  const rows = FN_ROWS.filter(([k]) => typeof f[k] === 'string')
  const sorted = [...pin.warnings].sort((a, b) => ['danger', 'caution', 'info'].indexOf(WARNING_META[a.type].level) - ['danger', 'caution', 'info'].indexOf(WARNING_META[b.type].level))

  return (
    <Panel
      className="inspector"
      title="引脚详情"
      extra={<span className="mono muted">{pin.header}-{pin.physicalPin}</span>}
    >
      <div className="insp-hero">
        <span className={`insp-chip k-${kind}`}>{KIND_NAME[kind]}</span>
        <h3 className="mono">{pin.gpio !== undefined ? `GPIO${pin.gpio}` : pin.label}</h3>
        <p className="mono muted">丝印 {pin.label}</p>
      </div>
      <div className="insp-actions">
        <button className={`btn ${pinned ? 'active' : 'primary'}`} onClick={onTogglePin}>
          {pinned ? <PinOff size={14} /> : <Pin size={14} />}{pinned ? '移出暂存栏' : '固定到工作台'}
        </button>
        <button className="btn" onClick={() => copyText(describe(board, pin), '已复制引脚说明')}><Copy size={14} />复制</button>
      </div>

      {sorted.length > 0 && (
        <section className="insp-section">
          <h4><ShieldAlert size={13} />接线陷阱</h4>
          <ul className="warn-list">
            {sorted.map(w => (
              <li key={w.type} className={WARNING_META[w.type].level}>
                <b>{WARNING_META[w.type].name}</b>
                <span>{w.message}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(rows.length > 0 || f.pwm || f.other) && (
        <section className="insp-section">
          <h4>复用功能</h4>
          <dl className="kv">
            {rows.map(([k, name]) => <div key={k}><dt>{name}</dt><dd className="mono">{f[k] as string}</dd></div>)}
            {f.pwm && <div><dt>PWM</dt><dd className="mono">LEDC · 任意通道</dd></div>}
            {f.other?.map(o => <div key={o}><dt>其它</dt><dd>{o}</dd></div>)}
          </dl>
        </section>
      )}

      {pin.gpio !== undefined && kind !== 'blocked' && (
        <section className="insp-section">
          <h4>电气特性</h4>
          <dl className="kv">
            <div><dt>方向</dt><dd>{pin.electrical.maxCurrentMa ? '输入 / 输出' : '仅输入'}</dd></div>
            <div><dt>驱动能力</dt><dd className="mono">{pin.electrical.maxCurrentMa ? `默认 20 mA · 最大 ${pin.electrical.maxCurrentMa} mA` : '—'}</dd></div>
            <div><dt>内部上拉/下拉</dt><dd>{pin.electrical.pullupSupported ? '支持（约 45 kΩ）' : '不支持'}</dd></div>
            <div><dt>电平</dt><dd className="mono">3.3 V · 不耐 5 V</dd></div>
          </dl>
        </section>
      )}

      {pin.note && <p className="insp-note"><Info size={13} />{pin.note}</p>}
    </Panel>
  )
}

function BoardSummary({ board }: { board: BoardSpec }) {
  const s = board.specs
  return (
    <Panel className="inspector" title="板卡概览" extra={<span className="mono muted">{board.variant}</span>}>
      <div className="insp-hero">
        <span className="insp-chip k-gpio">{board.family.toUpperCase()}</span>
        <h3>{board.name}</h3>
        <p className="mono muted">{board.chipModel} · {board.layout.module}</p>
      </div>
      <dl className="kv spec-grid">
        <div><dt>CPU</dt><dd className="mono">{s.cpu}</dd></div>
        <div><dt>Flash</dt><dd className="mono">{s.flash}</dd></div>
        {s.psram && <div><dt>PSRAM</dt><dd className="mono">{s.psram}</dd></div>}
        <div><dt>可用 GPIO</dt><dd className="mono">{s.usableGpioCount} 路</dd></div>
        <div><dt>引出 ADC</dt><dd className="mono">{s.adcChannels} 通道</dd></div>
        <div><dt>LEDC PWM</dt><dd className="mono">{s.pwmChannels} 通道 · ≤{s.ledcMaxBits} bit</dd></div>
        <div><dt>默认 I²C</dt><dd className="mono">SDA {board.defaults.i2c.sda} · SCL {board.defaults.i2c.scl}</dd></div>
        <div><dt>默认 SPI</dt><dd className="mono">MOSI {board.defaults.spi.mosi} · MISO {board.defaults.spi.miso} · SCK {board.defaults.spi.sck} · CS {board.defaults.spi.cs}</dd></div>
        {board.defaults.led && <div><dt>板载灯</dt><dd className="mono">GPIO{board.defaults.led.gpio} · {board.defaults.led.kind === 'ws2812' ? 'WS2812' : board.defaults.led.activeLow ? '低电平亮' : '高电平亮'}</dd></div>}
      </dl>
      <section className="insp-section">
        <h4><AlertTriangle size={13} />整板注意</h4>
        <ul className="note-list">{board.notes.map(n => <li key={n}>{n}</li>)}</ul>
      </section>
      <p className="insp-note"><Info size={13} />点击板上的焊盘或左侧列表查看单个引脚。</p>
    </Panel>
  )
}
