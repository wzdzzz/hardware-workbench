export const E24 = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91]

export const E96 = [
  100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174,
  178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309,
  316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475, 487, 499, 511, 523, 536, 549,
  562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976,
]

export type Series = 'E24' | 'E96'

/** 列出 [min, max] 范围内某系列的全部阻值（Ω） */
export function seriesValues(series: Series, min = 1e3, max = 1e7): number[] {
  const base = series === 'E24' ? E24.map(v => v / 10) : E96.map(v => v / 100)
  const out: number[] = []
  for (let exp = -1; exp <= 7; exp++) {
    for (const b of base) {
      const v = +(b * 10 ** exp).toPrecision(3)
      if (v >= min && v <= max) out.push(v)
    }
  }
  return out
}

export function nearestInSeries(ohms: number, series: Series): number {
  if (ohms <= 0) return 0
  return seriesValues(series, 0.1, 1e9).reduce((best, v) => (Math.abs(Math.log(v / ohms)) < Math.abs(Math.log(best / ohms)) ? v : best), 1)
}

export function formatOhms(ohms: number, digits = 3): string {
  if (ohms === 0) return '0 Ω'
  const units: [number, string][] = [[1e6, 'MΩ'], [1e3, 'kΩ'], [1, 'Ω']]
  for (const [scale, unit] of units) {
    if (ohms >= scale) return `${+(ohms / scale).toPrecision(digits)} ${unit}`
  }
  return `${+ohms.toPrecision(digits)} Ω`
}

export interface DividerInput {
  vinMin: number
  vinMax: number
  vref: number          // ADC 可用满量程
  maxLeakUa: number     // 静态漏电流上限
  series: Series
  margin?: number       // 满量程留余量，默认 0.95
}

export interface DividerOption {
  r1: number            // 上臂（Vin → Vadc）
  r2: number            // 下臂（Vadc → GND）
  ratio: number         // r2 / (r1 + r2)
  vadcMin: number
  vadcMax: number
  leakUa: number
  utilization: number   // vadcMax / vref
  rth: number           // ADC 看到的戴维南内阻 r1 ∥ r2
}

export function dividerOf(r1: number, r2: number, input: Pick<DividerInput, 'vinMin' | 'vinMax' | 'vref'>): DividerOption {
  const ratio = r2 / (r1 + r2)
  return {
    r1, r2, ratio,
    vadcMin: input.vinMin * ratio,
    vadcMax: input.vinMax * ratio,
    leakUa: (input.vinMax / (r1 + r2)) * 1e6,
    utilization: (input.vinMax * ratio) / input.vref,
    rth: (r1 * r2) / (r1 + r2),
  }
}

/**
 * 在标准系列里找分压电阻对：
 * 满足 Vadc_max ≤ Vref × margin 且漏电流 ≤ 上限；同一分压比只保留总阻值最小的一组。
 * 排序综合量程利用率和阻抗：总阻值每比下限翻一倍扣 2 个百分点，
 * 避免为了多 1% 利用率推荐 MΩ 级电阻（ADC 采样电容充电慢、易受漏电和噪声影响）。
 */
export function solveDivider(input: DividerInput, count = 5): DividerOption[] {
  const margin = input.margin ?? 0.95
  const minTotal = input.vinMax / (input.maxLeakUa * 1e-6)
  const values = seriesValues(input.series, 1e3, 1e7)
  const best = new Map<string, DividerOption>()
  for (const r2 of values) {
    for (const r1 of values) {
      if (r1 + r2 < minTotal) continue
      const opt = dividerOf(r1, r2, input)
      if (opt.vadcMax > input.vref * margin) continue
      const key = opt.ratio.toPrecision(4)
      const prev = best.get(key)
      if (!prev || r1 + r2 < prev.r1 + prev.r2) best.set(key, opt)
    }
  }
  const score = (o: DividerOption) => o.utilization * 100 - 2 * Math.log2((o.r1 + o.r2) / minTotal)
  return [...best.values()].sort((a, b) => score(b) - score(a)).slice(0, count)
}

/** 推荐 ADC 输入端滤波电容：源阻抗越高越需要电容给采样保持电容“补电” */
export function recommendFilterCap(rth: number): { nf: number; tauMs: number; reason: string } {
  if (rth < 10e3) return { nf: 10, tauMs: (rth * 10e-9) * 1e3, reason: '源阻抗较低，10 nF 滤掉高频噪声即可' }
  const nf = rth > 200e3 ? 1000 : 100
  return { nf, tauMs: rth * nf * 1e-9 * 1e3, reason: '源阻抗较高，电容为 ADC 采样瞬间提供电荷，避免读数偏低' }
}
