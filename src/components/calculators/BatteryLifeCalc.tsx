import { AlertTriangle, Lightbulb } from 'lucide-react'
import { navigate } from '../../hooks/useWorkbench'
import { batteryLife, formatDuration, type BatteryInput } from '../../utils/electronics'
import { createStore, useStore } from '../../utils/store'
import { Segmented, SliderField, Stat } from '../ui'
import CalcLayout from './CalcLayout'

const DEFAULTS: BatteryInput = { capacityMah: 2000, usablePct: 85, regulator: 'ldo', ldoQuiescentUa: 50, dcdcEfficiencyPct: 90, vbat: 3.7, vout: 3.3, activeMa: 110, activeS: 4, sleepUa: 10, periodMin: 10 }
const store = createStore<BatteryInput>(DEFAULTS, 'hw.calc.battery')

const PRESETS: { name: string; v: Partial<BatteryInput> }[] = [
  { name: 'Wi-Fi 定时上报', v: { activeMa: 110, activeS: 4, sleepUa: 10, periodMin: 10 } },
  { name: 'BLE 广播', v: { activeMa: 35, activeS: 0.5, sleepUa: 15, periodMin: 0.5 } },
  { name: '常开不睡', v: { activeMa: 80, activeS: 60, sleepUa: 0, periodMin: 1 } },
  { name: 'DevKit 直接上电', v: { regulator: 'ldo', ldoQuiescentUa: 5000, sleepUa: 10 } },
]

const fmtMa = (ma: number) => (ma >= 1 ? `${+ma.toPrecision(3)} mA` : `${+(ma * 1000).toPrecision(3)} µA`)

/** 3 个周期的电流阶梯图（对数纵轴，活跃脉冲宽度按比例但至少可见） */
function CurrentProfile({ v, avgMa }: { v: BatteryInput; avgMa: number }) {
  const W = 560, H = 340, L = 70, R = 16, T = 30, B = 44
  // 纵轴取覆盖休眠、静态、工作电流的整十倍区间（µA）
  const floorUa = Math.max(0.1, Math.min(v.sleepUa || 1, v.regulator === 'ldo' && v.ldoQuiescentUa > 0 ? v.ldoQuiescentUa : Infinity, avgMa * 1000))
  const lo = 10 ** Math.floor(Math.log10(floorUa)), hi = 10 ** Math.ceil(Math.log10(Math.max(v.activeMa * 1000 * 1.5, lo * 100)))
  const y = (ua: number) => T + (H - T - B) * (1 - (Math.log10(Math.max(ua, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)))
  const periodS = v.periodMin * 60
  const frac = Math.min(1, v.activeS / periodS)
  const visFrac = frac >= 1 ? 1 : Math.max(frac, 0.06)
  const pw = (W - L - R) / 3
  const ya = y(v.activeMa * 1000), ys = y(v.sleepUa), yavg = y(avgMa * 1000)
  let d = `M${L} ${ys}`
  for (let i = 0; i < 3; i++) {
    const x0 = L + i * pw
    d += `L${x0} ${ys}L${x0} ${ya}L${x0 + pw * visFrac} ${ya}L${x0 + pw * visFrac} ${ys}`
  }
  d += `L${W - R} ${ys}`
  const ticks = Array.from({ length: Math.round(Math.log10(hi / lo)) + 1 }, (_, i) => lo * 10 ** i)
  const tickLabel = (ua: number) => (ua >= 1e3 ? `${+(ua / 1e3).toPrecision(3)} mA` : `${+ua.toPrecision(3)} µA`)
  return (
    <svg className="figure-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="电流剖面">
      {ticks.map(t => (
        <g key={t}>
          <line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text className="axis" x={L - 8} y={y(t) + 4} textAnchor="end">{tickLabel(t)}</text>
        </g>
      ))}
      {[0, 1, 2, 3].map(i => <line key={i} className="grid strong" x1={L + i * pw} x2={L + i * pw} y1={T} y2={H - B} />)}
      {[0, 1, 2].map(i => <text key={i} className="axis" x={L + i * pw + pw / 2} y={H - B + 20} textAnchor="middle">{formatDuration(periodS / 3600)}</text>)}
      {v.regulator === 'ldo' && v.ldoQuiescentUa > 0 && (
        <g>
          <line className="ref danger" x1={L} x2={W - R} y1={y(v.ldoQuiescentUa)} y2={y(v.ldoQuiescentUa)} />
          <text className="ref-label danger" x={W - R - 4} y={y(v.ldoQuiescentUa) - 6} textAnchor="end">LDO 静态 {fmtMa(v.ldoQuiescentUa / 1000)}</text>
        </g>
      )}
      <path className="trace" d={d} />
      <line className="ref copper" x1={L} x2={W - R} y1={yavg} y2={yavg} />
      <text className="ref-label copper" x={L + 6} y={yavg - 7}>平均 {fmtMa(avgMa)}</text>
      <text className="ref-label" x={L + pw * visFrac + 6} y={ya + 14}>工作 {fmtMa(v.activeMa)} × {v.activeS}s</text>
      {frac < 1 && <text className="ref-label" x={L + pw * 0.55} y={ys - 7}>休眠 {fmtMa(v.sleepUa / 1000)}</text>}
      {frac < 0.06 && <text className="axis" x={W - R} y={T - 8} textAnchor="end">* 工作脉冲已放大显示，实际占空 {(frac * 100).toFixed(2)}%</text>}
    </svg>
  )
}

export default function BatteryLifeCalc() {
  const v = useStore(store)
  const set = (p: Partial<BatteryInput>) => store.set(s => ({ ...s, ...p }))
  const r = batteryLife(v)

  const tips: { level: 'danger' | 'caution'; text: string }[] = []
  if (r.share.regulator > 0.3) tips.push({ level: 'danger', text: `稳压器静态电流占了 ${(r.share.regulator * 100).toFixed(0)}% 的耗电。AMS1117 约 5 mA，换 ME6211 / HT7333（几 µA 到几十 µA）续航能翻好几倍。` })
  if (v.sleepUa > 150 && r.share.sleep > 0.3) tips.push({ level: 'caution', text: '休眠电流偏高：排查电源灯、USB 转串口芯片、分压电阻和没断电的传感器。裸 ESP32 深睡约 10 µA。' })
  if (r.dutyPct > 50) tips.push({ level: 'caution', text: '工作时间占比超过一半，续航基本由工作电流决定，优先缩短联网时间或降低发射功率。' })

  return (
    <CalcLayout
      figureTitle="电流剖面 · 3 个周期"
      figureExtra={<span className="mono muted">对数纵轴</span>}
      controls={<>
        <div className="presets">{PRESETS.map(p => <button key={p.name} className="chip" onClick={() => set(p.v)}>{p.name}</button>)}</div>
        <h3 className="group-title">电池</h3>
        <SliderField label="电池容量" value={v.capacityMah} min={100} max={10000} log unit="mAh" onChange={x => set({ capacityMah: Math.round(x) })} />
        <SliderField label="可用比例" value={v.usablePct} min={50} max={100} unit="%" onChange={x => set({ usablePct: x })} hint="截止电压、老化、低温都会吃掉容量，85% 比较稳妥。" />
        <h3 className="group-title">稳压</h3>
        <Segmented label="稳压方案" value={v.regulator} onChange={x => set({ regulator: x })} options={[{ value: 'ldo', label: 'LDO' }, { value: 'dcdc', label: 'DC-DC' }]} />
        {v.regulator === 'ldo'
          ? <SliderField label="LDO 静态电流" value={v.ldoQuiescentUa} min={1} max={10000} log unit="µA" onChange={x => set({ ldoQuiescentUa: x })} hint="ME6211 ≈ 40 µA · HT7333 ≈ 4 µA · AMS1117 ≈ 5 mA" />
          : <SliderField label="转换效率" value={v.dcdcEfficiencyPct} min={60} max={98} unit="%" onChange={x => set({ dcdcEfficiencyPct: x })} hint={`按 ${v.vbat} V 电池 → ${v.vout} V 换算电池侧电流；轻载时效率会明显下降。`} />}
        <h3 className="group-title">负载</h3>
        <SliderField label="工作电流" value={v.activeMa} min={1} max={500} log unit="mA" onChange={x => set({ activeMa: x })} hint="Wi-Fi 发射峰值 ~240 mA，平均 80–120 mA。" />
        <SliderField label="单次工作时长" value={v.activeS} min={0.01} max={600} log step={0.01} unit="s" onChange={x => set({ activeS: x })} />
        <SliderField label="休眠电流" value={v.sleepUa} min={0} max={5000} step={1} unit="µA" onChange={x => set({ sleepUa: x })} />
        <SliderField label="唤醒周期" value={v.periodMin} min={0.05} max={1440} log step={0.01} unit="min" onChange={x => set({ periodMin: x })} />
      </>}
      figure={<CurrentProfile v={v} avgMa={r.batteryAvgMa} />}
      results={<>
        <div className="big-result">
          <small>预计续航</small>
          <strong className="mono">{formatDuration(r.hours)}</strong>
          <span className="mono muted">{r.hours.toFixed(0)} h · {r.days.toFixed(1)} 天</span>
        </div>
        <div className="stats">
          <Stat label="电池侧平均电流" value={fmtMa(r.batteryAvgMa)} tone="copper" />
          <Stat label="负载侧平均电流" value={fmtMa(r.loadAvgMa)} />
          <Stat label="工作占空比" value={`${r.dutyPct < 0.1 ? r.dutyPct.toFixed(3) : r.dutyPct.toFixed(1)}%`} />
          <Stat label="每天耗电" value={`${(r.batteryAvgMa * 24).toFixed(1)} mAh`} />
        </div>
        <h3 className="group-title">耗电构成</h3>
        <div className="share-bar" aria-label="耗电构成">
          <span className="seg active" style={{ flexGrow: r.share.active }} />
          <span className="seg sleep" style={{ flexGrow: r.share.sleep }} />
          <span className="seg reg" style={{ flexGrow: r.share.regulator }} />
        </div>
        <ul className="share-legend">
          <li><i className="seg active" />工作 {(r.share.active * 100).toFixed(1)}%</li>
          <li><i className="seg sleep" />休眠 {(r.share.sleep * 100).toFixed(1)}%</li>
          {v.regulator === 'ldo' && <li><i className="seg reg" />LDO 静态 {(r.share.regulator * 100).toFixed(1)}%</li>}
        </ul>
        {tips.map(t => <p key={t.text} className={`callout ${t.level}`}><AlertTriangle size={14} />{t.text}</p>)}
        <p className="callout info">
          <Lightbulb size={14} />
          <span>锂电低于 3.3 V 后要停止工作，否则过放会损伤电池。电池电压可以用 ADC 分压来测：<button className="text-btn" onClick={() => navigate('lab', 'adc')}>打开 ADC 分压计算器 →</button></span>
        </p>
      </>}
    />
  )
}
