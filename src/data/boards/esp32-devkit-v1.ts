import { control, ground, header, io, power } from './build'
import type { BoardSpec } from './schema'

const ADC2 = ['ADC2_WIFI_CONFLICT', 'Wi-Fi 启动后 ADC2 读数不可用，模拟采样请改用 ADC1（GPIO32–39）'] as const
const inputOnly = (gpio: number, adc: string, rtc: string, label = String(gpio)) =>
  io(gpio, { adc, rtc }, [['INPUT_ONLY', '只能输入，没有内部上下拉；悬空会漂移，按键需外接上拉电阻']], { label, inputOnly: true, note: '适合电池分压、光敏电阻等只读模拟信号，ADC1 在 Wi-Fi 下照常可用。' })

export const esp32DevkitV1: BoardSpec = {
  id: 'esp32-devkit-v1',
  name: 'ESP32 DEVKIT V1',
  variant: '30 PIN · DOIT 版型',
  chipModel: 'ESP32-D0WDQ6',
  family: 'esp32',
  specs: { cpu: '2 × Xtensa LX6 · 240 MHz', flash: '4 MB', usableGpioCount: 25, adcChannels: 15, pwmChannels: 16, ledcMaxBits: 20, supply3v3Ma: 400, operatingVoltage: '3.3V' },
  layout: { rows: 15, antenna: 'top', usb: [{ label: 'micro-USB · CP2102' }], module: 'ESP32-WROOM-32' },
  defaults: { i2c: { sda: 21, scl: 22 }, spi: { mosi: 23, miso: 19, sck: 18, cs: 5 }, uart: { rx: 16, tx: 17, name: 'Serial2' }, led: { gpio: 2, kind: 'led' } },
  notes: [
    '所有 GPIO 均为 3.3 V 逻辑，不耐 5 V。',
    'GPIO0（BOOT 键）与 GPIO6–11（内部 Flash）没有引到排针上。',
    '自动下载电路：DTR → GPIO0、RTS → EN，串口工具切换这两根线会让板子复位。',
  ],
  pins: [
    ...header('J2', 'left', [
      control('EN', '芯片使能（复位）。拉低即复位，板载 RST 按键和自动下载电路都接在这里。', { other: ['硬件复位'] }),
      inputOnly(36, 'ADC1_CH0', 'RTC_GPIO0', 'VP · 36'),
      inputOnly(39, 'ADC1_CH3', 'RTC_GPIO3', 'VN · 39'),
      inputOnly(34, 'ADC1_CH6', 'RTC_GPIO4'),
      inputOnly(35, 'ADC1_CH7', 'RTC_GPIO5'),
      io(32, { adc: 'ADC1_CH4', touch: 'TOUCH9', rtc: 'RTC_GPIO9', pwm: true, other: ['32 kHz 晶振 P'] }, [], { note: 'ADC1 + 触摸 + 输出，Wi-Fi 下也能采样，是最省心的多功能脚。' }),
      io(33, { adc: 'ADC1_CH5', touch: 'TOUCH8', rtc: 'RTC_GPIO8', pwm: true, other: ['32 kHz 晶振 N'] }, [], { note: '与 GPIO32 同组，Wi-Fi 项目的模拟采样首选。' }),
      io(25, { adc: 'ADC2_CH8', dac: 'DAC_1（8 位）', rtc: 'RTC_GPIO6', pwm: true }, [[...ADC2]], { note: 'DAC 通道 1，可直接输出 0–3.3 V 模拟电压。' }),
      io(26, { adc: 'ADC2_CH9', dac: 'DAC_2（8 位）', rtc: 'RTC_GPIO7', pwm: true }, [[...ADC2]], { note: 'DAC 通道 2，可与 GPIO25 组成双声道。' }),
      io(27, { adc: 'ADC2_CH7', touch: 'TOUCH7', rtc: 'RTC_GPIO17', pwm: true }, [[...ADC2]]),
      io(14, { adc: 'ADC2_CH6', touch: 'TOUCH6', spi: 'HSPI_CLK', jtag: 'MTMS', rtc: 'RTC_GPIO16', pwm: true }, [[...ADC2], ['BOOT_GLITCH', '上电时会输出 PWM 脉冲，别直接接继电器、电机驱动']]),
      io(12, { adc: 'ADC2_CH5', touch: 'TOUCH5', spi: 'HSPI_MISO', jtag: 'MTDI', rtc: 'RTC_GPIO15', pwm: true }, [['STRAPPING', '上电时必须为低电平：被拉高会把 Flash 电压切到 1.8 V，导致无法启动'], [...ADC2]], { note: '可作普通 IO，但外设不能在上电瞬间把它拉高。' }),
      io(13, { adc: 'ADC2_CH4', touch: 'TOUCH4', spi: 'HSPI_MOSI', jtag: 'MTCK', rtc: 'RTC_GPIO14', pwm: true }, [[...ADC2]]),
      ground(),
      power('VIN', '5 V 输入，经 AMS1117 稳压到 3.3 V；USB 供电时这里也有约 4.7 V 输出。', [['POWER_LIMIT', '推荐 5 V；电压越高 LDO 越烫，不要超过 9 V，也不要和 USB 同时接不同电源']]),
    ]),
    ...header('J3', 'right', [
      io(23, { spi: 'VSPI_MOSI', pwm: true }, [], { note: 'Arduino 默认 SPI MOSI。' }),
      io(22, { i2c: 'I2C_SCL（默认）', uart: 'U0RTS', pwm: true }, [], { note: 'Arduino Wire 默认 SCL，需 4.7 kΩ 上拉（多数模块自带）。' }),
      io(1, { uart: 'UART0_TX', pwm: true }, [['CONSOLE_UART', '接 USB 串口芯片，输出启动日志和 Serial 打印；挪作他用会丢失串口调试']], { label: 'TX0 · 1' }),
      io(3, { uart: 'UART0_RX', pwm: true }, [['CONSOLE_UART', '接 USB 串口芯片，下载固件时由 CP2102 驱动'], ['BOOT_GLITCH', '上电时为高电平']], { label: 'RX0 · 3' }),
      io(21, { i2c: 'I2C_SDA（默认）', pwm: true }, [], { note: 'Arduino Wire 默认 SDA。' }),
      io(19, { spi: 'VSPI_MISO', uart: 'U0CTS', pwm: true }, [], { note: 'Arduino 默认 SPI MISO。' }),
      io(18, { spi: 'VSPI_CLK', pwm: true }, [], { note: 'Arduino 默认 SPI SCK。' }),
      io(5, { spi: 'VSPI_CS0', pwm: true }, [['STRAPPING', '与 GPIO15 一起决定 SDIO 从机时序，上电默认上拉；一般用途不受影响'], ['BOOT_GLITCH', '上电时会输出 PWM 脉冲']], { note: 'Arduino 默认 SPI SS。' }),
      io(17, { uart: 'UART2_TX', pwm: true }, [], { label: 'TX2 · 17', note: 'Serial2 默认 TX。注意 WROVER 模组上 16/17 被 PSRAM 占用，WROOM 不受影响。' }),
      io(16, { uart: 'UART2_RX', pwm: true }, [], { label: 'RX2 · 16', note: 'Serial2 默认 RX，接 GPS、指纹等串口模块。' }),
      io(4, { adc: 'ADC2_CH0', touch: 'TOUCH0', rtc: 'RTC_GPIO10', pwm: true }, [[...ADC2]]),
      io(2, { adc: 'ADC2_CH2', touch: 'TOUCH2', rtc: 'RTC_GPIO12', pwm: true }, [['STRAPPING', '下载模式要求上电时为低电平或悬空，别接上拉'], ['ONBOARD_DEVICE', '板载蓝色 LED，高电平点亮'], [...ADC2]], { note: '心跳灯、状态指示。' }),
      io(15, { adc: 'ADC2_CH3', touch: 'TOUCH3', spi: 'HSPI_CS0', jtag: 'MTDO', rtc: 'RTC_GPIO13', pwm: true }, [['STRAPPING', '上电为低电平时会屏蔽启动日志；板上默认上拉'], ['BOOT_GLITCH', '上电时会输出 PWM 脉冲'], [...ADC2]]),
      ground(),
      power('3V3', '板载 LDO 的 3.3 V 输出，可为传感器、屏幕供电。', [['POWER_LIMIT', 'AMS1117 额定约 1 A，扣除 Wi-Fi 发射峰值后外设建议不超过 400 mA']]),
    ]),
  ],
}
