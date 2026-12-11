import { useEffect, useRef, useState } from 'react'
import { Copy, Volume2, VolumeX } from 'lucide-react'
import { boardById } from '../../data/boards'
import { useBoardId } from '../../hooks/useWorkbench'
import { formatFreq, formatTime, pulseWaveCoefficients, pwmInfo } from '../../utils/electronics'
import { createStore, useStore } from '../../utils/store'
import { copyText, SliderField, Stat } from '../ui'
import CalcLayout from './CalcLayout'

const store = createStore({ freq: 1000, duty: 50, pin: 25 }, 'hw.calc.pwm')

const QUICK = [
  { name: '50 Hz 舵机', freq: 50, duty: 7.5 },
  { name: '1 kHz 蜂鸣器', freq: 1000, duty: 50 },
  { name: '2.7 kHz 谐振', freq: 2700, duty: 50 },
  { name: '5 kHz LED', freq: 5000, duty: 30 },
  { name: '20 kHz 无声调光', freq: 20000, duty: 40 },
]

/** Web Audio 播放任意占空比的脉冲波（PeriodicWave 合成） */
function useTone(freq: number, duty: number) {
  const [playing, setPlaying] = useState(false)
  const ctx = useRef<AudioContext | null>(null)
  const osc = useRef<OscillatorNode | null>(null)

  const apply = () => {
    if (!ctx.current || !osc.current) return
    const { real, imag } = pulseWaveCoefficients(duty)
    osc.current.setPeriodicWave(ctx.current.createPeriodicWave(real, imag))
    osc.current.frequency.setTargetAtTime(freq, ctx.current.currentTime, 0.01)
  }

  const stop = () => {
    osc.current?.stop()
    osc.current?.disconnect()
    osc.current = null
    setPlaying(false)
  }

  const start = () => {
    ctx.current ??= new AudioContext()
    void ctx.current.resume()
    const gain = ctx.current.createGain()
    gain.gain.value = 0.05
    gain.connect(ctx.current.destination)
    osc.current = ctx.current.createOscillator()
    osc.current.connect(gain)
    apply()
    osc.current.start()
    setPlaying(true)
  }

  useEffect(apply, [freq, duty])
  useEffect(() => () => { osc.current?.stop(); void ctx.current?.close() }, [])

  return { playing, toggle: () => (playing ? stop() : start()) }
}

function Waveform({ freq, duty, highUs, periodUs }: { freq: number; duty: number; highUs: number; periodUs: number }) {
  const W = 560, H = 300, L = 50, R = 24, top = 70, bot = 210
  const periods = 3
  const pw = (W - L - R) / periods
  const hw = (pw * duty) / 100
  let d = `M${L} ${bot}`
  for (let i = 0; i < periods; i++) {
    const x = L + i * pw
    d += duty <= 0 ? `L${x + pw} ${bot}` : duty >= 100 ? `L${x} ${top}L${x + pw} ${top}` : `L${x} ${bot}L${x} ${top}L${x + hw} ${top}L${x + hw} ${bot}L${x + pw} ${bot}`
  }
  const arrow = (x1: number, x2: number, y: number, label: string, cls = '') => (
    <g className={`dim-line ${cls}`}>
      <path d={`M${x1} ${y}H${x2}M${x1} ${y - 5}V${y + 5}M${x2} ${y - 5}V${y + 5}`} />
      <text x={(x1 + x2) / 2} y={y - 8} textAnchor="middle">{label}</text>
    </g>
  )
  return (
    <svg className="figure-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="PWM 波形">
      <line className="grid" x1={L} x2={W - R} y1={top} y2={top} />
      <line className="grid strong" x1={L} x2={W - R} y1={bot} y2={bot} />
      <text className="axis" x={L - 8} y={top + 4} textAnchor="end">3.3V</text>
      <text className="axis" x={L - 8} y={bot + 4} textAnchor="end">0</text>
      {Array.from({ length: periods + 1 }, (_, i) => <line key={i} className="grid" x1={L + i * pw} x2={L + i * pw} y1={top - 20} y2={bot + 20} />)}
      <path className="trace" d={d} />
      {duty > 0 && duty < 100 && arrow(L, L + hw, top - 22, `高电平 ${formatTime(highUs)}`, 'copper')}
      {arrow(L, L + pw, bot + 40, `周期 ${formatTime(periodUs)} · ${formatFreq(freq)}`)}
      <text className="axis" x={W - R} y={top - 30} textAnchor="end">占空比 {duty}%</text>
    </svg>
  )
}

export default function PwmBuzzerCalc() {
  const s = useStore(store)
  const set = (p: Partial<typeof s>) => store.set(prev => ({ ...prev, ...p }))
  const board = boardById(useBoardId())
  const info = pwmInfo(s.freq, s.duty, board.specs.ledcMaxBits)
  const tone = useTone(s.freq, s.duty)
  const servo = s.freq >= 40 && s.freq <= 60
  const servoAngle = Math.min(180, Math.max(0, ((info.highUs - 500) / 2000) * 180))

  const code = `#define PWM_PIN  ${s.pin}
#define PWM_FREQ ${Math.round(s.freq)}
#define PWM_BITS ${info.bits}

void setup() {
  ledcAttach(PWM_PIN, PWM_FREQ, PWM_BITS);   // arduino-esp32 3.x
  ledcWrite(PWM_PIN, ${info.dutyValue});          // ${info.actualDutyPct.toFixed(2)}% 占空比
}

void loop() {}`

  return (
    <CalcLayout
      figureTitle="PWM 波形"
      figureExtra={<button className={`btn sm ${tone.playing ? 'active' : 'primary'}`} onClick={tone.toggle}>{tone.playing ? <VolumeX size={14} /> : <Volume2 size={14} />}{tone.playing ? '停止' : '试听音调'}</button>}
      controls={<>
        <div className="presets">{QUICK.map(q => <button key={q.name} className={`chip ${s.freq === q.freq ? 'active' : ''}`} onClick={() => set({ freq: q.freq, duty: q.duty })}>{q.name}</button>)}</div>
        <SliderField label="频率" value={s.freq} min={20} max={20000} log unit="Hz" onChange={x => set({ freq: x })} />
        <SliderField label="占空比" value={s.duty} min={0} max={100} step={0.5} unit="%" onChange={x => set({ duty: x })} />
        <SliderField label="输出引脚" value={s.pin} min={0} max={48} unit="GPIO" onChange={x => set({ pin: Math.round(x) })} hint="只影响生成的代码。" />
        <p className="field-hint">试听用 Web Audio 合成同频率、同占空比的脉冲波。音量已调低；16 kHz 以上大多数人听不到。0% 和 100% 是直流，没有声音。</p>
      </>}
      figure={<Waveform freq={s.freq} duty={s.duty} highUs={info.highUs} periodUs={info.periodUs} />}
      results={<>
        <div className="stats">
          <Stat label="周期" value={formatTime(info.periodUs)} tone="copper" />
          <Stat label="高电平脉宽" value={formatTime(info.highUs)} />
          <Stat label="低电平" value={formatTime(info.lowUs)} />
          <Stat label="LEDC 最大位宽" value={`${info.bits}-bit`} tone="ok" />
          <Stat label="占空比档位" value={info.steps.toLocaleString()} />
          <Stat label="ledcWrite 值" value={info.dutyValue} />
        </div>
        <p className="field-hint">{board.name}：LEDC 时钟 80 MHz，位宽 ≤ log₂(80 MHz / f)，芯片上限 {board.specs.ledcMaxBits} bit。实际占空比量化为 {info.actualDutyPct.toFixed(3)}%。</p>
        {servo && (
          <div className="servo">
            <h3 className="group-title">舵机换算</h3>
            <p className="mono">脉宽 {info.highUs.toFixed(0)} µs → 约 {servoAngle.toFixed(0)}°</p>
            <p className="field-hint">常见舵机：500 µs = 0°，1500 µs = 90°，2500 µs = 180°（50 Hz 下占空比 2.5%–12.5%）。</p>
          </div>
        )}
        <div className="code-head"><h3 className="group-title">Arduino 代码</h3><button className="text-btn" onClick={() => copyText(code, '已复制代码')}><Copy size={12} />复制</button></div>
        <pre className="code">{code}</pre>
      </>}
    />
  )
}
