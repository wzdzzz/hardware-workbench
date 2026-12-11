export type ParsedLine = { format: 'kv' | 'csv' | 'json'; values: [string, number][] }

const KV = /(?:^|[\s,;{(])([A-Za-z_][\w.-]*)\s*[:=]\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?=$|[\s,;})])/gi
const NUM = /^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i

function flatten(obj: unknown, prefix: string, out: [string, number][]) {
  if (typeof obj === 'number' && Number.isFinite(obj)) { out.push([prefix, obj]); return }
  if (typeof obj === 'boolean') { out.push([prefix, obj ? 1 : 0]); return }
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  }
}

/**
 * 解析一行串口文本：
 * - JSON 行：{"ax":0.12,"ay":-0.05} → 数值字段（嵌套用点号连接）
 * - 键值对：temp:26.5, bat=4.12 → 按键名
 * - 纯数字 CSV/空格分隔：26.5, 4.12 128 → CH1、CH2…
 * 普通日志行返回 null。
 */
export function parseLine(raw: string): ParsedLine | null {
  const line = raw.trim()
  if (!line) return null

  if (line.startsWith('{') && line.endsWith('}')) {
    try {
      const values: [string, number][] = []
      flatten(JSON.parse(line), '', values)
      return values.length ? { format: 'json', values } : null
    } catch { /* 不是合法 JSON，继续尝试其它格式 */ }
  }

  const tokens = line.split(/[\s,;\t]+/).filter(Boolean)
  if (tokens.length && tokens.every(t => NUM.test(t))) {
    return { format: 'csv', values: tokens.map((t, i) => [`CH${i + 1}`, Number(t)]) }
  }

  const values: [string, number][] = []
  for (const m of line.matchAll(KV)) values.push([m[1], Number(m[2])])
  return values.length ? { format: 'kv', values } : null
}

/** "AA 55 0x01 ff" → 字节；格式错误返回 null */
export function parseHex(text: string): Uint8Array | null {
  const tokens = text.trim().split(/[\s,]+/).filter(Boolean).map(t => t.replace(/^0x/i, ''))
  if (!tokens.length || tokens.some(t => !/^[0-9a-f]{1,2}$/i.test(t))) return null
  return Uint8Array.from(tokens.map(t => parseInt(t, 16)))
}

export const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
