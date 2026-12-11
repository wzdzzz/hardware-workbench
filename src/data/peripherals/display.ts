import { busPrefer, byFamily, hex, type Recipe } from './types'

export const DISPLAY: Recipe[] = [
  {
    id: 'ssd1306',
    group: 'display',
    name: 'SSD1306 OLED',
    part: '0.96" 128×64 · I²C',
    desc: '最常见的单色小屏，I²C 地址一般是 0x3C。',
    keywords: 'oled 屏幕 显示',
    prefix: 'OLED',
    libs: ['Adafruit SSD1306', 'Adafruit GFX Library'],
    roles: [
      { id: 'sda', name: 'SDA', need: 'i2c', bus: 'i2c.sda', prefer: busPrefer.sda },
      { id: 'scl', name: 'SCL', need: 'i2c', bus: 'i2c.scl', prefer: busPrefer.scl },
    ],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    i2cAddr: [0x3c, 0x3d],
    addrHow: ['出厂默认（背面电阻在 0x78 一侧）', '背面地址电阻改焊到 0x7A 一侧'],
    currentMa: 20,
    parts: ['模块自带 4.7–10 kΩ I²C 上拉，无需外加'],
    notes: () => ['屏幕背面的地址电阻决定 0x3C / 0x3D，扫不到设备先跑一遍 I²C 扫描。', '同一 I²C 总线可以并联多个不同地址的传感器。'],
    sketch: (_pins, addr = 0x3c) => ({
      includes: ['<Adafruit_GFX.h>', '<Adafruit_SSD1306.h>'],
      defines: [],
      globals: 'Adafruit_SSD1306 display(128, 64, &Wire, -1);',
      setup: `if (!display.begin(SSD1306_SWITCHCAPVCC, ${hex(addr)})) Serial.println("SSD1306 not found at ${hex(addr)}");
display.clearDisplay();
display.setTextColor(SSD1306_WHITE);
display.setTextSize(2);
display.setCursor(0, 0);
display.println("Hello");
display.display();`,
      loop: '',
    }),
  },
  {
    id: 'st7789',
    group: 'display',
    name: 'ST7789 彩屏',
    part: '1.3–2.0" 240×240 / 240×320 · SPI',
    desc: 'IPS 彩色 TFT，4 线 SPI + DC。ILI9341 接法相同，换成 Adafruit_ILI9341 即可。',
    keywords: 'tft lcd ips ili9341 spi 屏幕 彩屏',
    prefix: 'TFT',
    libs: ['Adafruit ST7735 and ST7789 Library', 'Adafruit GFX Library'],
    roles: [
      { id: 'mosi', name: 'SDA / MOSI', need: 'output', bus: 'spi.mosi', prefer: busPrefer.mosi },
      { id: 'sck', name: 'SCL / SCK', need: 'output', bus: 'spi.sck', prefer: busPrefer.sck },
      { id: 'cs', name: 'CS', need: 'output', prefer: byFamily({ esp32: [5, 27, 32], esp32s3: [10, 14, 21], esp32c3: [7, 10, 3] }) },
      { id: 'dc', name: 'DC', need: 'output', prefer: byFamily({ esp32: [16, 26, 33], esp32s3: [14, 21, 47], esp32c3: [10, 3, 1] }) },
      { id: 'rst', name: 'RES', need: 'output', prefer: byFamily({ esp32: [17, 25, 4], esp32s3: [21, 47, 14], esp32c3: [3, 1, 0] }) },
      { id: 'bl', name: 'BLK', need: 'output', expander: 'io', prefer: byFamily({ esp32: [32, 13, 22], esp32s3: [47, 21, 14], esp32c3: [1, 0, 10] }) },
    ],
    supply: [{ pin: 'VCC', rail: '3V3' }],
    grounds: ['GND'],
    currentMa: 40,
    parts: ['屏幕模块直接 3.3 V 供电，无需电平转换', '背光脚接 PWM 可调亮度；不接时多数模块默认常亮'],
    notes: () => ['丝印 SDA/SCL 其实是 SPI 的 MOSI/SCK，不是 I²C。', '没有 CS 脚的 240×240 模块要用 SPI_MODE3，构造时把 CS 设为 -1。', '屏幕颜色反了（发白）时调用 tft.invertDisplay(false)。'],
    sketch: () => ({
      includes: ['<Adafruit_GFX.h>', '<Adafruit_ST7789.h>'],
      defines: [['TFT_CS', 'cs'], ['TFT_DC', 'dc'], ['TFT_RST', 'rst'], ['TFT_BL', 'bl']],
      globals: 'Adafruit_ST7789 tft(&SPI, TFT_CS, TFT_DC, TFT_RST);',
      setup: `pinMode(TFT_BL, OUTPUT);
digitalWrite(TFT_BL, HIGH);
tft.init(240, 320);           // 240×240 模块改成 tft.init(240, 240)
tft.setSPISpeed(40000000);
tft.setRotation(1);
tft.fillScreen(ST77XX_BLACK);
tft.setTextColor(ST77XX_ORANGE);
tft.setTextSize(3);
tft.setCursor(20, 20);
tft.print("Hello");`,
      loop: '',
    }),
  },
  {
    id: 'lcd1602',
    group: 'display',
    name: 'LCD1602 I²C',
    part: '16×2 字符屏 · PCF8574 转接板',
    desc: '经典字符屏，背面 PCF8574 转接板把并口转成 I²C，地址 0x27 或 0x3F。',
    keywords: 'lcd 1602 2004 字符 pcf8574',
    prefix: 'LCD',
    libs: ['LiquidCrystal I2C'],
    roles: [
      { id: 'sda', name: 'SDA', need: 'i2c', bus: 'i2c.sda', prefer: busPrefer.sda },
      { id: 'scl', name: 'SCL', need: 'i2c', bus: 'i2c.scl', prefer: busPrefer.scl },
    ],
    supply: [{ pin: 'VCC', rail: '5V' }],
    grounds: ['GND'],
    // PCF8574 的 A0–A2 跳线默认断开（上拉为高）= 0x27，短接哪个就清掉哪一位；PCF8574A 转接板是 0x38–0x3F
    i2cAddr: [0x27, 0x26, 0x25, 0x24, 0x23, 0x22, 0x21, 0x20, 0x3f],
    addrHow: ['A0–A2 跳线都不短接（默认）', '短接 A0', '短接 A1', '短接 A0、A1', '短接 A2', '短接 A0、A2', '短接 A1、A2', 'A0–A2 全部短接', '转接板芯片是 PCF8574A（看芯片丝印，跳线改不出来）'],
    parts: ['屏需要 5 V 才有足够对比度', '转接板上的上拉电阻接在 5 V：短线实测多数能用，稳妥做法是加 I²C 电平转换或拆掉上拉改接 3.3 V'],
    notes: () => ['上电后只有一排黑块：旋转转接板上的蓝色电位器调对比度。', '地址不确定时先跑 I²C 扫描，PCF8574 为 0x27，PCF8574A 为 0x3F。'],
    sketch: (_pins, addr = 0x27) => ({
      includes: ['<LiquidCrystal_I2C.h>'],
      defines: [],
      globals: `LiquidCrystal_I2C lcd(${hex(addr)}, 16, 2);`,
      setup: `lcd.init();
lcd.backlight();
lcd.setCursor(0, 0);
lcd.print("Hello, ESP32");`,
      loop: `lcd.setCursor(0, 1);
lcd.printf("uptime %lus   ", millis() / 1000);`,
      every: 500,
    }),
  },
  {
    id: 'tm1637',
    group: 'display',
    name: 'TM1637 数码管',
    part: '4 位 7 段 · 两线',
    desc: '时钟、计数器常用的 4 位数码管，两根线驱动（类 I²C 但不是 I²C，可接任意 IO）。',
    keywords: '数码管 7段 时钟 segment',
    prefix: 'TM1637',
    libs: ['TM1637 (Avishay Orpaz)'],
    roles: [
      { id: 'clk', name: 'CLK', need: 'output', prefer: byFamily({ esp32: [16, 26, 32], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) },
      { id: 'dio', name: 'DIO', need: 'output', prefer: byFamily({ esp32: [17, 27, 33], esp32s3: [5, 6, 7], esp32c3: [4, 10, 1] }) },
    ],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    currentMa: 30,
    parts: ['3.3 V 供电亮度略低但足够；接 5 V 时模块上拉也到 5 V，需注意电平'],
    notes: () => ['亮度 0–7，setBrightness(7) 最亮。', '冒号由 showNumberDecEx 的第二个参数 0x40 控制。'],
    sketch: () => ({
      includes: ['<TM1637Display.h>'],
      defines: [['TM_CLK', 'clk'], ['TM_DIO', 'dio']],
      globals: 'TM1637Display segDisplay(TM_CLK, TM_DIO);',
      setup: 'segDisplay.setBrightness(5);',
      loop: `uint32_t s = millis() / 1000;
segDisplay.showNumberDecEx((s / 60 % 100) * 100 + s % 60, 0x40, true);   // mm:ss`,
      every: 200,
    }),
  },
]
