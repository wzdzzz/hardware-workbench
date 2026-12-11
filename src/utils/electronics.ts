export interface BatteryInput {
  capacityMah: number
  usablePct: number          // 可用容量（截止电压、老化、低温）
  regulator: 'ldo' | 'dcdc'
  ldoQuiescentUa: number
  dcdcEfficiencyPct: number
  vbat: number               // 电池标称电压
  vout: number               // 系统电压
  activeMa: number
  activeS: number
  sleepUa: number
  periodMin: number          // 唤醒周期
}

export interface BatteryResult {
  loadAvgMa: number          // 负载侧平均电流
  batteryAvgMa: number       // 电池侧平均电流
  hours: number
  days: number
  share: { active: number; sleep: number; regulator: number }  // 电池侧电流构成（比例）
  dutyPct: number
}

export function batteryLife(i: BatteryInput): BatteryResult {
  const periodS = Math.max(i.periodMin * 60, 0.001)
  const activeS = Math.min(i.activeS, periodS)
  const sleepMa = i.sleepUa / 1000
  const activeQ = i.activeMa * activeS
  const sleepQ = sleepMa * (periodS - activeS)
  const loadAvgMa = (activeQ + sleepQ) / periodS
  let batteryAvgMa: number
  let regulatorMa: number
  if (i.regulator === 'ldo') {
    regulatorMa = i.ldoQuiescentUa / 1000
    batteryAvgMa = loadAvgMa + regulatorMa
  } else {
    const k = i.vout / (i.vbat * (i.dcdcEfficiencyPct / 100))
    batteryAvgMa = loadAvgMa * k
    regulatorMa = batteryAvgMa - loadAvgMa
  }
  const hours = (i.capacityMah * (i.usablePct / 100)) / batteryAvgMa
  const scale = batteryAvgMa > 0 ? 1 / batteryAvgMa : 0
  const toBattery = i.regulator === 'ldo' ? 1 : batteryAvgMa / (loadAvgMa || 1)
  return {
    loadAvgMa,
    batteryAvgMa,
    hours,
    days: hours / 24,
    share: {
      active: (activeQ / periodS) * toBattery * scale,
      sleep: (sleepQ / periodS) * toBattery * scale,
      regulator: i.regulator === 'ldo' ? regulatorMa * scale : 0,
    },
    dutyPct: (activeS / periodS) * 100,
  }
}

/** LEDC 定时器时钟（APB 80 MHz）下，某频率可用的最大占空比位宽 */
export function ledcMaxResolution(freqHz: number, chipMaxBits: number, clockHz = 80e6): number {
  if (freqHz <= 0) return chipMaxBits
  return Math.max(0, Math.min(chipMaxBits, Math.floor(Math.log2(clockHz / freqHz))))
}

export interface PwmInfo {
  periodUs: number
  highUs: number
  lowUs: number
  bits: number
  steps: number
  dutyValue: number          // ledcWrite 写入的整数
  actualDutyPct: number      // 量化后的实际占空比
}

export function pwmInfo(freqHz: number, dutyPct: number, chipMaxBits: number): PwmInfo {
  const periodUs = 1e6 / freqHz
  const bits = ledcMaxResolution(freqHz, chipMaxBits)
  const steps = 2 ** bits
  const dutyValue = Math.round((dutyPct / 100) * steps)
  return {
    periodUs,
    highUs: (periodUs * dutyPct) / 100,
    lowUs: periodUs * (1 - dutyPct / 100),
    bits,
    steps,
    dutyValue,
    actualDutyPct: (dutyValue / steps) * 100,
  }
}

/** 脉冲方波的傅里叶系数（余弦项），给 Web Audio PeriodicWave 用：a_n = 2/(nπ)·sin(nπd) */
export function pulseWaveCoefficients(dutyPct: number, harmonics = 64): { real: Float32Array; imag: Float32Array } {
  const d = Math.min(Math.max(dutyPct / 100, 0.001), 0.999)
  const real = new Float32Array(harmonics + 1)
  const imag = new Float32Array(harmonics + 1)
  for (let n = 1; n <= harmonics; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * d)
  return { real, imag }
}

export function formatDuration(hours: number): string {
  if (!Number.isFinite(hours)) return '∞'
  if (hours < 1) return `${(hours * 60).toFixed(0)} 分钟`
  if (hours < 48) return `${hours.toFixed(1)} 小时`
  if (hours < 24 * 365) return `${(hours / 24).toFixed(1)} 天`
  return `${(hours / 24 / 365).toFixed(1)} 年`
}

export function formatTime(us: number): string {
  if (us >= 1e6) return `${+(us / 1e6).toPrecision(4)} s`
  if (us >= 1e3) return `${+(us / 1e3).toPrecision(4)} ms`
  return `${+us.toPrecision(4)} µs`
}

export function formatFreq(hz: number): string {
  return hz >= 1000 ? `${+(hz / 1000).toPrecision(4)} kHz` : `${+hz.toPrecision(4)} Hz`
}
