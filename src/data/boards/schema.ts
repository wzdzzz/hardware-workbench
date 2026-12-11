export type PinCategory = 'power' | 'ground' | 'gpio' | 'analog' | 'comm' | 'control'

export type PinWarningType =
  | 'INPUT_ONLY'          // 仅输入，无内部上下拉
  | 'STRAPPING'           // 上电采样电平决定启动模式
  | 'FLASH_OCCUPIED'      // 内部 SPI Flash 占用
  | 'PSRAM_OCCUPIED'      // 八线 PSRAM 占用
  | 'ADC2_WIFI_CONFLICT'  // Wi-Fi 开启时 ADC2 不可靠
  | 'BOOT_GLITCH'         // 上电/复位期间会输出电平或 PWM
  | 'CONSOLE_UART'        // 连着 USB 串口 / 启动日志
  | 'USB_OCCUPIED'        // 原生 USB D+/D-
  | 'ONBOARD_DEVICE'      // 板载 LED / 按键
  | 'POWER_LIMIT'         // 电源脚的电压/电流限制

export type WarningLevel = 'danger' | 'caution' | 'info'

export const WARNING_META: Record<PinWarningType, { name: string; level: WarningLevel }> = {
  FLASH_OCCUPIED: { name: 'Flash 占用', level: 'danger' },
  PSRAM_OCCUPIED: { name: 'PSRAM 占用', level: 'danger' },
  STRAPPING: { name: '启动脚', level: 'caution' },
  INPUT_ONLY: { name: '仅输入', level: 'caution' },
  ADC2_WIFI_CONFLICT: { name: 'ADC2 × Wi-Fi', level: 'caution' },
  USB_OCCUPIED: { name: 'USB 占用', level: 'caution' },
  POWER_LIMIT: { name: '电源限制', level: 'caution' },
  BOOT_GLITCH: { name: '上电抖动', level: 'info' },
  CONSOLE_UART: { name: '调试串口', level: 'info' },
  ONBOARD_DEVICE: { name: '板载器件', level: 'info' },
}

export interface PinFunctions {
  adc?: string
  dac?: string
  touch?: string
  spi?: string
  i2c?: string
  uart?: string
  usb?: string
  jtag?: string
  rtc?: string
  pwm?: boolean
  other?: string[]
}

export interface PinDefinition {
  id: string               // 唯一标识，如 "J2_1"
  header: string           // 排针名，如 "J2"
  physicalPin: number      // 排针内序号（从天线端开始数）
  side: 'left' | 'right'
  label: string            // 丝印名称，如 "VP · 36"
  gpio?: number
  categories: PinCategory[]
  functions: PinFunctions
  warnings: { type: PinWarningType; message: string }[]
  electrical: {
    maxCurrentMa?: number
    pullupSupported: boolean
    pulldownSupported: boolean
  }
  note?: string            // 推荐用法
}

export type ChipFamily = 'esp32' | 'esp32s3' | 'esp32c3'

export interface BoardDefaults {
  i2c: { sda: number; scl: number }
  spi: { mosi: number; miso: number; sck: number; cs: number }
  uart?: { rx: number; tx: number; name: string }
  led?: { gpio: number; activeLow?: boolean; kind: 'led' | 'ws2812' }
}

export interface BoardSpec {
  id: string
  name: string
  variant: string
  chipModel: string
  family: ChipFamily
  specs: {
    cpu: string
    flash: string
    psram?: string
    usableGpioCount: number   // 排针上实际可用的 GPIO（已排除 Flash/PSRAM 占用）
    adcChannels: number       // 排针上引出的 ADC 通道数
    pwmChannels: number       // LEDC 通道数
    ledcMaxBits: number       // LEDC 最大占空比位宽
    supply3v3Ma: number       // 3.3 V 轨留给外设的电流余量
    operatingVoltage: '3.3V' | '5V'
  }
  layout: {
    rows: number              // 每侧排针数
    antenna: 'top' | 'bottom'
    usb: { label: string }[]  // 从左到右的 USB 口
    module: string            // 模组丝印
  }
  defaults: BoardDefaults
  notes: string[]             // 整板注意事项
  pins: PinDefinition[]
}
