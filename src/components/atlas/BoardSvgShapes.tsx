import type { BoardSpec } from '../../data/boards'
import type { BoardGeometry } from './BoardRenderer'

const Y0 = 20

export function PcbOutline({ g }: { g: BoardGeometry }) {
  return (
    <g>
      <rect x={g.boardX} y={Y0} width={g.boardW} height={g.boardH} rx={10} fill="url(#pcb-fill)" stroke="#2a5444" strokeWidth={1.2} />
      <rect x={g.boardX + 5} y={Y0 + 5} width={g.boardW - 10} height={g.boardH - 10} rx={7} fill="none" stroke="#1c4034" strokeWidth={0.8} />
      {[[g.boardX + 9, Y0 + 9], [g.boardX + g.boardW - 9, Y0 + 9], [g.boardX + 9, Y0 + g.boardH - 9], [g.boardX + g.boardW - 9, Y0 + g.boardH - 9]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={3} fill="#08130f" stroke="#c9a05f" strokeWidth={1} opacity={0.7} />
      ))}
    </g>
  )
}

/** 模组 / 芯片：屏蔽罩 + 丝印 */
export function ModuleShape({ board, g }: { board: BoardSpec; g: BoardGeometry }) {
  const inner = g.rightX - g.leftX - 40
  const x = g.leftX + 20
  if (board.family === 'esp32c3') {
    // SuperMini：裸芯片 + 晶振，位于板中央
    const s = Math.min(inner, 70)
    const cx = (g.leftX + g.rightX) / 2
    const cy = g.pinY(3.5)
    return (
      <g>
        <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={4} fill="#1a1f1e" stroke="#59665f" strokeWidth={0.8} />
        <circle cx={cx - s / 2 + 8} cy={cy - s / 2 + 8} r={2.4} fill="#3a4541" />
        <text className="silk chip" x={cx} y={cy - 2} textAnchor="middle">{board.layout.module}</text>
        <text className="silk dim" x={cx} y={cy + 11} textAnchor="middle">RISC-V</text>
        <rect x={cx - 16} y={cy + s / 2 + 10} width={32} height={12} rx={2} fill="#9aa5a1" stroke="#c4cdc9" strokeWidth={0.5} />
      </g>
    )
  }
  const top = board.layout.antenna === 'top'
  const h = Math.min(g.boardH * 0.46, 13 * 26)
  const y = top ? Y0 + 8 : Y0 + g.boardH - 8 - h
  const antennaH = 2.2 * 26
  const shieldY = top ? y + antennaH : y
  const shieldH = h - antennaH
  return (
    <g>
      <rect x={x} y={y} width={inner} height={h} rx={3} fill="#173129" stroke="#335b4c" strokeWidth={0.8} />
      <rect x={x + 6} y={shieldY + 6} width={inner - 12} height={shieldH - 12} rx={3} fill="url(#shield-fill)" stroke="#7d8d88" strokeWidth={0.7} />
      <text className="silk chip" x={x + inner / 2} y={shieldY + 34} textAnchor="middle">{board.layout.module}</text>
      <text className="silk dim" x={x + inner / 2} y={shieldY + 50} textAnchor="middle">{board.chipModel}</text>
      <text className="silk dim" x={x + inner / 2} y={shieldY + 64} textAnchor="middle">{board.specs.flash}{board.specs.psram ? ` · ${board.specs.psram}` : ''}</text>
      {[0, 1, 2].map(i => <rect key={i} x={x + 24} y={shieldY + 82 + i * 10} width={inner - 48} height={2} rx={1} fill="#9aa9a3" opacity={0.45} />)}
    </g>
  )
}

/** PCB 天线与净空区：模组天线下方不能铺铜、走线、放金属 */
export function AntennaKeepout({ board, g }: { board: BoardSpec; g: BoardGeometry }) {
  const top = board.layout.antenna === 'top'
  const x = g.leftX + 20
  const w = g.rightX - g.leftX - 40
  const h = board.family === 'esp32c3' ? 1.6 * 26 : 2.2 * 26
  const y = top ? Y0 + 8 : Y0 + g.boardH - 8 - h
  const steps = 7
  const d = Array.from({ length: steps }, (_, i) => {
    const sx = x + 16 + (i * (w - 32)) / steps
    const sw = (w - 32) / steps
    return `M${sx} ${y + h - 12}V${y + 12}H${sx + sw / 2}V${y + h - 12}H${sx + sw}`
  }).join('')
  return (
    <g className="antenna">
      <rect x={x} y={y} width={w} height={h} rx={3} fill="url(#keepout)" stroke="rgba(212,163,115,.45)" strokeDasharray="4 3" strokeWidth={0.8} />
      {board.family === 'esp32c3'
        ? <rect x={x + w / 2 - 22} y={y + h / 2 - 7} width={44} height={14} rx={2} fill="#c9a05f" opacity={0.85} />
        : <path d={d} fill="none" stroke="#c9a05f" strokeWidth={1.6} opacity={0.85} />}
      <rect x={x + w / 2 - 62} y={y + h / 2 - 8} width={124} height={16} rx={3} fill="#0d1c17" opacity={0.92} />
      <text className="silk keepout" x={x + w / 2} y={y + h / 2 + 3.5} textAnchor="middle">天线净空区 · 下方禁止铺铜</text>
    </g>
  )
}

export function UsbPorts({ board, g }: { board: BoardSpec; g: BoardGeometry }) {
  const top = board.layout.antenna !== 'top'
  const n = board.layout.usb.length
  const w = 58
  const gap = 18
  const total = n * w + (n - 1) * gap
  const x0 = g.boardX + (g.boardW - total) / 2
  const y = top ? Y0 - 8 : Y0 + g.boardH - 30
  return (
    <g>
      {board.layout.usb.map((u, i) => {
        const x = x0 + i * (w + gap)
        return (
          <g key={u.label}>
            <rect x={x} y={y} width={w} height={38} rx={5} fill="#a4aeab" stroke="#d0d8d4" strokeWidth={0.7} />
            <rect x={x + 9} y={y + (top ? 8 : 16)} width={w - 18} height={12} rx={5} fill="#38433f" />
            <text className="silk dim" x={x + w / 2} y={top ? y + 54 : y - 8} textAnchor="middle">{u.label}</text>
          </g>
        )
      })}
    </g>
  )
}

export function Buttons({ board, g }: { board: BoardSpec; g: BoardGeometry }) {
  const usbTop = board.layout.antenna !== 'top'
  const y = usbTop ? Y0 + 66 : Y0 + g.boardH - 88
  const reset = board.pins.some(p => p.label === 'EN') ? 'EN' : 'RST'
  const items = [['BOOT', g.leftX + 26], [reset, g.rightX - 26]] as const
  return (
    <g>
      {items.map(([label, x]) => (
        <g key={label}>
          <rect x={x - 14} y={y} width={28} height={22} rx={3} fill="#1f302b" stroke="#4f6b60" strokeWidth={0.8} />
          <circle cx={x} cy={y + 11} r={6} fill="#2e443c" stroke="#7d948a" strokeWidth={0.6} />
          <text className="silk dim" x={x} y={y + 34} textAnchor="middle">{label}</text>
        </g>
      ))}
    </g>
  )
}
