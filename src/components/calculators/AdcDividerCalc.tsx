import { useMemo } from 'react'
import { AlertTriangle, Copy } from 'lucide-react'
import { dividerOf, formatOhms, recommendFilterCap, solveDivider, type Series } from '../../utils/e24Resistors'
import { createStore, useStore } from '../../utils/store'
import { copyText, NumberField, Segmented, SliderField, Stat } from '../ui'
import CalcLayout from './CalcLayout'

interface State { vinMin: number; vinMax: number; vref: number; maxLeakUa: number; series: Series; pick: number; manual: { r1: number; r2: number } | null }

const store = createStore<State>({ vinMin: 3.0, vinMax: 4.2, vref: 2.45, maxLeakUa: 10, series: 'E24', pick: 0, manual: null }, 'hw.calc.adc')

const VREFS = [
  { v: 2.45, label: 'ESP32 · 11 dB', note: '推荐线性区 0.15–2.45 V' },
  { v: 3.1, label: 'S3 · 12 dB', note: 'ESP32-S3 0–3.1 V' },
  { v: 2.5, label: 'C3 · 12 dB', note: 'ESP32-C3 0–2.5 V' },
  { v: 3.3, label: '通用 3.3 V', note: '外置 ADC / 其它 MCU' },
]

function Resistor({ x, y, label, value }: { x: number; y: number; label: string; value: string }) {
  const zig = Array.from({ length: 6 }, (_, i) => `L${x + (i % 2 ? -9 : 9)} ${y + 8 + i * 10}`).join('')
  return (
    <g>
      <path className="wire" d={`M${x} ${y}L${x} ${y + 3}${zig}L${x} ${y + 66}L${x} ${y + 70}`} />
      <text className="part-label" x={x + 22} y={y + 32}>{label}</text>
      <text className="part-value" x={x + 22} y={y + 50}>{value}</text>
    </g>
  )
}

export default function AdcDividerCalc() {
  const s = useStore(store)
  const set = (p: Partial<State>) => store.set(prev => ({ ...prev, ...p }))
  const options = useMemo(() => solveDivider({ vinMin: s.vinMin, vinMax: s.vinMax, vref: s.vref, maxLeakUa: s.maxLeakUa, series: s.series }), [s.vinMin, s.vinMax, s.vref, s.maxLeakUa, s.series])
  const chosen = s.manual ? dividerOf(s.manual.r1, s.manual.r2, s) : options[Math.min(s.pick, options.length - 1)]
  const over = chosen ? chosen.vadcMax > s.vref : false
  const cap = chosen ? recommendFilterCap(chosen.rth) : null
  const lsbMv = chosen ? (s.vref / 4095 / chosen.ratio) * 1000 : 0
  const gain = chosen ? (chosen.r1 + chosen.r2) / chosen.r2 : 1

  const code = chosen ? `// R1 = ${formatOhms(chosen.r1)}（上臂）, R2 = ${formatOhms(chosen.r2)}（下臂）
const float DIVIDER_GAIN = ${gain.toFixed(4)}f;   // (R1 + R2) / R2

float readVin(int pin) {
  uint32_t mv = 0;
  for (int i = 0; i < 16; i++) mv += analogReadMilliVolts(pin);
  return mv / 16.0f * DIVIDER_GAIN / 1000.0f;
}` : ''

  return (
    <CalcLayout
      figureTitle="分压原理图"
      figureExtra={chosen && <span className={`mono ${over ? 'danger-text' : 'muted'}`}>Vadc {chosen.vadcMin.toFixed(2)}–{chosen.vadcMax.toFixed(2)} V</span>}
      controls={<>
        <h3 className="group-title">待测电压</h3>
        <SliderField label="最低电压" value={s.vinMin} min={0} max={s.vinMax} step={0.05} unit="V" onChange={x => set({ vinMin: x })} />
        <SliderField label="最高电压" value={s.vinMax} min={0.5} max={60} step={0.05} unit="V" onChange={x => set({ vinMax: x, vinMin: Math.min(s.vinMin, x) })} hint="默认是单节锂电 3.0–4.2 V；12 V 铅酸、24 V 系统同样适用。" />
        <h3 className="group-title">ADC 满量程</h3>
        <div className="presets">
          {VREFS.map(r => <button key={r.label} className={`chip ${s.vref === r.v ? 'active' : ''}`} title={r.note} onClick={() => set({ vref: r.v })}>{r.label}</button>)}
        </div>
        <NumberField label="Vref" value={s.vref} unit="V" step={0.05} onChange={x => set({ vref: x })} />
        <h3 className="group-title">约束</h3>
        <SliderField label="漏电流上限" value={s.maxLeakUa} min={0.5} max={500} log unit="µA" onChange={x => set({ maxLeakUa: x })} hint="分压电阻 24 小时都在耗电。电池项目建议 ≤ 10 µA。" />
        <Segmented label="电阻系列" value={s.series} onChange={x => set({ series: x, pick: 0 })} options={[{ value: 'E24', label: 'E24 · 5%' }, { value: 'E96', label: 'E96 · 1%' }]} />
        <h3 className="group-title">手动指定</h3>
        <div className="row-2">
          <NumberField label="R1 (Ω)" value={s.manual?.r1 ?? chosen?.r1 ?? 0} min={1} onChange={x => set({ manual: { r1: x, r2: s.manual?.r2 ?? chosen?.r2 ?? 100e3 } })} />
          <NumberField label="R2 (Ω)" value={s.manual?.r2 ?? chosen?.r2 ?? 0} min={1} onChange={x => set({ manual: { r2: x, r1: s.manual?.r1 ?? chosen?.r1 ?? 100e3 } })} />
        </div>
        {s.manual && <button className="text-btn" onClick={() => set({ manual: null })}>← 回到自动推荐</button>}
      </>}
      figure={chosen ? (
        <svg className="figure-svg" viewBox="70 10 460 385" role="img" aria-label="分压电路">
          <text className="node-label" x={150} y={36} textAnchor="middle">Vin {s.vinMin}–{s.vinMax} V</text>
          <circle className="node" cx={150} cy={50} r={4} />
          <path className="wire" d="M150 50L150 70" />
          <Resistor x={150} y={70} label="R1" value={formatOhms(chosen.r1)} />
          <path className="wire" d="M150 140L150 180" />
          <circle className={`node ${over ? 'danger' : 'ok'}`} cx={150} cy={180} r={6} />
          <path className="wire" d="M150 180L360 180" />
          <path className="wire" d="M150 180L150 220" />
          <Resistor x={150} y={220} label="R2" value={formatOhms(chosen.r2)} />
          <path className="wire" d="M150 290L150 340" />
          {/* 滤波电容 */}
          <path className="wire" d="M270 180L270 248M252 248L288 248M252 258L288 258M270 258L270 340" />
          <text className="part-label" x={296} y={250}>C</text>
          <text className="part-value" x={296} y={268}>{cap?.nf ?? 100} nF</text>
          <path className="wire" d="M120 340L300 340" />
          <path className="wire" d="M135 348L165 348M143 355L157 355" />
          <text className="node-label" x={150} y={378} textAnchor="middle">GND</text>
          <rect className={`chip-box ${over ? 'danger' : ''}`} x={360} y={150} width={150} height={60} rx={6} />
          <text className="part-label" x={435} y={174} textAnchor="middle">ESP32 ADC</text>
          <text className="part-value" x={435} y={194} textAnchor="middle">满量程 {s.vref} V</text>
          <text className={`node-label ${over ? 'danger' : 'ok'}`} x={160} y={168}>Vadc {chosen.vadcMax.toFixed(3)} V{over ? ' · 超量程!' : ''}</text>
        </svg>
      ) : <p className="empty">在当前约束下找不到合适的电阻对，放宽漏电流上限或改用 E96。</p>}
      results={chosen ? <>
        {over && <p className="callout danger"><AlertTriangle size={14} />Vadc 最大 {chosen.vadcMax.toFixed(2)} V 超过 ADC 满量程 {s.vref} V，读数会饱和，超过 3.6 V 还可能损坏引脚。</p>}
        <div className="stats">
          <Stat label="分压比" value={chosen.ratio.toFixed(4)} tone="copper" />
          <Stat label="量程利用率" value={`${(chosen.utilization * 100).toFixed(1)}%`} tone={chosen.utilization > 1 ? 'danger' : chosen.utilization > 0.8 ? 'ok' : undefined} />
          <Stat label="静态漏电流" value={chosen.leakUa.toFixed(2)} unit="µA" tone={chosen.leakUa > s.maxLeakUa ? 'warn' : undefined} />
          <Stat label="输入端分辨率" value={lsbMv.toFixed(2)} unit="mV/LSB" />
          <Stat label="源阻抗 R1∥R2" value={formatOhms(chosen.rth)} />
          <Stat label="滤波电容" value={`${cap?.nf} nF`} />
        </div>
        {cap && <p className="field-hint">{cap.reason}；时间常数 τ ≈ {cap.tauMs < 1 ? `${(cap.tauMs * 1000).toFixed(0)} µs` : `${cap.tauMs.toFixed(1)} ms`}，采样间隔需大于 5τ。</p>}
        {!s.manual && (
          <>
            <h3 className="group-title">{s.series} 推荐组合</h3>
            <ul className="option-list">
              {options.map((o, i) => (
                <li key={`${o.r1}-${o.r2}`}>
                  <button className={i === s.pick ? 'active' : ''} onClick={() => set({ pick: i })}>
                    <b className="mono">{formatOhms(o.r1)} + {formatOhms(o.r2)}</b>
                    <span className="mono">{(o.utilization * 100).toFixed(0)}% · {o.leakUa.toFixed(1)} µA</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="code-head"><h3 className="group-title">Arduino 读数</h3><button className="text-btn" onClick={() => copyText(code, '已复制代码')}><Copy size={12} />复制</button></div>
        <pre className="code">{code}</pre>
      </> : null}
    />
  )
}
