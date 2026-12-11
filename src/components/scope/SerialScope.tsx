import { useEffect, useRef, useState } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { serial } from '../../hooks/useSerialPort'

export const CHANNEL_COLORS = ['#E5B887', '#38BDF8', '#4ADE80', '#A78BFA', '#F87171', '#FBBF24', '#2DD4BF', '#F472B6']

export interface CursorInfo { x: number | null; values: (number | null)[]; marker: number | null }

interface Props {
  channels: string[]
  hidden: Set<string>
  windowS: number | null
  onCursor: (c: CursorInfo) => void
}

const AXIS = { stroke: '#8FA39A', grid: { stroke: 'rgba(143,163,154,0.10)', width: 1 }, ticks: { stroke: 'rgba(143,163,154,0.18)', width: 1 }, font: '11px "JetBrains Mono", Consolas, monospace' }

/**
 * uPlot 实时曲线：数据不经过 React state，
 * requestAnimationFrame 检查环形缓冲版本号，有新数据才 setData。
 */
export default function SerialScope({ channels, hidden, windowS, onCursor }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const plot = useRef<uPlot | null>(null)
  const marker = useRef<number | null>(null)
  const windowRef = useRef(windowS)
  const cursorCb = useRef(onCursor)
  const [size, setSize] = useState({ w: 600, h: 300 })
  windowRef.current = windowS
  cursorCb.current = onCursor

  const emitCursor = (u: uPlot) => {
    const idx = u.cursor.idx
    cursorCb.current({
      x: idx == null ? null : (u.data[0][idx] ?? null),
      values: u.series.slice(1).map((_, i) => (idx == null ? null : ((u.data[i + 1] as (number | null)[])[idx] ?? null))),
      marker: marker.current,
    })
  }

  // 通道集合变化时重建图表
  useEffect(() => {
    const el = box.current
    if (!el) return
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: el.clientHeight,
      legend: { show: false },
      scales: { x: { time: false } },
      cursor: { drag: { x: false, y: false, setScale: false }, points: { size: 7, fill: '#0B1210' } },
      axes: [
        { ...AXIS, values: (_u, vals) => vals.map(v => `${+v.toFixed(2)}s`) },
        { ...AXIS, size: 56 },
      ],
      series: [{}, ...channels.map((name, i) => ({ label: name, stroke: CHANNEL_COLORS[i % CHANNEL_COLORS.length], width: 1.6, spanGaps: true, points: { show: false }, show: !hidden.has(name) }))],
      hooks: {
        setCursor: [emitCursor],
        draw: [u => {
          if (marker.current === null) return
          const x = u.valToPos(marker.current, 'x', true)
          if (x < u.bbox.left || x > u.bbox.left + u.bbox.width) return
          const ctx = u.ctx
          ctx.save()
          ctx.strokeStyle = '#E5B887'
          ctx.setLineDash([5, 4])
          ctx.lineWidth = 1.2 * devicePixelRatio
          ctx.beginPath()
          ctx.moveTo(x, u.bbox.top)
          ctx.lineTo(x, u.bbox.top + u.bbox.height)
          ctx.stroke()
          ctx.fillStyle = '#E5B887'
          ctx.font = `${11 * devicePixelRatio}px monospace`
          ctx.fillText('A', x + 4 * devicePixelRatio, u.bbox.top + 12 * devicePixelRatio)
          ctx.restore()
        }],
      },
    }
    const u = new uPlot(opts, [[], ...channels.map(() => [])], el)
    plot.current = u
    // 点击放置/移除参考游标 A，用来量 ΔT
    const onClick = () => {
      const left = u.cursor.left ?? -1
      if (left < 0) return
      const x = u.posToVal(left, 'x')
      marker.current = marker.current !== null && Math.abs(u.valToPos(marker.current, 'x') - left) < 6 ? null : x
      u.redraw(false)
      emitCursor(u)
    }
    u.over.addEventListener('click', onClick)
    return () => {
      u.over.removeEventListener('click', onClick)
      u.destroy()
      plot.current = null
    }
    // 只按通道名重建；显隐由下方单独同步
  }, [channels.join('\u0000')])

  useEffect(() => {
    const u = plot.current
    if (!u) return
    channels.forEach((name, i) => {
      const show = !hidden.has(name)
      if (u.series[i + 1].show !== show) u.setSeries(i + 1, { show })
    })
  }, [hidden, channels])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => { plot.current?.setSize({ width: size.w, height: size.h }) }, [size])

  // 60 fps 拉取环形缓冲
  useEffect(() => {
    let raf = 0
    let seen = -1
    let lastWindow: number | null | undefined
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const u = plot.current
      if (!u) return
      const ring = serial.ring
      if (ring.names.length !== u.series.length - 1) return
      if (ring.version === seen && lastWindow === windowRef.current) return
      seen = ring.version
      lastWindow = windowRef.current
      const snap = ring.snapshot()
      const xs = snap.t.map(t => (t - serial.t0) / 1000)
      u.setData([xs, ...snap.series] as uPlot.AlignedData, true)
      const w = windowRef.current
      if (w && xs.length > 1) {
        // 数据不足一个时间窗时从左侧开始填充，满了之后向左滚动
        const first = xs[0]
        const last = xs[xs.length - 1]
        u.setScale('x', last - first < w ? { min: first, max: first + w } : { min: last - w, max: last })
      }
    }
    loop()
    return () => cancelAnimationFrame(raf)
  }, [])

  return <div className="scope-plot" ref={box} />
}
