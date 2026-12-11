import { BAND_COLORS, decodeBands, decodeSmd, encodeBands, encodeSmd } from '../../utils/resistorCodes'
import { E24, E96, formatOhms, nearestInSeries } from '../../utils/e24Resistors'
import { createStore, useStore } from '../../utils/store'
import { Segmented, Stat } from '../ui'
import CalcLayout from './CalcLayout'

interface State { mode: 'smd' | 'bands'; code: string; bands: string[] }
const store = createStore<State>({ mode: 'smd', code: '103', bands: ['brown', 'black', 'orange', 'gold'] }, 'hw.calc.resistor')

const EXAMPLES = ['103', '472', '4992', '4R7', 'R10', '01C', '68X', '000']
const color = (id: string) => BAND_COLORS.find(c => c.id === id)!

function inSeries(ohms: number, list: number[], div: number) {
  if (ohms <= 0) return false
  const mant = ohms / 10 ** Math.floor(Math.log10(ohms))
  return list.some(v => Math.abs(v / div - mant) < 1e-6)
}

function SmdChip({ code }: { code: string }) {
  return (
    <g transform="translate(70 40)">
      <text className="axis" x={110} y={-12} textAnchor="middle">0805 贴片 · 2.0 × 1.25 mm</text>
      <rect x={0} y={0} width={36} height={110} rx={3} fill="#c8ccca" stroke="#e9ecea" />
      <rect x={184} y={0} width={36} height={110} rx={3} fill="#c8ccca" stroke="#e9ecea" />
      <rect x={30} y={2} width={160} height={106} rx={4} fill="#151816" stroke="#2c312e" />
      <text x={110} y={70} textAnchor="middle" fontFamily="var(--mono)" fontSize={40} letterSpacing={4} fill="#eef0ea">{code || '—'}</text>
    </g>
  )
}

function AxialResistor({ bands }: { bands: string[] | null }) {
  const n = bands?.length ?? 4
  const xs = n === 4 ? [96, 132, 168, 236] : [88, 118, 148, 178, 236]
  return (
    <g transform="translate(330 40)">
      <text className="axis" x={160} y={-12} textAnchor="middle">轴向色环 · {n} 环</text>
      <path d="M0 55H60M260 55H320" stroke="#b9bdb9" strokeWidth={4} />
      <rect x={56} y={20} width={208} height={70} rx={30} fill="#d9c49a" stroke="#b9a578" />
      {bands
        ? bands.map((id, i) => <rect key={i} x={xs[i]} y={20} width={16} height={70} fill={color(id).hex} stroke="rgba(0,0,0,.25)" />)
        : <text x={160} y={62} textAnchor="middle" fill="#5a4a2a" fontSize={13}>无法用 {n} 环表示</text>}
      {bands && <text className="axis" x={xs[n - 1] + 8} y={112} textAnchor="middle">误差</text>}
      {bands && <text className="axis" x={xs[0] + 8} y={112} textAnchor="middle">第 1 环</text>}
    </g>
  )
}

export default function SmdResistorDecoder() {
  const s = useStore(store)
  const set = (p: Partial<State>) => store.set(prev => ({ ...prev, ...p }))
  const smd = decodeSmd(s.code)
  const bandResult = decodeBands(s.bands)

  const ohms = s.mode === 'smd' ? (smd.ok ? smd.ohms : null) : bandResult.ok ? bandResult.ohms : null
  const tolerance = s.mode === 'smd' ? (smd.ok ? smd.tolerance : '') : bandResult.ok ? bandResult.tolerance : ''
  const bandCount = s.mode === 'bands' ? (s.bands.length as 4 | 5) : (smd.ok && smd.tolerance === '±1%' ? 5 : 4)
  const shownBands = s.mode === 'bands' ? s.bands : ohms !== null ? encodeBands(ohms, bandCount) ?? encodeBands(ohms, bandCount === 4 ? 5 : 4) : null
  const codes = ohms !== null ? encodeSmd(ohms) : []
  const shownCode = s.mode === 'smd' ? s.code.toUpperCase() : codes[0]?.code ?? ''

  const setBand = (i: number, id: string) => set({ bands: s.bands.map((b, k) => (k === i ? id : b)) })
  const setCount = (n: 4 | 5) => {
    if (n === s.bands.length) return
    const encoded = bandResult.ok ? encodeBands(bandResult.ohms, n) : null
    set({ bands: encoded ?? (n === 4 ? ['brown', 'black', 'orange', 'gold'] : ['brown', 'black', 'black', 'red', 'brown']) })
  }

  const bandRoles = s.bands.length === 4 ? ['第 1 位', '第 2 位', '倍率', '误差'] : ['第 1 位', '第 2 位', '第 3 位', '倍率', '误差']
  const allowed = (role: string) => BAND_COLORS.filter(c => (role === '倍率' ? c.exp !== undefined : role === '误差' ? !!c.tol : c.digit !== undefined))

  return (
    <CalcLayout
      figureTitle="元件外观"
      controls={<>
        <Segmented label="输入方式" value={s.mode} onChange={mode => set({ mode })} options={[{ value: 'smd', label: '贴片丝印' }, { value: 'bands', label: '色环' }]} />
        {s.mode === 'smd' ? (
          <>
            <div className="field">
              <label htmlFor="smd-code">丝印</label>
              <input id="smd-code" className="code-input mono" value={s.code} maxLength={6} onChange={e => set({ code: e.target.value })} autoComplete="off" spellCheck={false} />
              {!smd.ok && <p className="field-hint danger-text">{smd.error}</p>}
            </div>
            <div className="presets">{EXAMPLES.map(c => <button key={c} className={`chip mono ${s.code.toUpperCase() === c ? 'active' : ''}`} onClick={() => set({ code: c })}>{c}</button>)}</div>
            <p className="field-hint">3 位：前两位有效数字 + 10 的幂（±5%）。4 位：前三位 + 幂（±1%）。R 表示小数点。EIA-96：两位序号查 E96 表 + 字母倍率（Z/Y/X/A/B/C/D/E/F）。</p>
          </>
        ) : (
          <>
            <Segmented label="色环数" value={s.bands.length as 4 | 5} onChange={setCount} options={[{ value: 4, label: '4 环 · 普通' }, { value: 5, label: '5 环 · 精密' }]} />
            {bandRoles.map((role, i) => (
              <div className="band-row" key={`${s.bands.length}-${i}`}>
                <span className="band-role">{role}</span>
                <div className="swatches" role="radiogroup" aria-label={role}>
                  {allowed(role).map(c => (
                    <button key={c.id} role="radio" aria-checked={s.bands[i] === c.id} className={`swatch ${s.bands[i] === c.id ? 'active' : ''}`} style={{ background: c.hex }} title={`${c.name}${c.digit !== undefined && role.startsWith('第') ? ` = ${c.digit}` : ''}${role === '倍率' ? ` ×10^${c.exp}` : ''}${role === '误差' ? ` ${c.tol}` : ''}`} onClick={() => setBand(i, c.id)} />
                  ))}
                </div>
              </div>
            ))}
            {!bandResult.ok && <p className="field-hint danger-text">{bandResult.error}</p>}
            <p className="field-hint">读色环时，把离金/银误差环远的一端当作第 1 环；精密电阻的误差环（多为棕色）通常与其它环间距更大。</p>
          </>
        )}
      </>}
      figure={
        <svg className="figure-svg" viewBox="40 10 640 200" role="img" aria-label="电阻外观">
          <SmdChip code={shownCode} />
          <AxialResistor bands={shownBands} />
        </svg>
      }
      results={ohms !== null ? <>
        <div className="big-result">
          <small>阻值</small>
          <strong className="mono">{formatOhms(ohms, 4)}</strong>
          <span className="mono muted">{ohms.toLocaleString()} Ω · {tolerance}</span>
        </div>
        {s.mode === 'smd' && smd.ok && <p className="field-hint mono">{smd.kind} · {smd.explain}</p>}
        <div className="stats">
          <Stat label="E24 标准值" value={inSeries(ohms, E24, 10) ? '是' : '否'} tone={inSeries(ohms, E24, 10) ? 'ok' : undefined} />
          <Stat label="E96 标准值" value={inSeries(ohms, E96, 100) ? '是' : '否'} tone={inSeries(ohms, E96, 100) ? 'ok' : undefined} />
          <Stat label="最接近 E24" value={formatOhms(nearestInSeries(ohms, 'E24'))} />
          <Stat label="最接近 E96" value={formatOhms(nearestInSeries(ohms, 'E96'))} />
        </div>
        <h3 className="group-title">等效标注</h3>
        <dl className="kv">
          {codes.map(c => <div key={c.code}><dt>{c.kind}</dt><dd className="mono">{c.code}</dd></div>)}
          <div><dt>色环</dt><dd>{shownBands ? shownBands.map(b => color(b).name).join(' ') : '—'}</dd></div>
        </dl>
      </> : <p className="empty">输入有效的丝印或色环后显示结果</p>}
    />
  )
}
