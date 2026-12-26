---
status: current
verified: 2026-12-26
---

# Materials 模块 · 录音、转写、概览与声学洞察

## 1. 模块入口与边界

- 代码入口：`electron/lib/echo/ingest.ts`（`IngestEngine` 串行队列）、`electron/ipc/echo.ts`（文件选择/拖拽/字节入库、ASR Provider 选择与回调装配）、`electron/lib/echo/audio-service.ts`、`audio-insights.ts` 与本地 `local-sherpa-asr.ts`。
- 素材与产物写 `<学习库>/点亮灯火/` 下的 `audio/`、`transcripts/`、`audio-insights/`、`cards/`、`materials.json`、`todos.json`，不回写用户笔记目录。
- 默认只自动做转写与轻量概览（2A 拍板），不自动跑整理事件卡；整理动作由用户手动或在对话中触发 `ingest-recording` 技能。

## 2. 现行语音全链路契约

- ASR 通道：本地离线 SenseVoice（`sherpa-onnx`，跨平台免 Key）与云端通道（百炼/火山/OpenAI 兼容）在设置中可选；完整技术协议、说话人转写、Qwen-Omni 声学洞察与秒级复听契约原样保留在 [`audio-pipeline-design.md`](./audio-pipeline-design.md)（`status: current`）。
- 素材页原始 PRD 规格（投放区、队列状态、拖拽交互）见 [`prd-materials.md`](./prd-materials.md)（原 PRD §7 原文搬移）。

## 3. 录音就绪作为主动 Agent 事件源（D31）

- `IngestDeps` 新增 `onMaterialReady?: (material, transcript) => void | Promise<void>`。对 `job.kind === 'audio'` 的真实录音文件，在状态置为 `ready`、轻量概览就绪、可选 `afterTranscript` 声学洞察流程结束后触发。
- 触发前先持久化 `material.agentEventAt`（字段定义在 `RecordingMaterial`），保证同一素材只投递一次；回调失败只记日志式吞掉、不把素材回退成 failed。
- `registerEchoIpc` 将其转换为 `type: 'recording.ready'`、`eventId = recording:<materialId>`、`materialId` 挂载事件，交给 Skills 模块的 Team 主群事件队列消费。用户可在 Echo 配置 → 上下文页关闭「录音就绪时发主群聊 Agent 事件」。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D2 | 12-22 | **ASR 策略（Q2）**：先把技术链路调通，在现有 Settings 结构里预留填写入口 | 采用 `OpenAI 兼容接口 + 示例转写包` 先调通；火山选项预留；Key 加密存 `~/.studyparlor/asr-key.enc` | ASR 模块、Settings |
| D14 | 12-23 | **用户中途补充：① 火山引擎 ASR 必须真实支持（非预留占位）；② 摘要优先吃夜航简报已做好的现成摘要** | 火山实现双模式：`ark`（方舟 input_audio base64 本地切片直传，单 Key）与 `openspeech`（X-Api-Key / 旧版双头、submit/query 轮询、毫秒时间戳）；摘要直接调 `loadCatalog` 复用 `repository/.catalog.json`（180 条）与 `writing/.catalog.json`（65 条）现成 AI 摘要 | ASR 引擎、上下文检索、设置页 |
| D22 | 12-24 | **语音侧统一阿里云百炼一个 Key + ASR 与语音大模型双轨分工**：说话人标签硬需求交给百炼 `qwen-audio-3.1-asr-flash-filetrans`（`diarization_enabled`，整段不切段保全局编号，关闭本地分段直传），语音理解交给 `qwen3.8-omni-flash`（关闭思考 `reasoning_effort:'none'`）；导入后自动生成声学洞察报告落盘到 `点亮灯火/audio-insights/`，按需复听按时间段切片原子接口备好；**本期只做语音侧与设置页单 Key+申请弹窗**，Agent 工具挂载与说话人真名（Agent 主动问）留作后续/待推进 | 官方协议与价格实查（详见 `audio-pipeline-design.md`）；Key 仍走 `~/.studyparlor/asr-key.enc`；`search_parlor_context` 仍排除 `点亮灯火/` | `asr-dashscope.ts`、`audio-llm.ts`、`audio-insights.ts`、`listen-segment.ts`、`audio-service.ts`、`ingest.ts`、`ipc/echo.ts`、`EchoSettings.tsx` |
| D24 | 12-24 | **本地离线转写作为第二个 ASR 工具进配置页（与百炼并列可选、默认本地免费）+ 内置进安装包跨平台免依赖**：本地通道用 `sherpa-onnx-node`（Apache-2.0 预编译 N-API 原生库，Win/Mac/Linux 官方二进制）+ 阿里 SenseVoice INT8（228MB）+ Silero VAD（切句时间戳），**零 Python/uv 依赖、免费免 Key、录音不出电脑、CPU 约 112 倍速**；模型大二进制不进 Git 历史，由 `prepare-local-asr.cjs` 按固定 SHA-256 下载校验并通过 `extraResources` **内嵌安装包**（开箱即用，用户无需联网下载模型）；许可证文本随包附带并在 UI 署名（SenseVoice 遵循 FunASR 模型开源协议 v1.1）；配置页提供「本地离线转写（免费·内置）/ 阿里云百炼（说话人分离）」两张手动切换卡片，本地隐藏 Key 输入、技术细节默认收起；百炼侧保留 D22 的说话人分离、听感报告与复听能力 | 用户 12-24 拍板：希望本地工具跨 Windows/Mac、不依赖本机环境、直接进安装包免费给用户用，并授权做完合回本地 main、更新 E2E 并一起测；模型分发按推荐「打包前脚本校验入 resources/、内嵌安装包而不提交 228MB 二进制进 Git」 | `local-sherpa-asr.ts`、`EchoSettings.tsx`、`storage.ts`、`ingest.ts`、`ipc/echo.ts`、`electron-builder.yml`、`electron.vite.config.ts`、`scripts/prepare-local-asr.cjs` |
