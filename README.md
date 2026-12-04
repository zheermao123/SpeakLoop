# SpeakLoop

Windows 桌面端的 **AI 英语口语私教**（Electron 应用）：围绕职场真实场景进行语音对话练习，每次练习后给出纠错复盘报告，并把生词带回后续对话中反复使用。

**闭环：学 → 用 → 反馈 → 再用。**

## 功能特性

- **职场场景语音对话**：内置面试/周会汇报/向上沟通/同事寒暄 4 个场景，支持自然语言自定义新场景（生成后可编辑）
- **真实语音链路**：本地部署 Qwen3-ASR（带口音英语识别）+ Qwen3-TTS（9 种预置音色），双服务同卡部署、零调用成本
- **SSE 流式对话**：AI 回复打字机式实时上屏；支持 DeepSeek/GLM/Kimi/Qwen 等任意 OpenAI 兼容厂商
- **练习目标进度**：每个场景带 3 个练习目标，AI 教练实时判定完成度（学习者言行驱动，宁缺勿滥）
- **练后纠错报告**：总评 + 亮点 + 逐句纠错（原声回放 vs 改进表达对照）+ 生词候选采纳
- **生词闭环**：报告候选 → 入库 → 结构化注入后续对话（每次 ≤5 个、按使用次数轮换）→ 标记掌握
- **辅助按钮**："听不懂"（换简单表达重说）/"提示"（给可用句式），新手不卡壳
- **图片朗读**：拍照/截图导入书页 → 本地 OCR（图片不出本机）→ 对话模型整理成段落 → 逐句/整段/划选播放（当前句高亮跟随）→ 点词查词并一键加入生词本
- **智能降级**：语音服务离线 → 文字模式不阻断；STT 失败 → 键盘输入兜底
- **对话页阅读增强（全元素）**：场景设定/练习目标/AI 回复/教练气泡/你自己的句子——均可一键朗读、**悬停显示中文译文、离开即隐**（触屏点「译」切换；含中文段自动跳过翻译）、逐词点击查词意并可一键加入生词本

## 系统架构

```
Electron 窗口（React UI，MediaRecorder 录音 / 键盘输入）
   │ fetch /api/*
Next.js 全栈（薄路由 → services 业务层 → json-store 存储）
   │ Provider 抽象（qwen3-local / openai-compatible 按 .env 配置）
   ├─ asr-server :8100（FastAPI + Qwen3-ASR-0.6B，本地 GPU）
   ├─ tts-server :8101（FastAPI + Qwen3-TTS-1.7B-CustomVoice，本地 GPU）
   ├─ ocr-server :8102（FastAPI + RapidOCR，纯 CPU，朗读页图片转文字）
   └─ Chat 云端（任意 OpenAI 兼容厂商，需 Key）
```

## 环境要求

| 组件 | 要求 |
|---|---|
| 操作系统 | Windows 10/11（Mica 透光需 Windows 11） |
| Node.js | ≥ 20 |
| GPU | NVIDIA 8GB+（实测 3070 占用 ~5.6GB，语音必需） |
| Python | conda 双环境（语音必需，部署见计划文档） |
| Chat Key | 任一 OpenAI 兼容厂商（对话必需） |

## 快速开始

**使用（推荐）**

1. 部署 ai-server 双服务（首次下载权重 ~5GB，见 `docs/superpowers/plans/2026-10-01-speakloop-phase0-ai-server.md`）
2. 运行 `dist` 目录下的 `SpeakLoop Setup` 安装包安装应用
3. 配置 `.env`（STT/TTS/CHAT 三项 provider，见配置说明），或安装后在应用内 `/settings` 配置
4. 启动应用：语音服务由应用自动拉起（冷加载约 2 分钟，界面有预热状态提示）；关闭窗口即退出并清理全部服务

完整流程：语音对话 → 目标进度 → 练后报告 → 生词闭环。

## 开发调试

- `npm run doctor` 环境自检（Node/数据目录/双服务健康/GPU）
- `npm run dev`（:3000）+ `npm run electron:dev`（Electron 加载 dev 服务）
- `npm run build:exe` 打包桌面版

## 桌面版 EXE

- **安装包**：electron-builder NSIS（可选安装目录）——`npm run build:exe` 产出 `dist/SpeakLoop Setup <version>.exe`
- **无边框窗口**：自绘红黄绿交通灯 + 顶栏拖拽区域；双击标题栏最大化（沿用 Windows 原生行为）
- **Mica 透光**：Windows 11 下 `backgroundMaterial: "mica"` 启用 DWM 硬件半透明，页面底色 `rgba(242,242,247,.72)` 与桌面壁纸柔和融合；旧版 Windows 自动退化为不透明背景，功能不受影响
- **权限与退出**：麦克风自动放行、无权限弹窗；关闭窗口即退出应用（无托盘常驻）；退出清理会停止 Next 与语音服务，零残留
- **内置服务**：Standalone Next 运行于动态端口（3123 起自动择空闲）；`DATA_DIR` 指向 `%APPDATA%\SpeakLoop\data`，首次启动自动迁移仓库既有 `data/` 与 `.env`
- **开发调试**：`npm run electron:dev` 启动 `next dev`，并以 `ELECTRON_START_URL` 指向开发服务器加载 Electron
- **语音依赖**：语音仍依赖本机 conda 双环境（模型不入包，换机需重新部署）

## 设计系统

按 iOS 17/18 原生质感实现（Apple HIG 浅色模式，完整规范见设计文档 §8.1）：

- **双引擎**：Konsta UI（iOS 主题）+ Tailwind CSS——Konsta 承载页面主体控件，Tailwind 提供工具类；手写 `globals.css` 保留按钮 / 气泡 / 生词 chip 等组件类，全部落在 Apple HIG 设计 token 上
- **品牌与动效**：`@squircle-js` 连续曲率品牌标记；Framer Motion 弹簧微交互（语音胶囊按压、录音按钮按压），遵循 `prefers-reduced-motion`
- **浮层**：Radix Popover 承载逐词词典浮层，碰撞感知定位自动避让视口边缘；Radix Select 负责音色选择
- **色彩与字体**：Apple HIG 调色板——强调蓝 `#007AFF`、成功绿 `#34C759`、提醒橙 `#FF9500`、危险红 `#FF3B30`，分组背景 `#F2F2F7`，系统字体栈 `-apple-system, "SF Pro Text", "PingFang SC", "Microsoft YaHei"`
- **对比度例外**：原版 iOS 色值在部分组合低于 WCAG 4.5:1（如 `#007AFF` 约 3.9:1、`#8E8E93` 约 3.2:1、`#FF3B30` 约 3.6:1），按设计文档 §8.1 保留原色作为视觉基准，正文与关键操作文案仍按 ≥4.5:1 兜底

## 配置说明

**应用内设置（推荐）**：打开 `/settings`（导航栏"设置"）即可配置 Chat/语音服务/音色——改完即时生效无需重启；API Key 仅本地存储、界面永不明文回显（只显示尾 4 位）。`.env` 仍可用作初始默认层（设置页优先于 `.env`）。

`.env` 完整矩阵（模板见 `.env.example`）：

| 变量 | 取值 | 说明 |
|---|---|---|
| `STT_PROVIDER` | `qwen3-local` | 语音识别（本地） |
| `TTS_PROVIDER` | `qwen3-local` | 语音合成（本地） |
| `CHAT_PROVIDER` | `openai-compatible` | 对话大模型 |
| `STT_BASE_URL` | `http://127.0.0.1:8100` | asr-server 地址 |
| `TTS_BASE_URL` | `http://127.0.0.1:8101` | tts-server 地址 |
| `CHAT_BASE_URL` | 如 `https://api.deepseek.com` | OpenAI 兼容地址 |
| `CHAT_API_KEY` | `sk-...` | 厂商 Key（本地明文，已 gitignore） |
| `CHAT_MODEL` | 如 `deepseek-chat` | 模型名 |

**厂商对照**（任意 OpenAI 兼容厂商均可）：

| 厂商 | CHAT_BASE_URL | CHAT_MODEL |
|---|---|---|
| DeepSeek | `https://api.deepseek.com` | `deepseek-chat` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash`（免费） |
| Kimi | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 通义 Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |

**Key 安全**：Key 仅存本地 `.env`（gitignore 覆盖，不会入库）；对话请求从你的机器直达厂商，不经过任何第三方。

## 验证命令

| 命令 | 用途 |
|---|---|
| `npm test` | 单元测试（124 个，假件位于 tests/fixtures，生产零 mock） |
| `npm run typecheck` | 全量类型检查 |
| `npm run build` | 生产构建 |
| `npm run doctor` | 环境自检（Node/数据目录/双服务健康/GPU） |
| `node scripts/browser-check.mjs` | 开发工具：真实浏览器 E2E 走查（需 `npm run dev`） |
| `node scripts/acceptance-check.mjs` | 开发工具：13 项验收检查（需 `npm run dev`） |
| `node scripts/console-check.mjs` | 开发工具：四页控制台零错误检查（需 `npm run dev`） |

## 版本与发布

- **版本唯一来源**：`package.json` 的 `version` 字段——安装包与 EXE 的版本号均由此派生，代码与文档中禁止硬编码
- **发版流程**：`npm version patch|minor|major`（自动更新版本号并打 `v*` tag）→ 推送 tag 后 GitHub Actions 自动构建安装包并上传 Artifact（`.github/workflows/release.yml`）
- **CI**：`.github/workflows/ci.yml` 在 push/PR 时运行测试 + 类型检查 + 构建门禁
- **启动政策**：日常使用仅支持**安装版**；`dist/win-unpacked/` 为构建中间产物，不作为分发或启动形态

## 已知限制

- 整段语音合成感知延迟 ~13s（STT 1.6s + LLM 0.8s + TTS 合成 ~10.9s，3070 实测）——界面有分相位耗时指示器；优化候选：0.6B 模型对比 / int8 量化
- 语音预热约 2-3 分钟（模型冷载），期间文字模式可用；首页与对话页有 STT/TTS 双行预热状态（就绪/预热中·计时/离线·恢复指引/异常超 240s）
- 仅支持 Windows 桌面端（无移动端/浏览器版本）
- 语音服务需本机 conda 环境（ASR/TTS/OCR 各一，OCR 需先运行 `ai-server/setup-ocr-env.ps1`），模型不入 EXE，换机需重新部署
- Mica 硬件透光仅在 Windows 11 完整生效，Windows 10 及更早为不透明背景
- NSIS 首次构建需联网下载 Electron 二进制（体积大，耗时取决于网络）
- 发音评分未实现（原声回放仅自助对比）

## FAQ

**Q：没有 GPU 能用吗？**
不能。语音与对话均需真实服务：语音需本地 GPU（ai-server），对话需任一 OpenAI 兼容厂商 Key。

**Q：API Key 会被上传或泄露吗？**
不会。Key 只存在本地 `.env`（gitignore 覆盖），对话请求从你的机器直达厂商。

**Q：8100/8101/8102 端口被占用？**
`logs/` 下查看报错，或在 `start-ai.ps1` 修改端口并同步 `.env` 的 `STT_BASE_URL`/`TTS_BASE_URL`/`OCR_BASE_URL`。

**Q：AI 回复是中文？**
设计上对话恒为英文（口语练习）；中文只出现在报告解释与界面文案。

## 项目文档

| 文档 | 路径 |
|---|---|
| 设计文档（v1.3） | `docs/superpowers/specs/2026-10-01-speakloop-design.md` |
| ai-server 部署计划 | `docs/superpowers/plans/2026-10-01-speakloop-phase0-ai-server.md` |
| MVP-1 实施计划 | `docs/superpowers/plans/2026-10-01-speakloop-mvp1-text-loop.md` |
| MVP-2 实施计划 | `docs/superpowers/plans/2026-10-01-speakloop-mvp2-real-voice.md` |
| 勘误记录（MVP-1/MVP-2） | `docs/superpowers/plans/*erratum*.md` |
| Mock 移除计划 | `docs/superpowers/plans/2026-10-01-speakloop-mock-removal.md` |

## License

见仓库 `LICENSE`。
