import { byFamily, type Recipe } from './types'

export const IO: Recipe[] = [
  {
    id: 'button',
    group: 'io',
    name: '按键',
    part: '轻触开关 · 内部上拉',
    desc: '一端接 GPIO、一端接 GND，用内部上拉，按下读到低电平。',
    keywords: 'button switch 按钮 开关 key',
    prefix: 'BUTTON',
    libs: [],
    roles: [{ id: 'btn', name: 'KEY', need: 'input-pullup', expander: 'io', prefer: byFamily({ esp32: [27, 32, 33], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) }],
    supply: [],
    grounds: ['另一端'],
    parts: ['无需外部电阻；线长超过 30 cm 建议并 100 nF 并加外部 10 kΩ 上拉'],
    notes: () => ['GPIO34–39 没有内部上拉，用它们接按键必须外接上拉电阻。', '需要深睡唤醒时选 RTC GPIO，配合 esp_sleep_enable_ext0_wakeup。'],
    sketch: () => ({
      includes: [],
      defines: [['BUTTON_PIN', 'btn']],
      globals: '',
      setup: 'pinMode(BUTTON_PIN, INPUT_PULLUP);',
      loop: `static bool btnLast = HIGH;
static uint32_t btnChangedAt = 0;
bool btnNow = digitalRead(BUTTON_PIN);
if (btnNow != btnLast && millis() - btnChangedAt > 30) {   // 30 ms 消抖
  btnChangedAt = millis();
  btnLast = btnNow;
  if (btnNow == LOW) Serial.println("pressed");
}`,
    }),
  },
  {
    id: 'ec11',
    group: 'io',
    name: 'EC11 旋转编码器',
    part: 'A/B 相 + 按键',
    desc: '无限旋转的旋钮，A/B 两相判断方向，中间按压是按键。',
    keywords: 'encoder 编码器 旋钮 knob ky-040',
    prefix: 'ENC',
    libs: [],
    roles: [
      { id: 'a', name: 'A (CLK)', need: 'input-pullup', prefer: byFamily({ esp32: [32, 25, 27], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) },
      { id: 'b', name: 'B (DT)', need: 'input-pullup', prefer: byFamily({ esp32: [33, 26, 13], esp32s3: [5, 6, 7], esp32c3: [4, 10, 1] }) },
      { id: 'sw', name: 'SW', need: 'input-pullup', expander: 'io', prefer: byFamily({ esp32: [27, 13, 4], esp32s3: [6, 7, 15], esp32c3: [10, 1, 0] }) },
    ],
    supply: [{ pin: '+', rail: '3V3' }],
    grounds: ['GND'],
    currentMa: 1,
    parts: ['裸编码器：C 脚接 GND，A/B 用内部上拉即可', 'KY-040 模块自带上拉，+ 接 3.3 V（别接 5 V）'],
    notes: () => ['机械触点抖动明显，用状态表解码能过滤大部分抖动。', '每格（detent）通常对应 4 个状态变化，代码里已除以 4。'],
    sketch: () => ({
      includes: [],
      defines: [['ENC_A', 'a'], ['ENC_B', 'b'], ['ENC_SW', 'sw']],
      globals: `volatile int32_t encTicks = 0;
volatile uint8_t encState = 0;

void IRAM_ATTR onEncoder() {
  static const int8_t table[16] = {0, -1, 1, 0, 1, 0, 0, -1, -1, 0, 0, 1, 0, 1, -1, 0};
  encState = ((encState << 2) | (digitalRead(ENC_A) << 1) | digitalRead(ENC_B)) & 0x0F;
  encTicks += table[encState];
}`,
      setup: `pinMode(ENC_A, INPUT_PULLUP);
pinMode(ENC_B, INPUT_PULLUP);
pinMode(ENC_SW, INPUT_PULLUP);
attachInterrupt(ENC_A, onEncoder, CHANGE);
attachInterrupt(ENC_B, onEncoder, CHANGE);`,
      loop: `static int32_t encLast = 0;
int32_t encPos = encTicks / 4;
if (encPos != encLast) { encLast = encPos; Serial.printf("enc:%ld\\n", (long)encPos); }
if (digitalRead(ENC_SW) == LOW) encTicks = 0;`,
    }),
  },
  {
    id: 'tp4056',
    group: 'io',
    name: 'TP4056 锂电供电',
    part: '1S 锂电充电 + 电量检测',
    desc: '锂电池经 TP4056 充放电，分压后接 ADC 测电池电压。',
    keywords: 'battery 锂电 电池 充电 18650 电量',
    prefix: 'BAT',
    libs: [],
    roles: [{ id: 'adc', name: 'BAT_ADC', need: 'adc', prefer: byFamily({ esp32: [34, 35, 32, 33], esp32s3: [1, 2, 4, 5], esp32c3: [0, 1, 3] }) }],
    supply: [{ pin: 'OUT+', rail: 'ext', source: true, note: '3V3（经低压差 LDO）或 5V' }],
    grounds: ['OUT−'],
    parts: ['锂电池正负极接 TP4056 的 B+ / B−', 'B+ → 100 kΩ → BAT_ADC → 100 kΩ → GND', 'BAT_ADC 对地 100 nF', '可在“电路实验室 · ADC 分压”换算其它比例'],
    notes: b => [
      b.family === 'esp32' ? 'DevKit V1 的 AMS1117 压差约 1.1 V，电池 3.7 V 进 VIN 只能得到约 2.6 V，必须换低压差 LDO 直接喂 3V3。' : '电池满电 4.2 V 经板载 LDO 可以工作，低于约 3.5 V 后输出会跌破 3.3 V。',
      '分压电阻常年漏电：100 k + 100 k 约 21 µA，深睡项目可加 MOSFET 开关或改用 1 MΩ 级。',
    ],
    sketch: () => ({
      includes: [],
      defines: [['BAT_ADC_PIN', 'adc']],
      globals: `const float DIVIDER_GAIN = 2.0f;   // (R1 + R2) / R2 = (100k + 100k) / 100k

float readBatteryVolts() {
  uint32_t mv = 0;
  for (int i = 0; i < 16; i++) mv += analogReadMilliVolts(BAT_ADC_PIN);
  return (mv / 16.0f) * DIVIDER_GAIN / 1000.0f;
}`,
      setup: 'analogSetPinAttenuation(BAT_ADC_PIN, ADC_11db);',
      loop: 'Serial.printf("bat:%.3f\\n", readBatteryVolts());',
      every: 1000,
    }),
  },
]
