import { byFamily, type Recipe } from './types'

export const ACTUATORS: Recipe[] = [
  {
    id: 'ws2812',
    group: 'actuator',
    name: 'WS2812B 灯带',
    part: '可寻址 RGB · 单线',
    desc: '单根数据线串联控制任意数量 LED，800 kHz 时序由 RMT 外设硬件生成。',
    keywords: 'neopixel rgb led 灯带 灯环 sk6812',
    prefix: 'WS2812',
    libs: ['Adafruit NeoPixel'],
    roles: [{ id: 'din', name: 'DIN', need: 'output', prefer: byFamily({ esp32: [13, 27, 4], esp32s3: [4, 5, 6], esp32c3: [10, 3, 4] }) }],
    supply: [{ pin: '5V', rail: '5V' }],
    grounds: ['GND'],
    parts: ['DIN 串联 330 Ω 电阻', '灯带 5V–GND 之间并 1000 µF 电解电容', '超过 1 m 建议 74AHCT125 做 3.3→5 V 电平转换'],
    notes: b => [`每颗 LED 全白约 60 mA，超过 ${b.family === 'esp32c3' ? 5 : 8} 颗请给灯带单独供 5 V，并与开发板共地。`, '先接 GND 再接 5V 和数据线，热插拔容易打坏第一颗灯珠。'],
    sketch: () => ({
      includes: ['<Adafruit_NeoPixel.h>'],
      defines: [['LED_PIN', 'din']],
      globals: `const int LED_COUNT = 30;
Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);`,
      setup: `strip.begin();
strip.setBrightness(40);   // 先用低亮度，避免电源不够
strip.show();`,
      loop: `static uint16_t hue = 0;
for (int i = 0; i < LED_COUNT; i++) strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(hue + i * 65536L / LED_COUNT)));
strip.show();
hue += 256;`,
      every: 20,
    }),
  },
  {
    id: 'buzzer',
    group: 'actuator',
    name: '无源蜂鸣器',
    part: '电磁式 · 2–4 kHz 谐振',
    desc: '需要 PWM 方波驱动，频率决定音调；用 LEDC 生成。',
    keywords: 'buzzer 蜂鸣器 喇叭 音调 tone',
    prefix: 'BUZZER',
    libs: [],
    roles: [{ id: 'sig', name: 'SIG', need: 'output', prefer: byFamily({ esp32: [25, 26, 27], esp32s3: [4, 5, 6], esp32c3: [3, 4, 10] }) }],
    supply: [{ pin: 'VCC', rail: 'either' }],
    grounds: ['GND'],
    currentMa: 30,
    parts: ['S8050 NPN 三极管，基极串 1 kΩ', '蜂鸣器两端反并一只 1N4148 续流二极管'],
    notes: () => ['GPIO 直驱只能发很小的声音，且线圈反电动势会伤 IO，务必加三极管。', '2.7 kHz 左右通常是谐振点，声音最响；可在“电路实验室 · PWM”里试听。'],
    sketch: () => ({
      includes: [],
      defines: [['BUZZER_PIN', 'sig']],
      globals: `void buzzerBeep(uint32_t freq, uint32_t ms) {
  ledcWriteTone(BUZZER_PIN, freq);
  delay(ms);
  ledcWriteTone(BUZZER_PIN, 0);
}`,
      setup: `ledcAttach(BUZZER_PIN, 2700, 10);   // arduino-esp32 3.x
ledcWriteTone(BUZZER_PIN, 0);
buzzerBeep(2700, 120);
buzzerBeep(2000, 120);`,
      loop: '',
    }),
  },
  {
    id: 'sg90',
    group: 'actuator',
    name: 'SG90 舵机',
    part: '9 g 舵机 · 50 Hz PWM',
    desc: '脉宽 500–2500 µs 对应 0–180°，直接用 LEDC 输出，无需舵机库。',
    keywords: 'servo 舵机 mg90 mg996',
    prefix: 'SERVO',
    libs: [],
    roles: [{ id: 'sig', name: 'PWM（橙）', need: 'output', expander: 'servo', prefer: byFamily({ esp32: [13, 27, 32], esp32s3: [4, 5, 6], esp32c3: [10, 3, 4] }) }],
    supply: [{ pin: 'VCC（红）', rail: '5V' }],
    grounds: ['GND（棕）'],
    parts: ['舵机电源端并 470 µF 电容吸收启动电流', 'MG996 等大舵机必须单独供 5 V / 2 A 以上，与开发板共地'],
    notes: () => ['舵机堵转电流可达 600 mA 以上，USB 供电时板子容易因掉压重启。', '启动瞬间舵机可能抖一下，属于正常现象；在意的话先 ledcWrite 再接舵机电源。'],
    sketch: () => ({
      includes: [],
      defines: [['SERVO_PIN', 'sig']],
      globals: `const int SERVO_BITS = 14;
void servoWrite(int angle) {
  uint32_t us = map(constrain(angle, 0, 180), 0, 180, 500, 2500);
  ledcWrite(SERVO_PIN, us * ((1 << SERVO_BITS) - 1) / 20000);   // 周期 20 ms
}`,
      setup: `ledcAttach(SERVO_PIN, 50, SERVO_BITS);
servoWrite(90);`,
      loop: `static int angle = 90, dir = 2;   // 来回扫动
angle += dir;
if (angle <= 0 || angle >= 180) dir = -dir;
servoWrite(angle);`,
      every: 15,
    }),
  },
  {
    id: 'relay',
    group: 'actuator',
    name: '继电器模块',
    part: '5 V 线圈 · 光耦隔离',
    desc: '常见蓝色继电器模块，多数是低电平触发（IN 拉低吸合）。',
    keywords: 'relay 继电器 开关 220v',
    prefix: 'RELAY',
    libs: [],
    roles: [{ id: 'in', name: 'IN', need: 'output', critical: true, expander: 'io', prefer: byFamily({ esp32: [26, 27, 32], esp32s3: [4, 5, 6], esp32c3: [10, 3, 4] }) }],
    supply: [{ pin: 'VCC', rail: '5V' }],
    grounds: ['GND'],
    parts: ['带光耦的模块：拔掉 JD-VCC 跳帽，JD-VCC 接 5 V、VCC 接 3.3 V 才是真隔离', '裸继电器需要 NPN 驱动 + 续流二极管，不能直接接 GPIO'],
    notes: () => ['接 220 V 时注意断电操作，强电侧走线与低压侧保持距离。', '代码里先写高电平再设为输出，避免上电瞬间“啪”地吸合一下。'],
    sketch: () => ({
      includes: [],
      defines: [['RELAY_PIN', 'in']],
      globals: `const int RELAY_ON = LOW;    // 低电平触发模块；高电平触发的改成 HIGH
const int RELAY_OFF = HIGH;`,
      setup: `digitalWrite(RELAY_PIN, RELAY_OFF);   // 先给出关断电平，再切成输出
pinMode(RELAY_PIN, OUTPUT);`,
      loop: `static bool relayOn = false;
relayOn = !relayOn;
digitalWrite(RELAY_PIN, relayOn ? RELAY_ON : RELAY_OFF);`,
      every: 1000,
    }),
  },
  {
    id: 'tb6612',
    group: 'actuator',
    name: 'TB6612 电机驱动',
    part: '双路直流电机 · 1.2 A',
    desc: '比 L298N 高效得多的 H 桥。这里接 A 路；B 路再用 PWMB / BIN1 / BIN2 三个脚。',
    keywords: 'l298n drv8833 motor 电机 马达 h桥 小车',
    prefix: 'TB6612',
    libs: [],
    roles: [
      { id: 'pwma', name: 'PWMA', need: 'output', critical: true, expander: 'pwm', prefer: byFamily({ esp32: [25], esp32s3: [4], esp32c3: [3] }) },
      { id: 'ain1', name: 'AIN1', need: 'output', critical: true, expander: 'io', prefer: byFamily({ esp32: [26], esp32s3: [5], esp32c3: [4] }) },
      { id: 'ain2', name: 'AIN2', need: 'output', critical: true, expander: 'io', prefer: byFamily({ esp32: [27], esp32s3: [6], esp32c3: [10] }) },
      { id: 'stby', name: 'STBY', need: 'output', critical: true, expander: 'io', prefer: byFamily({ esp32: [33], esp32s3: [7], esp32c3: [1] }) },
    ],
    supply: [{ pin: 'VCC', rail: '3V3' }, { pin: 'VM', rail: 'ext', note: '电机电源 4.5–13.5 V' }],
    grounds: ['GND'],
    currentMa: 2,
    parts: ['VM 端并 100 µF 电解 + 100 nF 瓷片电容', '电机两端并 100 nF 吸收电刷火花'],
    notes: () => ['STBY 拉低时驱动芯片休眠，上电先保持低电平，避免电机乱转。', 'PWM 用 20 kHz 可以消除电机啸叫。'],
    sketch: () => ({
      includes: [],
      defines: [['PWMA', 'pwma'], ['AIN1', 'ain1'], ['AIN2', 'ain2'], ['STBY', 'stby']],
      globals: `// speed: -1023 ~ 1023，正负决定方向
void motorA(int speed) {
  digitalWrite(AIN1, speed > 0);
  digitalWrite(AIN2, speed < 0);
  ledcWrite(PWMA, min(abs(speed), 1023));
}`,
      setup: `pinMode(STBY, OUTPUT);
digitalWrite(STBY, LOW);
pinMode(AIN1, OUTPUT);
pinMode(AIN2, OUTPUT);
ledcAttach(PWMA, 20000, 10);   // 20 kHz 无啸叫
digitalWrite(STBY, HIGH);`,
      loop: `static int stepIdx = 0;
const int seq[] = {600, 0, -600, 0};
motorA(seq[stepIdx++ % 4]);`,
      every: 2000,
    }),
  },
  {
    id: 'uln2003',
    group: 'actuator',
    name: '28BYJ-48 步进',
    part: 'ULN2003 驱动板 · 5 V',
    desc: '减速步进电机，输出轴一圈 2048 步，适合低速精确转动。',
    keywords: 'stepper 步进 电机 uln2003 28byj',
    prefix: 'STEPPER',
    libs: [],
    roles: [
      { id: 'in1', name: 'IN1', need: 'output', expander: 'io', prefer: byFamily({ esp32: [32], esp32s3: [4], esp32c3: [0] }) },
      { id: 'in2', name: 'IN2', need: 'output', expander: 'io', prefer: byFamily({ esp32: [33], esp32s3: [5], esp32c3: [1] }) },
      { id: 'in3', name: 'IN3', need: 'output', expander: 'io', prefer: byFamily({ esp32: [25], esp32s3: [6], esp32c3: [3] }) },
      { id: 'in4', name: 'IN4', need: 'output', expander: 'io', prefer: byFamily({ esp32: [26], esp32s3: [7], esp32c3: [4] }) },
    ],
    supply: [{ pin: '+5V', rail: '5V' }],
    grounds: ['−'],
    parts: ['电机工作电流约 200 mA，USB 供电足够，但别和其它大电流负载共用'],
    notes: () => ['Arduino 自带 Stepper 库：引脚顺序要写成 IN1, IN3, IN2, IN4 才能正常转。', '速度上限约 15 RPM，再快会丢步。'],
    sketch: () => ({
      includes: ['<Stepper.h>'],
      defines: [['STEPPER_IN1', 'in1'], ['STEPPER_IN2', 'in2'], ['STEPPER_IN3', 'in3'], ['STEPPER_IN4', 'in4']],
      globals: `const int STEPS_PER_REV = 2048;
Stepper stepper(STEPS_PER_REV, STEPPER_IN1, STEPPER_IN3, STEPPER_IN2, STEPPER_IN4);   // 注意顺序`,
      setup: 'stepper.setSpeed(10);   // RPM',
      loop: 'stepper.step(16);   // 每次走一小段，避免长时间阻塞其它设备',
      every: 50,
    }),
  },
]
