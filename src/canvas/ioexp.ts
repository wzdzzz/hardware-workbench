import type { ChipKind, Role, SketchParts } from '../data/peripherals'
import { deviceSpec, instanceIndex, type CanvasDevice, type CanvasDoc, type DeviceSpec } from './model'
import type { Net } from './nets'

export const CHIP_NAME: Record<ChipKind, string> = { pcf8574: 'PCF8574', mcp23017: 'MCP23017', pca9685: 'PCA9685' }

/** 扩展口在代码里的编号 */
export const portIndex = (spec: DeviceSpec, pin: string) => spec.chip?.ports.indexOf(pin) ?? -1

/** 信号能否接到这种芯片的扩展口：可以返回 null，不行返回原因 */
export function portFit(chip: ChipKind, role: Role): string | null {
  if (role.bus) return '总线信号要直连 GPIO，扩展芯片本身就挂在 I²C 上'
  if (role.need === 'adc') return '需要 ADC 读模拟量，扩展芯片只有数字口'
  if (!role.expander) return '需要直连 GPIO：时序要求高（单总线、测脉宽、灯带、编码器）或驱动库直接操作引脚'
  if (chip === 'pca9685') return role.need === 'output' ? null : 'PCA9685 只能输出，不能读输入，换 PCF8574 / MCP23017'
  return role.expander === 'io' ? null : `需要 ${role.expander === 'servo' ? '舵机脉冲' : 'PWM'}，${CHIP_NAME[chip]} 只有开关量，换 PCA9685`
}

export interface PortRef { dev: CanvasDevice; spec: DeviceSpec; kind: ChipKind; pin: string; index: number }

/** 网络恰好接了一个扩展口、没有 GPIO 和电源轨时，返回这个扩展口 */
export function portOf(doc: CanvasDoc, net: Net | undefined): PortRef | null {
  if (!net || net.ports.length !== 1 || net.gpios.length || net.rails.length) return null
  const { uid, pin } = net.ports[0]
  const dev = doc.devices.find(d => d.uid === uid)
  const spec = dev && deviceSpec(dev)
  if (!dev || !spec?.chip) return null
  return { dev, spec, kind: spec.chip.kind, pin, index: portIndex(spec, pin) }
}

/** 扩展芯片在代码里的对象名：同型号第 2 块起加序号（pcf、pcf2…） */
export function chipVar(doc: CanvasDoc, dev: CanvasDevice): string {
  const obj = deviceSpec(dev).chip!.obj
  const n = instanceIndex(doc, dev.uid)
  return n > 1 ? `${obj}${n}` : obj
}

// ---------- 代码生成 ----------

/** 接在扩展口上的信号：宏名 → 所在芯片 */
export type PortMacros = Map<string, { obj: string; kind: ChipKind; role: Role }>

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** PCA9685 当开关量输出用的函数名（定义在芯片自己的代码里，每块芯片一份） */
export const pcaDigital = (obj: string) => `${obj}Digital`

/**
 * 把配方代码里对扩展口信号的 pinMode / digitalWrite / digitalRead 改成扩展芯片的调用。
 * PCF8574 没有方向寄存器，pinMode(…, OUTPUT) 直接去掉；PCA9685 的开关量输出改成全开 / 全关。
 * 改完宏还有别的用法（ledc、Stepper、舵机库……）说明配方代码不能直接用，返回 null。
 */
export function rewriteForPorts(parts: SketchParts, ports: PortMacros): SketchParts | null {
  const fix = (code: string) => {
    for (const [macro, { obj, kind }] of ports) {
      const m = esc(macro)
      const call = (fn: string) => new RegExp(`(?<![.\\w])${fn}\\(\\s*${m}\\b`, 'g')
      const outputMode = new RegExp(`(?<![.\\w])pinMode\\(\\s*${m}\\s*,\\s*OUTPUT\\s*\\);[ \\t]*\\n?`, 'g')
      if (kind === 'pca9685') {
        code = code.replace(outputMode, '')
        code = code.replace(call('digitalWrite'), `${pcaDigital(obj)}(${macro}`)
      } else {
        if (kind === 'pcf8574') code = code.replace(outputMode, '')
        code = code.replace(call('(pinMode|digitalWrite|digitalRead)'), (_s, fn: string) => `${obj}.${fn}(${macro}`)
      }
    }
    return code
  }
  const out = { ...parts, globals: fix(parts.globals), setup: fix(parts.setup), loop: fix(parts.loop) }
  // 改写后还剩下的宏用法必须都是扩展芯片的调用
  const body = `${out.globals}\n${out.setup}\n${out.loop}`
  for (const [macro, { obj, kind }] of ports) {
    const done = kind === 'pca9685' ? `${esc(pcaDigital(obj))}\\(` : `${esc(obj)}\\.(?:pinMode|digitalWrite|digitalRead)\\(`
    const rest = body.replace(new RegExp(`${done}${esc(macro)}\\b`, 'g'), '')
    if (new RegExp(`\\b${esc(macro)}\\b`).test(rest)) return null
  }
  return out
}

/**
 * 配方代码不能直接改写时的通用代码：初始化每个信号（GPIO 用 pinMode，扩展口用芯片的调用），
 * 接在 PCA9685 上的舵机给出按角度扫动的示例，其它情况留 TODO。
 */
export function genericPortParts(name: string, roles: { role: Role; macro: string; port?: { obj: string; kind: ChipKind } }[]): SketchParts {
  const globals: string[] = []
  const setup: string[] = []
  const loop: string[] = []
  let every: number | undefined
  const servo = roles.filter(r => r.port?.kind === 'pca9685' && r.role.expander === 'servo')
  if (servo.length) globals.push('uint16_t servoTicks(int deg) { return map(constrain(deg, 0, 180), 0, 180, 102, 512); }   // 50 Hz 下 0.5–2.5 ms')
  if (servo.length < roles.filter(r => r.port).length || roles.some(r => !r.port)) {
    globals.unshift(`// TODO: ${name} 有信号接在扩展芯片上，配方示例代码不能直接驱动扩展口；参照单个外设页的代码，把这些引脚的读写改成下面初始化里对应芯片的调用`)
  }
  for (const { role, macro, port } of roles) {
    const mode = role.need === 'input-pullup' ? 'INPUT_PULLUP' : role.need === 'input' ? 'INPUT' : 'OUTPUT'
    if (!port) { if (role.need !== 'adc' && role.need !== 'i2c' && !role.bus) setup.push(`pinMode(${macro}, ${mode});`); continue }
    const { obj, kind } = port
    if (kind === 'pca9685') {
      if (role.expander === 'servo') setup.push(`${obj}.setPWM(${macro}, 0, servoTicks(90));`)
      else if (role.expander === 'pwm') setup.push(`${obj}.setPWM(${macro}, 0, 0);   // 占空比 0–4095`)
      else setup.push(`${obj}.setPWM(${macro}, 0, 4096);   // 全关；setPWM(${macro}, 4096, 0) 为全开`)
    } else if (kind === 'pcf8574') {
      setup.push(mode === 'OUTPUT' ? `${obj}.digitalWrite(${macro}, HIGH);   // PCF8574 上电为高，写 LOW 才有效输出` : `${obj}.pinMode(${macro}, ${mode});`)
    } else {
      setup.push(`${obj}.pinMode(${macro}, ${mode});`)
    }
  }
  for (const { macro, port } of servo) {
    loop.push(`static int angle = 90, dir = 2;   // 来回扫动\nangle += dir;\nif (angle <= 0 || angle >= 180) dir = -dir;\n${port!.obj}.setPWM(${macro}, 0, servoTicks(angle));`)
    every = 15
    break
  }
  return { includes: [], defines: [], globals: globals.join('\n'), setup: setup.join('\n'), loop: loop.join('\n'), ...(every ? { every } : {}) }
}
