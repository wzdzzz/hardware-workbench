import { busPrefer, byFamily, type Recipe } from './types'

export const COMMS: Recipe[] = [
  {
    id: 'microsd',
    group: 'comm',
    name: 'MicroSD 卡',
    part: 'SPI 模式 · FAT32',
    desc: '数据记录、存音频/图片。用核心自带的 SD 库，卡需格式化为 FAT32。',
    keywords: 'sd tf card 存储 日志 spi',
    prefix: 'SD',
    libs: [],
    roles: [
      { id: 'mosi', name: 'MOSI', need: 'output', bus: 'spi.mosi', prefer: busPrefer.mosi },
      { id: 'miso', name: 'MISO', need: 'input', bus: 'spi.miso', prefer: busPrefer.miso },
      { id: 'sck', name: 'SCK', need: 'output', bus: 'spi.sck', prefer: busPrefer.sck },
      { id: 'cs', name: 'CS', need: 'output', prefer: byFamily({ esp32: [5, 27, 32], esp32s3: [10, 14, 21], esp32c3: [7, 10, 3] }) },
    ],
    supply: [{ pin: 'VCC', rail: 'either', note: '带 LDO 的模块接 5V' }],
    grounds: ['GND'],
    currentMa: 100,
    parts: ['带 AMS1117 + 电平转换的蓝色模块需要 5 V；只有卡座的模块接 3.3 V', 'MISO 加 10 kΩ 上拉可提高兼容性'],
    notes: () => ['多张卡挂同一 SPI 时，只有 CS 需要各自独立。', '写入后一定要 file.close()，否则掉电会丢数据。'],
    sketch: () => ({
      includes: ['<SD.h>'],
      defines: [['SD_CS', 'cs']],
      globals: '',
      setup: `if (SD.begin(SD_CS, SPI, 20000000)) {
  Serial.printf("card size: %llu MB\\n", SD.cardSize() / (1024 * 1024));
  File f = SD.open("/log.csv", FILE_APPEND);
  f.printf("%lu,boot\\n", millis());
  f.close();
} else {
  Serial.println("SD mount failed");
}`,
      loop: '',
    }),
  },
  {
    id: 'rc522',
    group: 'comm',
    name: 'RC522 RFID',
    part: '13.56 MHz · SPI',
    desc: '读写 MIFARE 卡和钥匙扣，门禁、打卡常用。',
    keywords: 'rfid nfc 刷卡 门禁 mfrc522',
    prefix: 'RC522',
    libs: ['MFRC522'],
    roles: [
      { id: 'mosi', name: 'MOSI', need: 'output', bus: 'spi.mosi', prefer: busPrefer.mosi },
      { id: 'miso', name: 'MISO', need: 'input', bus: 'spi.miso', prefer: busPrefer.miso },
      { id: 'sck', name: 'SCK', need: 'output', bus: 'spi.sck', prefer: busPrefer.sck },
      { id: 'ss', name: 'SDA (SS)', need: 'output', prefer: byFamily({ esp32: [5, 27, 32], esp32s3: [10, 14, 21], esp32c3: [7, 10, 3] }) },
      { id: 'rst', name: 'RST', need: 'output', prefer: byFamily({ esp32: [22, 26, 33], esp32s3: [21, 47, 14], esp32c3: [10, 3, 1] }) },
    ],
    supply: [{ pin: '3.3V', rail: '3V3' }],
    grounds: ['GND'],
    currentMa: 26,
    parts: ['只能 3.3 V 供电，接 5 V 会烧芯片', 'IRQ 脚可以不接'],
    notes: () => ['模块上的 SDA 是 SPI 片选，不是 I²C。', '读卡距离约 3 cm，金属表面会大幅缩短距离。'],
    sketch: () => ({
      includes: ['<MFRC522.h>'],
      defines: [['RC_SS', 'ss'], ['RC_RST', 'rst']],
      globals: 'MFRC522 rfid(RC_SS, RC_RST);',
      setup: `rfid.PCD_Init();
rfid.PCD_DumpVersionToSerial();`,
      loop: `if (rfid.PICC_IsNewCardPresent() && rfid.PICC_ReadCardSerial()) {
  Serial.print("UID:");
  for (byte i = 0; i < rfid.uid.size; i++) Serial.printf(" %02X", rfid.uid.uidByte[i]);
  Serial.println();
  rfid.PICC_HaltA();
}`,
      every: 50,
    }),
  },
  {
    id: 'neo6m',
    group: 'comm',
    name: 'NEO-6M GPS',
    part: 'UART · 9600 bps',
    desc: '输出 NMEA 语句的 GPS 模块，用硬件串口接收，TinyGPS++ 解析。',
    keywords: 'gps 定位 gnss neo-m8n atgm336h uart 串口',
    prefix: 'GPS',
    libs: ['TinyGPSPlus'],
    roles: [
      { id: 'rx', name: 'ESP RX ← GPS TX', need: 'input', prefer: busPrefer.uartRx },
      { id: 'tx', name: 'ESP TX → GPS RX', need: 'output', prefer: busPrefer.uartTx },
    ],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    currentMa: 45,
    parts: ['陶瓷天线朝上、靠窗或室外，冷启动定位需 30 s–数分钟'],
    notes: b => [
      `交叉接线：GPS 的 TX 接 ESP 的 RX。${b.defaults.uart ? `本板 ${b.defaults.uart.name} 默认 RX ${b.defaults.uart.rx} / TX ${b.defaults.uart.tx}，硬件串口可重映射到任意引脚。` : ''}`,
      '只读位置时 TX 可以不接，省一个引脚。',
    ],
    sketch: () => ({
      includes: ['<TinyGPSPlus.h>'],
      defines: [['GPS_RX', 'rx'], ['GPS_TX', 'tx']],
      globals: `TinyGPSPlus gps;
HardwareSerial GPSSerial(1);`,
      setup: 'GPSSerial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);',
      loop: `while (GPSSerial.available()) gps.encode(GPSSerial.read());
static uint32_t gpsLast = 0;
if (millis() - gpsLast > 1000) {
  gpsLast = millis();
  if (gps.location.isValid())
    Serial.printf("lat:%.6f, lng:%.6f, sats:%lu\\n", gps.location.lat(), gps.location.lng(), gps.satellites.value());
  else
    Serial.printf("gps searching, chars %lu\\n", gps.charsProcessed());
}`,
    }),
  },
  {
    id: 'max98357',
    group: 'comm',
    name: 'MAX98357 功放',
    part: 'I²S D 类 · 3 W',
    desc: 'I²S 数字输入的单声道功放，直接推 4–8 Ω 喇叭，用于提示音、TTS、网络音频。',
    keywords: 'i2s amp 功放 喇叭 speaker 音频 dac',
    prefix: 'AMP',
    libs: [],
    roles: [
      { id: 'bclk', name: 'BCLK', need: 'output', prefer: byFamily({ esp32: [26, 27, 14], esp32s3: [15, 16, 17], esp32c3: [3, 4, 10] }) },
      { id: 'lrc', name: 'LRC', need: 'output', prefer: byFamily({ esp32: [25, 33, 32], esp32s3: [16, 17, 18], esp32c3: [4, 10, 1] }) },
      { id: 'din', name: 'DIN', need: 'output', prefer: byFamily({ esp32: [22, 32, 13], esp32s3: [17, 18, 21], esp32c3: [10, 1, 0] }) },
    ],
    supply: [{ pin: 'VIN', rail: 'either' }],
    grounds: ['GND'],
    parts: ['5 V 供电音量最大；3.3 V 也能工作但功率下降', 'GAIN 悬空 9 dB，接 GND 12 dB，接 VIN 6 dB'],
    notes: () => ['SD 脚悬空即工作（左右混合）；拉低关断功放可省电。', '和麦克风同时用时各占一个 I²S 外设，C3 只有一个 I²S，需要分时。'],
    sketch: () => ({
      includes: ['<ESP_I2S.h>'],
      defines: [['AMP_BCLK', 'bclk'], ['AMP_LRC', 'lrc'], ['AMP_DIN', 'din']],
      globals: 'I2SClass ampI2S;',
      setup: `ampI2S.setPins(AMP_BCLK, AMP_LRC, AMP_DIN);
if (!ampI2S.begin(I2S_MODE_STD, 16000, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO)) Serial.println("I2S amp init failed");`,
      loop: `// 440 Hz 正弦，音量约 1/4
static float phase = 0;
int16_t tone[256];
for (int i = 0; i < 256; i++) {
  tone[i] = (int16_t)(8000 * sinf(phase));
  phase += 2 * PI * 440 / 16000;
  if (phase > 2 * PI) phase -= 2 * PI;
}
ampI2S.write((uint8_t *)tone, sizeof(tone));`,
    }),
  },
]
