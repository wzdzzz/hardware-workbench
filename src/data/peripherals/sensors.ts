import { busPrefer, byFamily, hex, type Recipe } from './types'

// 传感器输出统一用 key:value，示波器可直接识别成曲线

export const SENSORS: Recipe[] = [
  {
    id: 'bme280',
    group: 'sensor',
    name: 'BME280 温湿压',
    part: '温度 / 湿度 / 气压 · I²C',
    desc: '博世环境传感器，I²C 地址 0x76（SDO 接 VCC 时为 0x77）。AHT20 接法相同，换 Adafruit_AHTX0 库即可。',
    keywords: 'bmp280 aht20 sht30 温度 湿度 气压 环境',
    prefix: 'BME280',
    libs: ['Adafruit BME280 Library', 'Adafruit Unified Sensor'],
    roles: [
      { id: 'sda', name: 'SDA', need: 'i2c', bus: 'i2c.sda', prefer: busPrefer.sda },
      { id: 'scl', name: 'SCL', need: 'i2c', bus: 'i2c.scl', prefer: busPrefer.scl },
    ],
    supply: [{ pin: 'VIN', rail: '3V3' }],
    grounds: ['GND'],
    i2cAddr: [0x76, 0x77],
    addrHow: ['SDO 接 GND（多数模块默认）', 'SDO 接 VCC'],
    currentMa: 1,
    parts: ['模块自带上拉'],
    notes: () => ['紫色小板常见的是 BMP280（没有湿度），芯片 ID 0x58；BME280 是 0x60。', '传感器贴近 ESP32 会被芯片发热带高 1–3 °C，尽量用排线引出。'],
    sketch: (_pins, addr = 0x76) => ({
      includes: ['<Adafruit_BME280.h>'],
      defines: [],
      globals: 'Adafruit_BME280 bme;',
      setup: `if (!bme.begin(${hex(addr)}, &Wire)) Serial.println("BME280 not found at ${hex(addr)}");`,
      loop: 'Serial.printf("temp:%.2f, hum:%.1f, hpa:%.1f\\n", bme.readTemperature(), bme.readHumidity(), bme.readPressure() / 100.0f);',
      every: 500,
    }),
  },
  {
    id: 'mpu6050',
    group: 'sensor',
    name: 'MPU6050 六轴',
    part: '加速度 + 陀螺仪 · I²C',
    desc: '三轴加速度 + 三轴陀螺仪，地址 0x68（AD0 接高为 0x69）。输出直接画在示波器上看姿态变化。',
    keywords: 'imu 陀螺仪 加速度 姿态 gy-521',
    prefix: 'MPU6050',
    libs: ['Adafruit MPU6050', 'Adafruit Unified Sensor'],
    roles: [
      { id: 'sda', name: 'SDA', need: 'i2c', bus: 'i2c.sda', prefer: busPrefer.sda },
      { id: 'scl', name: 'SCL', need: 'i2c', bus: 'i2c.scl', prefer: busPrefer.scl },
    ],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    i2cAddr: [0x68, 0x69],
    addrHow: ['AD0 悬空或接 GND（默认）', 'AD0 接 VCC'],
    currentMa: 4,
    parts: ['GY-521 模块自带 LDO 与上拉'],
    notes: () => ['静止时 az 应接近 9.8 m/s²；零偏较大时在启动时取平均做校准。', '需要中断时把 INT 接到任意输入脚。'],
    sketch: (_pins, addr = 0x68) => ({
      includes: ['<Adafruit_MPU6050.h>'],
      defines: [],
      globals: 'Adafruit_MPU6050 mpu;',
      setup: `if (!mpu.begin(${hex(addr)}, &Wire)) Serial.println("MPU6050 not found");
mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);`,
      loop: `sensors_event_t a, g, t;
mpu.getEvent(&a, &g, &t);
Serial.printf("ax:%.2f, ay:%.2f, az:%.2f, gx:%.2f, gy:%.2f, gz:%.2f\\n",
              a.acceleration.x, a.acceleration.y, a.acceleration.z, g.gyro.x, g.gyro.y, g.gyro.z);`,
      every: 20,
    }),
  },
  {
    id: 'dht22',
    group: 'sensor',
    name: 'DHT22 温湿度',
    part: 'AM2302 · 单总线',
    desc: '便宜的温湿度传感器，单根数据线，两次读取至少间隔 2 秒。',
    keywords: 'dht11 am2302 温度 湿度',
    prefix: 'DHT22',
    libs: ['DHT sensor library', 'Adafruit Unified Sensor'],
    roles: [{ id: 'data', name: 'DATA', need: 'output', prefer: byFamily({ esp32: [4, 16, 27], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) }],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    currentMa: 2,
    parts: ['DATA 到 VCC 接 10 kΩ 上拉（三针模块已自带）'],
    notes: () => ['数据线是双向的，不能用仅输入引脚。', '读数返回 NaN 多半是上拉缺失或读得太频繁。'],
    sketch: () => ({
      includes: ['<DHT.h>'],
      defines: [['DHT_PIN', 'data']],
      globals: 'DHT dht(DHT_PIN, DHT22);',
      setup: 'dht.begin();',
      loop: `float t = dht.readTemperature();
float h = dht.readHumidity();
if (!isnan(t) && !isnan(h)) Serial.printf("temp:%.1f, hum:%.1f\\n", t, h);`,
      every: 2000,
    }),
  },
  {
    id: 'ds18b20',
    group: 'sensor',
    name: 'DS18B20 温度',
    part: '防水探头 · 1-Wire',
    desc: '±0.5 °C 数字温度传感器，一根总线可以挂多个探头。',
    keywords: '18b20 onewire 1-wire 温度 防水',
    prefix: 'DS18B20',
    libs: ['OneWire', 'DallasTemperature'],
    roles: [{ id: 'data', name: 'DQ', need: 'output', prefer: byFamily({ esp32: [4, 13, 27], esp32s3: [5, 6, 7], esp32c3: [4, 3, 10] }) }],
    supply: [{ pin: 'VDD', rail: '3V3' }],
    grounds: ['GND'],
    currentMa: 2,
    parts: ['DQ 到 3.3 V 接 4.7 kΩ 上拉（必需）'],
    notes: () => ['读到 -127 °C 表示没找到设备，先查上拉电阻。', '多个探头可以并在同一根 DQ 上，用 getTempCByIndex(i) 分别读，不必占多个引脚。'],
    sketch: () => ({
      includes: ['<OneWire.h>', '<DallasTemperature.h>'],
      defines: [['ONEWIRE_PIN', 'data']],
      globals: `OneWire oneWire(ONEWIRE_PIN);
DallasTemperature tempSensors(&oneWire);`,
      setup: `tempSensors.begin();
Serial.printf("found %d DS18B20\\n", tempSensors.getDeviceCount());`,
      loop: `tempSensors.requestTemperatures();
Serial.printf("temp:%.2f\\n", tempSensors.getTempCByIndex(0));`,
      every: 1000,
    }),
  },
  {
    id: 'hcsr04',
    group: 'sensor',
    name: 'HC-SR04 超声波',
    part: '测距 2–400 cm · 5 V',
    desc: 'TRIG 发 10 µs 脉冲，ECHO 高电平宽度即声波往返时间。',
    keywords: '超声波 测距 距离 ultrasonic',
    prefix: 'HCSR04',
    libs: [],
    roles: [
      { id: 'trig', name: 'TRIG', need: 'output', prefer: byFamily({ esp32: [16, 26, 32], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) },
      { id: 'echo', name: 'ECHO', need: 'input', prefer: byFamily({ esp32: [34, 35, 17], esp32s3: [5, 6, 7], esp32c3: [4, 10, 1] }) },
    ],
    supply: [{ pin: 'VCC', rail: '5V' }],
    grounds: ['GND'],
    parts: ['ECHO 是 5 V 输出：串 1 kΩ 到 GPIO，GPIO 再接 2 kΩ 到 GND 分压', '或换用 3.3 V 版本 HC-SR04P / RCWL-1601，可直接连'],
    notes: () => ['ECHO 只需要输入，可以用 GPIO34–39 这类仅输入引脚，省出普通 IO。', '两次测量间隔 ≥ 60 ms，避免收到上一次的回波。'],
    sketch: () => ({
      includes: [],
      defines: [['TRIG_PIN', 'trig'], ['ECHO_PIN', 'echo']],
      globals: `float readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000);   // 30 ms 超时 ≈ 5 m
  return us ? us * 0.0343f / 2 : -1;
}`,
      setup: `pinMode(TRIG_PIN, OUTPUT);
pinMode(ECHO_PIN, INPUT);`,
      loop: 'Serial.printf("cm:%.1f\\n", readDistanceCm());',
      every: 80,
    }),
  },
  {
    id: 'analog',
    group: 'sensor',
    name: '电位器 / 光敏电阻',
    part: '模拟量 · ADC',
    desc: '电位器、光敏电阻、土壤湿度、MQ 气体等模拟输出模块都按这个接。',
    keywords: 'potentiometer ldr 光敏 电位器 旋钮 adc 模拟 土壤 mq',
    prefix: 'ANALOG',
    libs: [],
    roles: [{ id: 'adc', name: 'SIG', need: 'adc', prefer: byFamily({ esp32: [34, 35, 32, 33, 36, 39], esp32s3: [1, 2, 4, 5], esp32c3: [0, 1, 3, 4] }) }],
    supply: [{ pin: 'VCC', rail: '3V3' }],
    grounds: ['GND'],
    currentMa: 1,
    parts: ['光敏电阻：LDR 与 10 kΩ 串联在 3V3 和 GND 之间，中点接 SIG', 'SIG 对地并 100 nF 可明显降低读数抖动'],
    notes: () => ['务必用 3.3 V 给传感器供电，5 V 模块的输出会超过 ADC 量程。', 'ESP32 ADC 两端非线性，analogReadMilliVolts 已带出厂校准，比 analogRead 准。'],
    sketch: () => ({
      includes: [],
      defines: [['SENSOR_PIN', 'adc']],
      globals: '',
      setup: 'analogSetPinAttenuation(SENSOR_PIN, ADC_11db);   // 量程约 0–3.1 V',
      loop: `uint32_t mv = 0;
for (int i = 0; i < 8; i++) mv += analogReadMilliVolts(SENSOR_PIN);
Serial.printf("mv:%lu\\n", mv / 8);`,
      every: 50,
    }),
  },
  {
    id: 'inmp441',
    group: 'sensor',
    name: 'INMP441 麦克风',
    part: '数字 MEMS · I²S',
    desc: '24 位 I²S 数字麦克风，用于语音唤醒、声音电平检测。',
    keywords: 'i2s mic microphone 麦克风 音频 声音',
    prefix: 'MIC',
    libs: [],
    roles: [
      { id: 'sck', name: 'SCK', need: 'output', prefer: byFamily({ esp32: [26, 32, 14], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) },
      { id: 'ws', name: 'WS', need: 'output', prefer: byFamily({ esp32: [25, 33, 27], esp32s3: [5, 6, 7], esp32c3: [4, 10, 1] }) },
      { id: 'sd', name: 'SD', need: 'input', prefer: byFamily({ esp32: [35, 34, 33], esp32s3: [6, 7, 15], esp32c3: [10, 1, 0] }) },
    ],
    supply: [{ pin: 'VDD', rail: '3V3' }],
    grounds: ['GND', 'L/R'],
    currentMa: 2,
    parts: ['L/R 接 GND 输出左声道、接 3V3 输出右声道'],
    notes: () => ['SD 只是输入，可以用仅输入引脚。', 'arduino-esp32 3.x 自带 ESP_I2S 库，无需另装。'],
    sketch: () => ({
      includes: ['<ESP_I2S.h>'],
      defines: [['MIC_SCK', 'sck'], ['MIC_WS', 'ws'], ['MIC_SD', 'sd']],
      globals: 'I2SClass micI2S;',
      setup: `micI2S.setPins(MIC_SCK, MIC_WS, -1, MIC_SD);
if (!micI2S.begin(I2S_MODE_STD, 16000, I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_MONO, I2S_STD_SLOT_LEFT)) Serial.println("I2S mic init failed");`,
      loop: `int32_t buf[256];
size_t n = micI2S.readBytes((char *)buf, sizeof(buf)) / sizeof(int32_t);
int32_t peak = 0;
for (size_t i = 0; i < n; i++) {
  int32_t v = buf[i] >> 14;   // 24 位数据左对齐在 32 位里，取高 18 位
  if (v < 0) v = -v;
  if (v > peak) peak = v;
}
Serial.printf("level:%ld\\n", (long)peak);`,
      every: 50,
    }),
  },
]
