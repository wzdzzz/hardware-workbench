# Assets and dependencies

## 项目资源

板卡、元件和电路示意图都是代码绘制的 SVG，项目不包含外部图片、字体或视频。字体使用浏览器本机已安装的字体。引脚数据根据乐鑫公开数据手册和常见开发板版型整理。

## 开源依赖

各依赖保留其原有许可证，精确版本锁定在 `package-lock.json` 中。

- React / React DOM：MIT
- uPlot：MIT
- Lucide React：ISC
- Vite / TypeScript / tsx / @vitejs/plugin-react：MIT（TypeScript 为 Apache-2.0）
- Playwright：Apache-2.0，仅用于测试

`public/THIRD-PARTY-NOTICES.txt` 收集了所有已安装依赖声明的许可证和 LICENSE/NOTICE 文件，构建时会一并复制到 `dist/`。
