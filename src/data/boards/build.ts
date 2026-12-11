import type { PinCategory, PinDefinition, PinFunctions, PinWarningType } from './schema'

type Warn = [PinWarningType, string]
type PinDraft = Omit<PinDefinition, 'id' | 'header' | 'physicalPin' | 'side'>

/** 普通 GPIO：类别由复用功能推导，默认支持上下拉、最大 40 mA */
export function io(gpio: number, functions: PinFunctions, warnings: Warn[] = [], extra: { label?: string; note?: string; inputOnly?: boolean } = {}): PinDraft {
  const categories: PinCategory[] = ['gpio']
  if (functions.adc || functions.dac || functions.touch) categories.push('analog')
  if (functions.spi || functions.i2c || functions.uart || functions.usb) categories.push('comm')
  const input = extra.inputOnly ?? false
  return {
    label: extra.label ?? String(gpio),
    gpio,
    categories,
    functions,
    warnings: warnings.map(([type, message]) => ({ type, message })),
    electrical: input ? { pullupSupported: false, pulldownSupported: false } : { maxCurrentMa: 40, pullupSupported: true, pulldownSupported: true },
    note: extra.note,
  }
}

export function power(label: string, note: string, warnings: Warn[] = []): PinDraft {
  return { label, categories: ['power'], functions: {}, warnings: warnings.map(([type, message]) => ({ type, message })), electrical: { pullupSupported: false, pulldownSupported: false }, note }
}

export function ground(label = 'GND'): PinDraft {
  return { label, categories: ['ground'], functions: {}, warnings: [], electrical: { pullupSupported: false, pulldownSupported: false }, note: '公共地。外设、示波器地夹都要接到这里。' }
}

export function control(label: string, note: string, functions: PinFunctions = {}): PinDraft {
  return { label, categories: ['control'], functions, warnings: [], electrical: { pullupSupported: false, pulldownSupported: false }, note }
}

/** 把一列排针（从天线端开始）展开成带物理序号的引脚定义 */
export function header(name: string, side: 'left' | 'right', drafts: PinDraft[]): PinDefinition[] {
  return drafts.map((d, i) => ({ ...d, id: `${name}_${i + 1}`, header: name, physicalPin: i + 1, side }))
}
