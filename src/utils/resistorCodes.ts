import { E96 } from './e24Resistors'

export type SmdKind = 'jumper' | '3-digit' | '4-digit' | 'R-notation' | 'EIA-96'

export type SmdResult =
  | { ok: true; ohms: number; kind: SmdKind; tolerance: string; explain: string }
  | { ok: false; error: string }

const EIA_MULT: Record<string, number> = { Z: 0.001, Y: 0.01, R: 0.01, X: 0.1, S: 0.1, A: 1, B: 10, H: 10, C: 100, D: 1e3, E: 1e4, F: 1e5 }

export function decodeSmd(raw: string): SmdResult {
  const code = raw.trim().toUpperCase().replace(/\s|Ω/g, '')
  if (!code) return { ok: false, error: '输入贴片电阻上的丝印，例如 103、4992、4R7、01C' }
  if (/^0+$/.test(code)) return { ok: true, ohms: 0, kind: 'jumper', tolerance: '—', explain: '全零表示 0 Ω 跳线电阻' }

  const eia = code.match(/^(\d{2})([ZYRXSABHCDEF])$/)
  if (eia) {
    const idx = Number(eia[1])
    if (idx < 1 || idx > 96) return { ok: false, error: 'EIA-96 代码范围是 01–96' }
    const base = E96[idx - 1]
    const mult = EIA_MULT[eia[2]]
    return { ok: true, ohms: +(base * mult).toPrecision(3), kind: 'EIA-96', tolerance: '±1%', explain: `${eia[1]} → ${base}，${eia[2]} → ×${mult}` }
  }

  const letter = code.match(/^(\d*)([RKM])(\d*)$/)
  if (letter && (letter[1] || letter[3])) {
    const scale = { R: 1, K: 1e3, M: 1e6 }[letter[2] as 'R' | 'K' | 'M']
    const v = parseFloat(`${letter[1] || '0'}.${letter[3] || '0'}`) * scale
    return { ok: true, ohms: +v.toPrecision(4), kind: 'R-notation', tolerance: letter[1].length + letter[3].length >= 3 ? '±1%' : '±5%', explain: `${letter[2]} 代表小数点${scale > 1 ? `，单位 ×${scale}` : ''}` }
  }

  if (/^\d{3}$/.test(code)) {
    const v = Number(code.slice(0, 2)) * 10 ** Number(code[2])
    return { ok: true, ohms: v, kind: '3-digit', tolerance: '±5%', explain: `${code.slice(0, 2)} × 10^${code[2]}` }
  }
  if (/^\d{4}$/.test(code)) {
    const v = Number(code.slice(0, 3)) * 10 ** Number(code[3])
    return { ok: true, ohms: v, kind: '4-digit', tolerance: '±1%', explain: `${code.slice(0, 3)} × 10^${code[3]}` }
  }
  return { ok: false, error: '无法识别。支持 3 位（103）、4 位（4992）、R/K/M 小数点（4R7、2K2）与 EIA-96（01C）' }
}

export interface BandColor { id: string; name: string; hex: string; digit?: number; exp?: number; tol?: string }

export const BAND_COLORS: BandColor[] = [
  { id: 'black', name: '黑', hex: '#1b1b1b', digit: 0, exp: 0 },
  { id: 'brown', name: '棕', hex: '#7a4a2a', digit: 1, exp: 1, tol: '±1%' },
  { id: 'red', name: '红', hex: '#d0352f', digit: 2, exp: 2, tol: '±2%' },
  { id: 'orange', name: '橙', hex: '#f07a1e', digit: 3, exp: 3 },
  { id: 'yellow', name: '黄', hex: '#f2d230', digit: 4, exp: 4 },
  { id: 'green', name: '绿', hex: '#2f9e4f', digit: 5, exp: 5, tol: '±0.5%' },
  { id: 'blue', name: '蓝', hex: '#2f6fd0', digit: 6, exp: 6, tol: '±0.25%' },
  { id: 'violet', name: '紫', hex: '#8a4fd0', digit: 7, exp: 7, tol: '±0.1%' },
  { id: 'grey', name: '灰', hex: '#8c8c8c', digit: 8, exp: 8, tol: '±0.05%' },
  { id: 'white', name: '白', hex: '#f4f4f4', digit: 9, exp: 9 },
  { id: 'gold', name: '金', hex: '#c9a227', exp: -1, tol: '±5%' },
  { id: 'silver', name: '银', hex: '#bfc5c9', exp: -2, tol: '±10%' },
]

const color = (id: string) => BAND_COLORS.find(c => c.id === id)!

/** bands：4 环为 [数字, 数字, 倍率, 误差]，5 环为 [数字, 数字, 数字, 倍率, 误差] */
export function decodeBands(bands: string[]): { ok: true; ohms: number; tolerance: string } | { ok: false; error: string } {
  if (bands.length !== 4 && bands.length !== 5) return { ok: false, error: '只支持 4 环或 5 环' }
  const digits = bands.slice(0, bands.length - 2).map(color)
  const mult = color(bands[bands.length - 2])
  const tol = color(bands[bands.length - 1])
  if (digits.some(d => d.digit === undefined)) return { ok: false, error: '数字环不能是金色或银色' }
  if (mult.exp === undefined) return { ok: false, error: '倍率环颜色无效' }
  if (!tol.tol) return { ok: false, error: `${tol.name}色不是有效的误差环` }
  const sig = Number(digits.map(d => d.digit).join(''))
  return { ok: true, ohms: +(sig * 10 ** mult.exp).toPrecision(4), tolerance: tol.tol }
}

/** 把阻值编码成色环；有效数字放不下时返回 null */
export function encodeBands(ohms: number, count: 4 | 5, tolId = count === 4 ? 'gold' : 'brown'): string[] | null {
  if (ohms <= 0) return null
  const sigDigits = count - 2
  for (let exp = -2; exp <= 9; exp++) {
    const sig = ohms / 10 ** exp
    const rounded = Math.round(sig)
    if (Math.abs(sig - rounded) > 1e-6 * Math.max(1, sig)) continue
    if (rounded < 10 ** (sigDigits - 1) || rounded >= 10 ** sigDigits) continue
    const digits = String(rounded).split('').map(d => BAND_COLORS.find(c => c.digit === Number(d))!.id)
    const mult = BAND_COLORS.find(c => c.exp === exp)!.id
    return [...digits, mult, tolId]
  }
  return null
}

const EIA_LETTER: [number, string][] = [[0.001, 'Z'], [0.01, 'Y'], [0.1, 'X'], [1, 'A'], [10, 'B'], [100, 'C'], [1e3, 'D'], [1e4, 'E'], [1e5, 'F']]

const ORDER: SmdKind[] = ['jumper', 'R-notation', '3-digit', '4-digit', 'EIA-96']

/** 阻值 → 可能的贴片丝印写法 */
export function encodeSmd(ohms: number): { code: string; kind: SmdKind }[] {
  if (ohms === 0) return [{ code: '000', kind: 'jumper' }]
  if (ohms < 0) return []
  const out: { code: string; kind: SmdKind }[] = []
  const exact = (v: number) => Math.abs(v - Math.round(v)) < 1e-6
  if (ohms < 10) {
    const s = ohms < 1 ? ohms.toFixed(2) : String(+ohms.toPrecision(3))
    out.push({ code: (s.includes('.') ? s : `${s}.0`).replace('.', 'R').replace(/^0R/, 'R'), kind: 'R-notation' })
  }
  for (let exp = 0; exp <= 9; exp++) {
    const sig = ohms / 10 ** exp
    if (exact(sig) && sig >= 10 && sig < 100 && ohms >= 10) out.push({ code: `${Math.round(sig)}${exp}`, kind: '3-digit' })
    if (exact(sig) && sig >= 100 && sig < 1000 && ohms >= 100) out.push({ code: `${Math.round(sig)}${exp}`, kind: '4-digit' })
  }
  for (const [mult, letter] of EIA_LETTER) {
    const base = ohms / mult
    const idx = E96.findIndex(v => Math.abs(v - base) < 1e-6 * base)
    if (idx >= 0) out.push({ code: `${String(idx + 1).padStart(2, '0')}${letter}`, kind: 'EIA-96' })
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
}
