export const MAX_CHANNELS = 8

/** 定长多通道环形缓冲：时间戳一列 + 每通道一列 Float64Array，缺失值记 NaN */
export class SampleRing {
  readonly capacity: number
  private t: Float64Array
  private cols = new Map<string, Float64Array>()
  private head = 0
  size = 0
  /** 每写入一次加一，绘图循环据此判断是否需要重绘 */
  version = 0
  names: string[] = []

  constructor(capacity = 2000) {
    this.capacity = capacity
    this.t = new Float64Array(capacity)
  }

  push(time: number, values: [string, number][]) {
    for (const [name] of values) {
      if (!this.cols.has(name) && this.names.length < MAX_CHANNELS) {
        this.cols.set(name, new Float64Array(this.capacity).fill(NaN))
        this.names = [...this.names, name]
      }
    }
    const i = this.head
    this.t[i] = time
    for (const col of this.cols.values()) col[i] = NaN
    for (const [name, v] of values) {
      const col = this.cols.get(name)
      if (col) col[i] = v
    }
    this.head = (i + 1) % this.capacity
    this.size = Math.min(this.size + 1, this.capacity)
    this.version++
  }

  clear() {
    this.cols.clear()
    this.names = []
    this.head = 0
    this.size = 0
    this.version++
  }

  private order(): number[] {
    const start = (this.head - this.size + this.capacity) % this.capacity
    return Array.from({ length: this.size }, (_, k) => (start + k) % this.capacity)
  }

  /** 按时间从旧到新输出；NaN 变成 null（uPlot 用 null 表示断点） */
  snapshot(): { t: number[]; series: (number | null)[][] } {
    const idx = this.order()
    const t = idx.map(i => this.t[i])
    const series = this.names.map(n => {
      const col = this.cols.get(n)!
      return idx.map(i => (Number.isNaN(col[i]) ? null : col[i]))
    })
    return { t, series }
  }

  latest(name: string): number | null {
    const col = this.cols.get(name)
    if (!col || !this.size) return null
    for (let k = 1; k <= this.size; k++) {
      const v = col[(this.head - k + this.capacity) % this.capacity]
      if (!Number.isNaN(v)) return v
    }
    return null
  }

  toCSV(t0 = 0): string {
    const { t, series } = this.snapshot()
    const rows = [['time_ms', ...this.names].join(',')]
    t.forEach((time, i) => rows.push([(time - t0).toFixed(1), ...series.map(s => (s[i] ?? ''))].join(',')))
    return rows.join('\n')
  }
}
