export type MockFormat = 'kv' | 'csv' | 'json'

/** 确定性伪随机噪声（同一时刻同一通道结果相同），避免依赖 Math.random 便于复现 */
function noise(t: number, seed: number) {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

/**
 * 模拟传感器输出一行文本，t 为秒：
 * - sine：1 Hz 正弦 + 噪声
 * - square：0.5 Hz 方波（0/1）
 * - bat：4.2 V → 3.3 V 放电曲线，120 s 循环
 */
export function mockLine(t: number, format: MockFormat): string {
  const sine = Math.sin(2 * Math.PI * t) + noise(t, 1) * 0.06
  const square = Math.floor(t * 1) % 2 === 0 ? 1 : 0
  const phase = (t % 120) / 120
  const bat = 4.2 - 0.9 * (0.15 * phase + 0.85 * phase ** 3) + noise(t, 2) * 0.004
  const v = { sine: +sine.toFixed(3), square, bat: +bat.toFixed(3) }
  if (format === 'json') return JSON.stringify(v)
  if (format === 'csv') return `${v.sine},${v.square},${v.bat}`
  return `sine:${v.sine}, square:${v.square}, bat:${v.bat}`
}
