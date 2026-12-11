import { useSyncExternalStore } from 'react'
import { mockLine, type MockFormat } from '../utils/mockSignal'
import { SampleRing } from '../utils/ringBuffer'
import { parseLine } from '../utils/serialParser'

export type SerialStatus = 'idle' | 'connecting' | 'connected' | 'mock'
export type LineEnding = '' | '\n' | '\r\n'

export interface LogEntry { id: number; t: number; dir: 'rx' | 'tx' | 'sys'; text: string; bytes: Uint8Array }

export interface SessionState {
  status: SerialStatus
  baud: number
  capturing: boolean
  mockFormat: MockFormat
  portLabel: string
  error: string
  channels: string[]
  logVersion: number
}

export const BAUD_RATES = [9600, 19200, 38400, 57600, 74880, 115200, 230400, 460800, 921600]
const LOG_LIMIT = 1500
const MAX_LINE = 4096

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/**
 * 串口会话单例：不随组件卸载断开，切换模块后连接与缓冲都保留。
 * 高频数据只写入环形缓冲（ring.version 递增），由示波器的 rAF 循环拉取；
 * React 只订阅低频状态（连接状态、通道列表、日志版本号，日志通知节流到 10 Hz）。
 */
class SerialSession {
  readonly supported = typeof navigator !== 'undefined' && 'serial' in navigator
  readonly ring = new SampleRing(2000)
  readonly log: LogEntry[] = []
  /** 时间零点（performance.now 毫秒），清空缓冲时重置 */
  t0 = performance.now()

  private state: SessionState = { status: 'idle', baud: 115200, capturing: true, mockFormat: 'kv', portLabel: '', error: '', channels: [], logVersion: 0 }
  private listeners = new Set<() => void>()
  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private readLoop: Promise<void> | null = null
  private pending: number[] = []
  private nextId = 1
  private logTimer = 0
  private mockTimer = 0
  private mockStart = 0

  constructor() {
    if (this.supported) {
      navigator.serial!.addEventListener('disconnect', e => {
        if (e.target === this.port) { this.sys('设备已拔出'); void this.teardown() }
      })
    }
  }

  get = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  private patch(p: Partial<SessionState>) {
    this.state = { ...this.state, ...p }
    this.listeners.forEach(l => l())
  }

  private bumpLog() {
    if (this.logTimer) return
    this.logTimer = window.setTimeout(() => {
      this.logTimer = 0
      this.patch({ logVersion: this.state.logVersion + 1, channels: this.ring.names })
    }, 100)
  }

  private append(dir: LogEntry['dir'], bytes: Uint8Array, text: string, t = performance.now()) {
    this.log.push({ id: this.nextId++, t, dir, bytes, text })
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT)
    this.bumpLog()
  }

  sys(text: string) { this.append('sys', new Uint8Array(), text) }

  /** 一行完整数据：记日志，能解析出数值就写入环形缓冲 */
  private handleLine(bytes: Uint8Array, t = performance.now()) {
    const text = decoder.decode(bytes).replace(/\r$/, '')
    this.append('rx', bytes, text, t)
    if (!this.state.capturing) return
    const parsed = parseLine(text)
    if (parsed) {
      const before = this.ring.names.length
      this.ring.push(t, parsed.values)
      if (this.ring.names.length !== before) this.patch({ channels: this.ring.names })
    }
  }

  private handleChunk(chunk: Uint8Array) {
    for (const b of chunk) {
      if (b === 0x0a) {
        this.handleLine(Uint8Array.from(this.pending))
        this.pending = []
      } else {
        this.pending.push(b)
        if (this.pending.length >= MAX_LINE) { this.handleLine(Uint8Array.from(this.pending)); this.pending = [] }
      }
    }
  }

  setBaud(baud: number) { this.patch({ baud }) }
  setMockFormat(mockFormat: MockFormat) { this.patch({ mockFormat }) }
  setCapturing(capturing: boolean) { this.patch({ capturing }) }

  async connect() {
    if (!this.supported) { this.patch({ error: '当前浏览器不支持 Web Serial，请用 Chrome / Edge 打开' }); return }
    if (this.state.status !== 'idle') await this.disconnect()
    this.patch({ status: 'connecting', error: '' })
    try {
      const port = await navigator.serial!.requestPort()
      await port.open({ baudRate: this.state.baud, bufferSize: 64 * 1024 })
      // 释放 EN / IO0，避免部分驱动在打开时把 ESP32 卡在复位或下载模式
      await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => undefined)
      this.port = port
      const info = port.getInfo()
      const label = info.usbVendorId !== undefined ? `USB ${info.usbVendorId.toString(16).padStart(4, '0')}:${(info.usbProductId ?? 0).toString(16).padStart(4, '0')}` : '串口'
      if (!this.ring.size) this.t0 = performance.now()
      this.patch({ status: 'connected', portLabel: label })
      this.sys(`已连接 ${label} @ ${this.state.baud}`)
      this.readLoop = this.read(port)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      this.patch({ status: 'idle', error: /No port selected|NotFoundError/i.test(msg) ? '' : `连接失败：${msg}` })
    }
  }

  private async read(port: SerialPort) {
    while (port.readable && this.port === port) {
      const reader = port.readable.getReader()
      this.reader = reader
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value) this.handleChunk(value)
        }
      } catch (e) {
        // 帧错误、缓冲溢出等可恢复错误：记一笔后重新拿 reader
        if (this.port === port) this.sys(`读取错误：${e instanceof Error ? e.message : String(e)}`)
      } finally {
        reader.releaseLock()
        this.reader = null
      }
    }
  }

  private async teardown() {
    const port = this.port
    this.port = null
    try { await this.reader?.cancel() } catch { /* 已断开 */ }
    try { await this.readLoop } catch { /* 忽略 */ }
    try { await port?.close() } catch { /* 拔出后关闭会报错 */ }
    this.readLoop = null
    this.patch({ status: 'idle', portLabel: '' })
  }

  async disconnect() {
    if (this.state.status === 'mock') { this.stopMock(); return }
    if (!this.port) return
    await this.teardown()
    this.sys('已断开')
  }

  async send(payload: Uint8Array, display: string) {
    if (this.state.status === 'mock') {
      this.append('tx', payload, display)
      window.setTimeout(() => this.handleLine(encoder.encode(`ack ${display.trim()}`)), 30)
      return
    }
    if (!this.port?.writable) { this.patch({ error: '未连接，无法发送' }); return }
    const writer = this.port.writable.getWriter()
    try {
      await writer.write(payload)
      this.append('tx', payload, display)
    } catch (e) {
      this.patch({ error: `发送失败：${e instanceof Error ? e.message : String(e)}` })
    } finally {
      writer.releaseLock()
    }
  }

  sendText(text: string, ending: LineEnding) {
    return this.send(encoder.encode(text + ending), text)
  }

  /** 经典 ESP32 自动下载电路：RTS 拉低 EN 复位，DTR 保持高让 IO0 为高 → 正常启动 */
  async resetBoard() {
    if (!this.port) return
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: true })
    await sleep(120)
    await this.port.setSignals({ dataTerminalReady: false, requestToSend: false })
    this.sys('已通过 RTS 复位开发板')
  }

  startMock() {
    if (this.state.status === 'connected') return
    this.stopMock()
    this.mockStart = performance.now()
    if (!this.ring.size) this.t0 = this.mockStart
    let last = this.mockStart
    // 100 Hz 采样；按真实流逝时间补齐，后台节流后也不会丢点或挤成一团
    this.mockTimer = window.setInterval(() => {
      const now = performance.now()
      for (let t = last + 10; t <= now; t += 10) {
        const line = mockLine((t - this.mockStart) / 1000, this.state.mockFormat)
        this.handleLine(encoder.encode(line), t)
        last = t
      }
      if (now - last > 1000) last = now
    }, 16)
    this.patch({ status: 'mock', portLabel: '模拟信号', error: '' })
    this.sys('模拟信号已启动：sine 1 Hz、square 0.5 Hz、bat 放电曲线')
  }

  stopMock() {
    if (!this.mockTimer) return
    window.clearInterval(this.mockTimer)
    this.mockTimer = 0
    this.patch({ status: 'idle', portLabel: '' })
    this.sys('模拟信号已停止')
  }

  clearData() {
    this.ring.clear()
    this.t0 = performance.now()
    this.patch({ channels: [] })
  }

  clearLog() {
    this.log.length = 0
    this.bumpLog()
  }

  dismissError() { this.patch({ error: '' }) }

  exportCSV() {
    const csv = this.ring.toCSV(this.t0)
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `scope-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }
}

export const serial = new SerialSession()

export function useSerialPort() {
  return useSyncExternalStore(serial.subscribe, serial.get, serial.get)
}
