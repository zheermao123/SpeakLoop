# SpeakLoop 项目整体修改执行方案

本文档汇总了针对 SpeakLoop 代码库检查出的全部问题与优化项，按模块整理为可逐项执行的改动清单。

## 1. API 路由与 Provider 层

- [ ] **打通 TTS `instruct` 参数透传**
  - `lib/providers/types.ts`：将 `TTSProvider.synthesize` 的 `options` 签名扩展为 `{ speaker?: string; instruct?: string | null }`。
  - `lib/providers/tts/qwen3-local.ts`：在 POST `/tts` 请求体中透传非空的 `instruct`。
  - `app/api/tts/route.ts`：调用 `tts.synthesize(text, { speaker: speaker ?? cfg.tts.speaker, instruct })`，确保实际合成结果与 `ttsCache` 缓存键一致。

- [ ] **补齐 API 参数校验、错误处理与配置读取**
  - `app/api/stt/route.ts`：将硬编码的 `process.env.STT_PROVIDER ?? "mock"` 改为通过 `resolveConfig()` 读取 `cfg.stt.provider`；为音频读取与 `stt.transcribe` 增加 `try/catch` 统一返回 JSON 错误与状态码，并限制音频上传大小上限。
  - `app/api/tts/route.ts`、`app/api/chat/route.ts`、`app/api/chat/stream/route.ts` 等写入型接口：使用已安装的 `zod` 校验请求体字段，并对上游异常做统一捕获。
  - `app/api/audio/[...path]/route.ts`：将 `!target.startsWith(audioDir)` 改为基于 `path.resolve` 的目录边界校验（`target !== audioDir && target.startsWith(audioDir + path.sep)`），防止同前缀路径穿越。

- [ ] **为所有外部网络请求添加超时**
  - `lib/providers/chat/openai-compatible.ts`、`lib/providers/stt/qwen3-local.ts`、`lib/providers/tts/qwen3-local.ts`、`lib/services/reading.ts`（`runOcr`）：为 `fetch` 统一传入 `signal: AbortSignal.timeout(...)`（建议对话/STT/OCR 60s，TTS 90s），避免上游无响应时请求无限挂起。

- [ ] **新增云端语音 Provider 选项**
  - 新增 `lib/providers/stt/openai-compatible.ts` 与 `lib/providers/tts/openai-compatible.ts`，实现现有 `STTProvider` / `TTSProvider` 接口。
  - `lib/providers/types.ts`、`app/api/settings/route.ts`、`app/settings/page.tsx`：放开 `stt.provider` 与 `tts.provider` 切换配置，支持无本地 NVIDIA GPU 的机器运行完整语音闭环。

## 2. 语音合成与对话流性能

- [ ] **打通按句预合成与播放流水线**
  - `lib/audio-queue.ts`：重构 `enqueue`，使入队即触发后台合成（保持顺序播放但与上一句播放并行），并补充 `stop()` / `clear()` 方法用于切页或中断。
  - `app/practice/[id]/page.tsx`：恢复处理 SSE 中的 `ev.type === "sentence"` 事件，收到完整句即入队合成并播放；`done` 事件仅做兜底补播与状态收尾（若决定坚持整段合成，则同步移除 `app/api/chat/stream/route.ts` 中无用的 `SentenceStream` 逻辑）。

- [ ] **限制长对话上下文长度**
  - 新增 `lib/context-window.ts`，在 `app/api/chat/stream/route.ts` 与 `app/api/chat/route.ts` 调用 LLM 前裁剪 `messages`（保留首轮上下文 + 最近 16–20 条消息），避免长对话拖慢响应或触发上下文截断。

- [ ] **本地 TTS 模型名支持环境变量配置**
  - `ai-server/server.py`：将硬编码的 `TTS_NAME = "Qwen3-TTS-12Hz-1.7B-CustomVoice"` 改为 `os.environ.get("TTS_MODEL", "Qwen3-TTS-12Hz-1.7B-CustomVoice")`，与 `ASR_NAME` 保持一致，便于切换 0.6B 模型或量化权重。

## 3. 前端交互、内存泄漏与状态修复

- [ ] **修复练习页 Blob URL 泄漏、请求取消与翻译键冲突**
  - `app/practice/[id]/page.tsx`：
    - 在 `AudioQueue` 回调的 `settle()` 中统一调用 `URL.revokeObjectURL(url)`，覆盖 `onended`、`onerror` 和 60s 超时三条路径。
    - 组件卸载时通过 `AbortController` 中止未完成的 `/api/chat/stream` 请求，并调用 `audioQueue.current?.stop()` 停止播放。
    - 将 `zhShown` 改为按元素唯一键（如 `goal-${i}`、`bubble-${i}`）控制显隐，避免相同文本的气泡同时展开译文；设置 `hoverTimer` 前先 `clearTimeout` 清除旧定时器。

- [ ] **统一单词发音播放器并修正生词本交互**
  - 抽离公共 `useAudioPlayer` Hook，替换 `app/page.tsx` 与 `app/vocab/page.tsx` 中重复实现的 `speakWord`，点击新发音时自动停止上一条音频，防止叠音。
  - `app/vocab/page.tsx`：移除每行左侧仅作装饰的圆圈图标，保留单一可点击的掌握状态勾选控件。

- [ ] **报告页生词采纳状态持久化回显**
  - `app/report/[id]/page.tsx`：加载报告时同时请求 `/api/vocab`，将已在生词本中的候选词预先写入 `handled` 状态，避免刷新页面后重复显示“采纳/忽略”。

## 4. 核心业务与学习闭环

- [ ] **细化生词使用统计与复习调度**
  - `lib/domain/types.ts`：为 `VocabWord` 新增可选字段 `timesHeard?: number` 与 `nextReviewAt?: string`（向后兼容现有 `vocab.json`）。
  - `lib/services/report.ts` 与 `lib/services/vocab.ts`：将 `userText` 与 `aiText` 分别传入 `markUsedInSession`——仅 `userText` 命中时增加 `timesEncountered` 并将 `new` 推进为 `learning`，仅 `aiText` 命中时只累计 `timesHeard`；在 `selectForInjection` 中优先选取 `nextReviewAt <= now` 的到期词，再按 `timesEncountered` 升序补足至 5 个。

- [ ] **补全录音时长记录与报告量化指标**
  - `components/Recorder.tsx`：记录录音起止耗时（ms）并随 `onRecorded(blob, duration)` 回传。
  - `app/practice/[id]/page.tsx`：将录音时长写入 `Turn.duration`。
  - `app/report/[id]/page.tsx`：在总评卡片下展示本场总轮次、有效开口总时长与平均语速（WPM）。

- [ ] **补全音色列表与自定义场景编辑**
  - 新增 `lib/voices.ts` 维护全部 9 种 Qwen3-TTS 音色常量，并在 `app/settings/page.tsx` 中引用。
  - `lib/services/scenario.ts` 与 `app/api/scenarios/[id]/route.ts`：扩展 `PATCH` 接口支持编辑自定义场景的 `title`、`persona`、`personaZh`、`goals`、`difficulty` 和独立 `voice`；在 `app/scenarios/page.tsx` 提供编辑入口。

## 5. 数据存储与桌面端运维

- [ ] **解除 Electron 端口硬编码并按 PID 清理服务**
  - `scripts/start-all.ps1`：启动 ASR/TTS/OCR 三个服务后，将各自 PID 写入 `%APPDATA%\SpeakLoop\pids.json`。
  - `electron/main.js`：`restartVoiceServices` 改为读取 `userDataDir/data/config.json`（回退 `.env` 与默认端口）动态探测 STT/TTS/OCR 健康状态；`stopVoiceServices` 优先读取 `pids.json` 精准终止对应进程树，避免硬编码查杀 `8100/8101/8102` 端口。

- [ ] **加密本地 API Key 与清理磁盘冗余数据**
  - `electron/main.js` & `lib/config.ts`：在 Electron 环境下使用 `safeStorage` 加密存储 `chat.apiKey`，非 Electron 环境回退当前文件读写。
  - `lib/store/json-store.ts` 与设置页：为 `dictionary.json`、`translations.json` 增加条目上限淘汰机制，并在设置页提供清理 TTS 缓存与过期录音的入口；长期数据量增大时，保持 `lib/store` 导出接口不变，将底层存储迁移至 `better-sqlite3`。

## 6. 改动后统一验证

- [ ] 运行 `npm test`、`npm run typecheck`、`npm run build`，并为新增的 `instruct` 透传、上下文裁剪、生词区分统计与路径穿越校验补齐 Vitest 单元测试。
- [ ] 运行 `npm run doctor` 与 `node scripts/console-check.mjs`，验证桌面端启动、语音预热、页面控制台零报错及窗口关闭后无残留进程。
