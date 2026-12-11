# Hardware Workbench 硬件工作台

纯前端的硬件开发工作台，目前内置 ESP32 系列板卡，有四个模块：外设接线（首页）、板卡引脚图谱、电路计算器、浏览器串口示波器。没有后端，构建产物是静态文件。

## 运行

需要 Node.js 22.12+。

```sh
npm ci
npm run dev        # http://127.0.0.1:4412
npm test           # 单元测试（板卡数据、解析器、计算函数）
npm run build      # 输出到 dist/
```

`dist/` 必须通过 HTTP 访问（不能用 `file://` 打开）。Web Serial 只在 Chrome / Edge 中可用，并且页面必须是 HTTPS 或 localhost。

浏览器冒烟测试：先启动 `npm run dev`，再运行 `npm run test:smoke`。测试默认用本机 Edge，可以设置 `BROWSER_CHANNEL=chrome` 或 `CHROME_PATH` 改用其它浏览器。截图保存在 `artifacts/`。

## 模块

| 快捷键 | 模块 | 内容 |
| --- | --- | --- |
| `1` | 外设接线 | **单个外设**：27 种常用外设（显示、传感器、执行器、通信/存储/音频、输入/电源、IO 扩展），优先使用暂存栏引脚生成 Arduino 代码并检查冲突。**接线画布**：放多个设备和自定义模块，拖线连接或一键自动连线、整理布局；实时检查冲突、短接、供电电压、I²C 地址和 3.3 V 负载；输出接线表、`#define` 和合并好的 `.ino`；每块板一张画布，可导出/导入 JSON。**引脚提示**：悬停外设脚显示用途和推荐 / 可用 / 避免的 GPIO，拖线时排针按适配程度着色。**右键菜单**：右键设备可单独自动连线 / 断开 / 摆放 / 删除，右键空白处为全局操作。**扩展板**：设备库“扩展板”分组选择底板（DevKit 两种、S3、C3 SuperMini），每个 GPIO 引出 G/V/S 三针，V 排可切 3.3V/5V，一根排线同时接信号和电源，带稳压的扩展板接管 3.3 V 电流余量。**I²C 地址**：同类设备自动错开地址，冲突可一键修复，选中设备可改地址，代码跟着改。**IO 扩展**：PCF8574 / MCP23017 / PCA9685 作为设备加入，外设信号可接到扩展口，检查时序敏感信号不能上扩展口，代码改用扩展芯片的读写；引脚不够时自动连线把开关量放到扩展口，舵机优先接 PCA9685 |
| `2` | 板卡图谱 | DevKit V1（30 脚）、ESP32-S3 N16R8（44 脚）、C3 SuperMini（16 脚）。可筛选、搜索、缩放、平移；↑↓ 切换引脚，`F` 固定到暂存栏 |
| `3` | 电路实验室 | 电池续航（含 LDO 静态电流）、ADC 分压（E24/E96 选型）、PWM/蜂鸣器（LEDC 位宽 + Web Audio 试听）、贴片丝印与色环解码 |
| `4` | 串口示波器 | Web Serial 连接、自动识别 `key:val` / CSV / JSON 行、多通道曲线、游标 ΔT、暂停、CSV 导出、HEX/ASCII 终端、快捷指令、RTS 复位；没有硬件时可以用模拟信号 |

打开页面默认进入接线画布；左侧导航栏底部的按钮可以把它收起成图标栏。

`Ctrl/⌘ + K` 打开全局搜索：可以搜所有板卡的引脚、计算器、外设和常用操作。

## 结构

```text
src/
├── components/
│   ├── layout/        WorkbenchShell、CommandPalette、PinClip（暂存栏）
│   ├── atlas/         BoardRenderer（通用 SVG 板卡渲染）、PinInspector
│   ├── calculators/   CalcLayout 三栏布局 + 四个计算器
│   ├── scope/         SerialScope（uPlot）、SerialConsole
│   └── wiring/        WiringView（模式切换）、SingleDevice、CanvasView / CanvasStage / CanvasSidebar、RecipeLibrary
├── data/
│   ├── boards/        schema.ts + 每块板一个数据文件
│   └── peripherals/   types.ts（角色类型、引脚分配、冲突检查）+ 各分组的外设配方
├── canvas/            画布纯函数：model、nets（并查集网络）、checks、autowire、layout、sketch（代码合并）、output、store、hints（引脚适配分级）、expansion（扩展板数据与三针组映射）、ioexp（IO 扩展口的适配与代码改写）
├── hooks/             useSerialPort（串口会话单例）、usePinnedPins、useWorkbench（路由/板卡状态）
└── utils/             serialParser、ringBuffer、e24Resistors、resistorCodes、electronics、mockSignal
```

- 新增板卡：在 `src/data/boards/` 下按 `BoardSpec` 写一个数据文件，再在 `index.ts` 中注册。`tests/boards.test.ts` 会校验可用 GPIO 数、ADC 数、默认引脚，以及外设默认分配是否成立。
- 新增外设：在 `src/data/peripherals/` 对应分组的文件里加一条 `Recipe`。信号角色用 `need` 声明需求（`output` / `input` / `input-pullup` / `adc` / `i2c`），用 `prefer` 按芯片列出候选引脚；共用总线的信号要标 `bus`，上电误动作会造成危险的信号标 `critical`；能接 IO 扩展口的信号标 `expander`（`io` / `pwm` / `servo`），不标的必须直连 GPIO。测试会检查三块板上的默认分配是否有冲突。
- 串口高频数据只写入环形缓冲（`Float64Array`，每通道 2000 点），由 `requestAnimationFrame` 拉取后交给 uPlot 绘制，不经过 React state。切换模块时连接和缓冲都会保留。
- 计算器参数、暂存引脚、快捷指令保存在 localStorage，刷新后不会丢失。

## 边界

- 引脚数据整理自乐鑫公开资料和常见开发板版型。各家克隆板的排针顺序和板载 LED 可能不同，接线前请以实物丝印为准。
- 计算器给出的是工程估算，不包括温度、器件误差和电池放电曲线等因素。
- RTS 复位依赖开发板上的经典自动下载电路（RTS→EN、DTR→IO0）。原生 USB 的板子（S3 的 USB 口、C3）不一定适用。
