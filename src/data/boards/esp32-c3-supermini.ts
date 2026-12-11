import { ground, header, io, power } from './build'
import type { BoardSpec } from './schema'

export const esp32C3SuperMini: BoardSpec = {
  id: 'esp32-c3-supermini',
  name: 'ESP32-C3 SUPERMINI',
  variant: '16 PIN · 22.5 × 18 mm',
  chipModel: 'ESP32-C3FH4',
  family: 'esp32c3',
  specs: { cpu: 'RISC-V 单核 · 160 MHz', flash: '4 MB（内置）', usableGpioCount: 13, adcChannels: 6, pwmChannels: 6, ledcMaxBits: 14, supply3v3Ma: 150, operatingVoltage: '3.3V' },
  layout: { rows: 8, antenna: 'bottom', usb: [{ label: 'USB-C · 原生' }], module: 'ESP32-C3FH4' },
  defaults: { i2c: { sda: 8, scl: 9 }, spi: { mosi: 6, miso: 5, sck: 4, cs: 7 }, uart: { rx: 20, tx: 21, name: 'Serial0' }, led: { gpio: 8, kind: 'led', activeLow: true } },
  notes: [
    '所有 GPIO 均为 3.3 V 逻辑，不耐 5 V。',
    'USB-C 走芯片原生 USB（GPIO18/19，未引出）。Arduino 需打开 “USB CDC On Boot” 才能在 USB 口看到 Serial 输出。',
    'GPIO11–17 接内置 Flash，没有引出。排针顺序各家略有差异，以背面丝印为准。',
    '板载陶瓷天线较弱，Wi-Fi 不稳时可降低发射功率或远离金属。',
  ],
  pins: [
    ...header('L', 'left', [
      power('5V', 'USB 5 V 或外部 5 V 输入。', [['POWER_LIMIT', '外部供电接这里时别同时插 USB，部分批次没有防倒灌二极管']]),
      ground('GND'),
      power('3V3', '板载 LDO 的 3.3 V 输出。', [['POWER_LIMIT', 'LDO 约 500 mA，Wi-Fi 峰值约 350 mA，外设建议不超过 150 mA']]),
      io(4, { adc: 'ADC1_CH4', spi: 'FSPI_CLK（默认）', jtag: 'MTMS', pwm: true }, [], { note: 'Arduino 默认 SPI SCK。' }),
      io(3, { adc: 'ADC1_CH3', pwm: true }, [], { note: 'ADC1，Wi-Fi 下可用。' }),
      io(2, { adc: 'ADC1_CH2', pwm: true }, [['STRAPPING', '上电时需为高电平（芯片默认弱上拉），外设别把它拉低']]),
      io(1, { adc: 'ADC1_CH1', pwm: true, other: ['32 kHz 晶振 N'] }, [], { note: 'ADC1，Wi-Fi 下可用。' }),
      io(0, { adc: 'ADC1_CH0', pwm: true, other: ['32 kHz 晶振 P'] }, [], { note: 'ADC1，Wi-Fi 下可用。' }),
    ]),
    ...header('R', 'right', [
      io(5, { adc: 'ADC2_CH0', spi: 'FSPI_MISO（默认）', jtag: 'MTDI', pwm: true }, [['ADC2_WIFI_CONFLICT', 'C3 的 ADC2 有硬件勘误，官方不建议使用，模拟采样请用 GPIO0–4']], { note: 'Arduino 默认 SPI MISO。' }),
      io(6, { spi: 'FSPI_MOSI（默认）', jtag: 'MTCK', pwm: true }, [], { note: 'Arduino 默认 SPI MOSI。' }),
      io(7, { spi: 'FSPI_CS0（默认）', jtag: 'MTDO', pwm: true }, [], { note: 'Arduino 默认 SPI SS。' }),
      io(8, { i2c: 'I2C_SDA（默认）', pwm: true }, [['STRAPPING', '下载模式要求上电时为高电平，别接下拉'], ['ONBOARD_DEVICE', '板载蓝色 LED，低电平点亮']], { note: 'Arduino Wire 默认 SDA；I²C 上拉正好满足启动要求。' }),
      io(9, { i2c: 'I2C_SCL（默认）', pwm: true }, [['STRAPPING', '上电为低电平进入下载模式'], ['ONBOARD_DEVICE', 'BOOT 按键']], { note: 'Arduino Wire 默认 SCL。' }),
      io(10, { pwm: true }, [], { note: '没有任何特殊功能的“干净”引脚，适合驱动 WS2812、继电器。' }),
      io(20, { uart: 'UART0_RX', pwm: true }, [['CONSOLE_UART', 'ROM 启动日志从 UART0 输出']], { label: 'RX · 20' }),
      io(21, { uart: 'UART0_TX', pwm: true }, [['CONSOLE_UART', 'ROM 启动日志从 UART0 输出，上电会有数据']], { label: 'TX · 21' }),
    ]),
  ],
}
