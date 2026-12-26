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
