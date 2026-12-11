import { control, ground, header, io, power } from './build'
import type { BoardSpec } from './schema'

const ADC2 = ['ADC2_WIFI_CONFLICT', 'ADC2 与 Wi-Fi 共享，Wi-Fi 工作时读取可能超时失败，优先用 ADC1（GPIO1–10）'] as const
const PSRAM = ['PSRAM_OCCUPIED', 'N16R8 为八线 PSRAM，GPIO35–37 被占用，接外设会导致 PSRAM 崩溃'] as const
const a1 = (gpio: number) => ({ adc: `ADC1_CH${gpio - 1}`, touch: `TOUCH${gpio}`, rtc: `RTC_GPIO${gpio}`, pwm: true })
const a2 = (gpio: number) => ({ adc: `ADC2_CH${gpio - 11}`, ...(gpio <= 14 ? { touch: `TOUCH${gpio}` } : {}), rtc: `RTC_GPIO${gpio}`, pwm: true })

export const esp32S3N16R8: BoardSpec = {
  id: 'esp32-s3-n16r8',
  name: 'ESP32-S3 DEVKITC-1',
  variant: '44 PIN · N16R8',
  chipModel: 'ESP32-S3R8',
  family: 'esp32s3',
  specs: { cpu: '2 × Xtensa LX7 · 240 MHz', flash: '16 MB', psram: '8 MB Octal', usableGpioCount: 33, adcChannels: 20, pwmChannels: 8, ledcMaxBits: 14, supply3v3Ma: 500, operatingVoltage: '3.3V' },
  layout: { rows: 22, antenna: 'top', usb: [{ label: 'USB · 原生' }, { label: 'UART · 桥接' }], module: 'ESP32-S3-WROOM-1' },
  defaults: { i2c: { sda: 8, scl: 9 }, spi: { mosi: 11, miso: 13, sck: 12, cs: 10 }, uart: { rx: 18, tx: 17, name: 'Serial1' }, led: { gpio: 48, kind: 'ws2812' } },
  notes: [
    '所有 GPIO 均为 3.3 V 逻辑，不耐 5 V。',
    '板载 RGB LED：v1.0 与多数兼容板在 GPIO48，官方 v1.1 改到 GPIO38，以丝印为准。',
    'GPIO26–32 接内部 Flash、没有引出；R8 版本 GPIO35–37 被八线 PSRAM 占用。',
    '两个 USB 口：USB 口走原生 USB（GPIO19/20），UART 口走 USB 转串口芯片（GPIO43/44）。',
  ],
  pins: [
    ...header('J1', 'left', [
      power('3V3', '3.3 V 输出，可为外设供电。', [['POWER_LIMIT', '板载 LDO 约 1 A，扣除 Wi-Fi 峰值后外设建议不超过 500 mA']]),
      power('3V3', '与上一脚相同，第二个 3.3 V 输出。'),
      control('RST', '芯片使能（EN），拉低复位。', { other: ['硬件复位'] }),
      io(4, a1(4)),
      io(5, a1(5)),
      io(6, a1(6)),
      io(7, a1(7)),
      io(15, { adc: 'ADC2_CH4', rtc: 'RTC_GPIO15', pwm: true, other: ['32 kHz 晶振 P'] }, [[...ADC2]]),
      io(16, { adc: 'ADC2_CH5', rtc: 'RTC_GPIO16', pwm: true, other: ['32 kHz 晶振 N'] }, [[...ADC2]]),
      io(17, { adc: 'ADC2_CH6', uart: 'UART1_TX（默认）', rtc: 'RTC_GPIO17', pwm: true }, [[...ADC2]], { note: 'Arduino Serial1 默认 TX。' }),
      io(18, { adc: 'ADC2_CH7', uart: 'UART1_RX（默认）', rtc: 'RTC_GPIO18', pwm: true }, [[...ADC2]], { note: 'Arduino Serial1 默认 RX。' }),
      io(8, { ...a1(8), i2c: 'I2C_SDA（默认）' }, [], { note: 'Arduino Wire 默认 SDA。' }),
      io(3, a1(3), [['STRAPPING', '决定 JTAG 信号来源，上电时悬空即可，别接强上下拉']]),
      io(46, { pwm: true }, [['STRAPPING', '与 GPIO0 一起决定启动模式，上电必须为低电平（默认下拉）'], ['BOOT_GLITCH', '上电期间作为启动配置脚，别接需要确定电平的负载']], { note: '尽量只当输出用，且外设不要把它拉高。' }),
      io(9, { ...a1(9), i2c: 'I2C_SCL（默认）' }, [], { note: 'Arduino Wire 默认 SCL。' }),
      io(10, { ...a1(10), spi: 'FSPI_CS0（默认）' }, [], { note: 'Arduino 默认 SPI SS。' }),
      io(11, { ...a2(11), spi: 'FSPI_MOSI（默认）' }, [[...ADC2]], { note: 'Arduino 默认 SPI MOSI。' }),
      io(12, { ...a2(12), spi: 'FSPI_CLK（默认）' }, [[...ADC2]], { note: 'Arduino 默认 SPI SCK。' }),
      io(13, { ...a2(13), spi: 'FSPI_MISO（默认）' }, [[...ADC2]], { note: 'Arduino 默认 SPI MISO。' }),
      io(14, a2(14), [[...ADC2]]),
      power('5V', '5 V 输入/输出，USB 供电时为外设提供 5 V。', [['POWER_LIMIT', '直接连 USB 5 V，外设电流受 USB 口能力限制（通常 500 mA）']]),
      ground('G'),
    ]),
    ...header('J3', 'right', [
      ground('G'),
      io(43, { uart: 'UART0_TX', pwm: true }, [['CONSOLE_UART', '连 UART 口的 USB 转串口芯片，输出启动日志']], { label: 'TX · 43' }),
      io(44, { uart: 'UART0_RX', pwm: true }, [['CONSOLE_UART', '连 UART 口的 USB 转串口芯片，下载固件时由它驱动']], { label: 'RX · 44' }),
      io(1, a1(1)),
      io(2, a1(2)),
      io(42, { jtag: 'MTMS', pwm: true }),
      io(41, { jtag: 'MTDI', pwm: true }),
      io(40, { jtag: 'MTDO', pwm: true }),
      io(39, { jtag: 'MTCK', pwm: true }),
      io(38, { pwm: true }, [['ONBOARD_DEVICE', '官方 v1.1 板的 RGB LED 数据脚']]),
      io(37, { pwm: true }, [[...PSRAM]]),
      io(36, { pwm: true }, [[...PSRAM]]),
      io(35, { pwm: true }, [[...PSRAM]]),
      io(0, { rtc: 'RTC_GPIO0', pwm: true }, [['STRAPPING', '上电时为低电平进入下载模式；接 BOOT 键，外设别把它拉低'], ['ONBOARD_DEVICE', 'BOOT 按键']]),
      io(45, { pwm: true }, [['STRAPPING', '决定 Flash 电压，上电必须为低电平（默认下拉），被拉高会无法启动']]),
      io(48, { pwm: true }, [['ONBOARD_DEVICE', 'v1.0 与多数兼容板的 WS2812 RGB LED 数据脚']], { note: '直接用 neopixelWrite(48, r, g, b) 点亮板载灯。' }),
      io(47, { pwm: true }),
      io(21, { rtc: 'RTC_GPIO21', pwm: true }),
      io(20, { adc: 'ADC2_CH9', usb: 'USB_D+', rtc: 'RTC_GPIO20', pwm: true }, [['USB_OCCUPIED', '原生 USB 的 D+，使用 USB 口烧录/打印时不能挪作他用'], [...ADC2]]),
      io(19, { adc: 'ADC2_CH8', usb: 'USB_D-', rtc: 'RTC_GPIO19', pwm: true }, [['USB_OCCUPIED', '原生 USB 的 D−，使用 USB 口烧录/打印时不能挪作他用'], [...ADC2]]),
      ground('G'),
      ground('G'),
    ]),
  ],
}
