---
status: current
verified: 2026-12-31
---

# Materials 模块 · 录音、转写、概览与声学洞察

## 1. 模块入口与边界

- 代码入口：`electron/lib/echo/ingest.ts`（`IngestEngine` 串行队列）、`electron/ipc/echo.ts`（文件选择/拖拽/字节入库、ASR Provider 选择与回调装配）、`electron/lib/echo/audio-service.ts`、`audio-insights.ts` 与本地 `local-sherpa-asr.ts`。
- 素材与产物写 `<学习库>/点亮灯火/` 下。新录音的**独立自包含目录**为 `recordings/<materialId>/`，内含 `original.<ext>`（原声）、`audio-16k.mp3`（云端转码中间件）、`transcript.json` / `transcript.md`、`insights.json` / `.md`（如有）和 `runs.json`（按次解析流水）；同时保留旧 `audio/`、`transcripts/`、`audio-insights/` 副本/读取兼容与 `materials.json` 索引，不回写用户笔记目录。
- 默认只自动做转写与轻量概览（2A 拍板），不自动跑整理事件卡；整理动作由用户手动或在对话中触发 `ingest-recording` 技能。

## 2. 现行语音全链路契约

- ASR 通道只保留两个正式选项：本地离线 SenseVoice（`sherpa-onnx`，免 Key 无说话人分离）与阿里云百炼（`qwen-audio-3.1-asr-flash-filetrans` 说话人转写 + 可选 `qwen3.8-omni-flash` 声学洞察）。`openai-compatible` 与 `volcengine` 旧 ASR 代码分支已删除（由 D34 取代早期预留分支）；技术协议、声学洞察与秒级复听契约见 [`audio-pipeline-design.md`](./audio-pipeline-design.md)（其中旧火山/兼容接口描述仅作历史参考）。
- 素材页原始 PRD 规格（投放区、队列状态、拖拽交互）见 [`prd-materials.md`](./prd-materials.md)（原 PRD §7 原文搬移）。

## 3. 录音就绪作为主动 Agent 事件源（D31）

- `IngestDeps` 新增 `onMaterialReady?: (material, transcript) => void | Promise<void>`。对 `job.kind === 'audio'` 的真实录音文件，在状态置为 `ready`、轻量概览就绪、可选 `afterTranscript` 声学洞察流程结束后触发。
- 触发前先持久化 `material.agentEventAt`（字段定义在 `RecordingMaterial`），保证同一素材只自动投递一次；回调投递失败（非 E2E 跳过）会清除 `agentEventAt` 并把 `agentEventStatus` 标为 `error`，不阻断素材本身的 `ready` 状态，可在录音卡或事件卡上重试助理研判。
- `registerEchoIpc` 将其转换为 `type: 'recording.ready'`、`eventId = recording:<materialId>`、`materialId` 挂载事件，交给 Skills 模块的 Team 主群事件队列消费。用户可在 Echo 配置 → 上下文页关闭「录音就绪时发主群聊 Agent 事件」。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D2 | 12-22 | **ASR 策略（Q2）**：先把技术链路调通，在现有 Settings 结构里预留填写入口 | 采用 `OpenAI 兼容接口 + 示例转写包` 先调通；火山选项预留；Key 加密存 `~/.studyparlor/asr-key.enc` | ASR 模块、Settings |
| D14 | 12-23 | **用户中途补充：① 火山引擎 ASR 必须真实支持（非预留占位）；② 摘要优先吃夜航简报已做好的现成摘要** | 火山实现双模式：`ark`（方舟 input_audio base64 本地切片直传，单 Key）与 `openspeech`（X-Api-Key / 旧版双头、submit/query 轮询、毫秒时间戳）；摘要直接调 `loadCatalog` 复用 `repository/.catalog.json`（180 条）与 `writing/.catalog.json`（65 条）现成 AI 摘要 | ASR 引擎、上下文检索、设置页 |
| D22 | 12-24 | **语音侧统一阿里云百炼一个 Key + ASR 与语音大模型双轨分工**：说话人标签硬需求交给百炼 `qwen-audio-3.1-asr-flash-filetrans`（`diarization_enabled`，整段不切段保全局编号，关闭本地分段直传），语音理解交给 `qwen3.8-omni-flash`（关闭思考 `reasoning_effort:'none'`）；导入后自动生成声学洞察报告落盘到 `点亮灯火/audio-insights/`，按需复听按时间段切片原子接口备好；**当期先做语音侧与设置页单 Key+申请弹窗**；Agent 语音工具已挂载（检索链与解耦见 D35），说话人真名（Agent 主动问）仍待推进 | 官方协议与价格实查（详见 `audio-pipeline-design.md`）；Key 仍走 `~/.studyparlor/asr-key.enc`；`search_parlor_context` 仍排除 `点亮灯火/` | `asr-dashscope.ts`、`audio-llm.ts`、`audio-insights.ts`、`listen-segment.ts`、`audio-service.ts`、`ingest.ts`、`ipc/echo.ts`、`EchoSettings.tsx` |
| D24 | 12-24 | **本地离线转写作为第二个 ASR 工具进配置页（与百炼并列可选、默认本地免费）+ 内置进安装包跨平台免依赖**：本地通道用 `sherpa-onnx-node`（Apache-2.0 预编译 N-API 原生库，Win/Mac/Linux 官方二进制）+ 阿里 SenseVoice INT8（228MB）+ Silero VAD（切句时间戳），**零 Python/uv 依赖、免费免 Key、录音不出电脑、CPU 约 112 倍速**；模型大二进制不进 Git 历史，由 `prepare-local-asr.cjs` 按固定 SHA-256 下载校验并通过 `extraResources` **内嵌安装包**（开箱即用，用户无需联网下载模型）；许可证文本随包附带并在 UI 署名（SenseVoice 遵循 FunASR 模型开源协议 v1.1）；配置页提供「本地离线转写（免费·内置）/ 阿里云百炼（说话人分离）」两张手动切换卡片，本地隐藏 Key 输入、技术细节默认收起；百炼侧保留 D22 的说话人分离、听感报告与复听能力 | 用户 12-24 拍板：希望本地工具跨 Windows/Mac、不依赖本机环境、直接进安装包免费给用户用，并授权做完合回本地 main、更新 E2E 并一起测；模型分发按推荐「打包前脚本校验入 resources/、内嵌安装包而不提交 228MB 二进制进 Git」 | `local-sherpa-asr.ts`、`EchoSettings.tsx`、`storage.ts`、`ingest.ts`、`ipc/echo.ts`、`electron-builder.yml`、`electron.vite.config.ts`、`scripts/prepare-local-asr.cjs` |
| D25 | 12-29 | **录音独立标签页暂时从侧导撤下（主人 12-29 拍板「录音标签页直接不要了吧，后续看需要再加」）**：侧导不再挂「录音 / 配置」色块 tab 与 `materials` 页面挂载，`EchoMaterialsPanel` 组件文件、素材引擎与存储全部保留未删；挂载已有录音仍走输入框 `⊕`（仅挂载，不含上传/录音/文字导入项）与右侧栏「录音与引用」列表；导入录音改为左栏主菜单首行「导入录音」（含收起左栏时的紧凑导入钮）+ 侧栏导入项下方 `recentImportIds` 临时进度区（转写进度 → 「去聊聊 ›」挂载并隐藏 / 失败提示，`dismissRecentImport` 只隐藏提示不删素材），拖拽 `ingestPaths` 同样只记 `recentImportIds` 不跳页；右侧栏「录音与引用」分组 `＋` 直接调 `importAudioFromSidebar` | 后续恢复独立录音页只需在 `Echo.tsx` 重新挂回组件与菜单项；`EchoOnboardingModal` 继续直接调 `pickAudio()` 自显进度不受影响 | `src/pages/Echo.tsx`、`src/components/echo/team/EchoTeamSidebar.tsx`、`src/store/echo.ts`、`EchoTeamRoomMain.tsx`、`EchoSidePanel.tsx` |
| D34（已锁定） | 12-27 | **ASR 收敛为本地离线 + 阿里云百炼两种，删除 openai-compatible 与 volcengine 旧分支；录音拥有独立页签、独立目录与按次解析记录**：左侧一级页签「素材」改名「录音」（内部子页签「录音库 / 解析记录」），展示技术中文标签与模型、说话人标签、原声播放（展开时经 IPC 读取原声生成同源 Blob URL，原生时长与进度拖动）、声学洞察、解析状态、主/次分区标签与「打开原文件位置」「用百炼重新解析 / 用本地离线重跑」；解析流水持久化在素材 parseRuns 与 recordings/<id>/runs.json，重启后可用已存原声重跑 | 旧设置的 asrProvider 若是已删除值，读取时归一化回 local；切换单条录音重跑引擎只影响该任务，不篡改全局 asrProvider；retry 重置 agentEventAt 使重跑结果能重新触发主助理研判 | src/types/echo.ts、asr.ts、ingest.ts、recording-store.ts、electron/ipc/echo.ts、EchoMaterialsPanel.tsx、EchoSettings.tsx |
| D35（已锁定） | 12-28 | **语音复听与转写通道解耦 + `search_echo` 升级为 Echo 域统一检索入口（落实 D22 单 Key、兼容 D24 本地转写）**：① `listen_audio_segment` 不再按 `asrProvider` 拦截，只要已保存百炼 Key 即可调用（本地离线转写与 Omni 复听并存），无 Key 时降级说明并引导配置 Key、先用 `get_transcript`；② `search_echo` 检索标题/摘要 + 逐字稿正文（带 start_sec/end_sec 与说话人片段）+ 声学洞察（标注听感非原话）+ 事件卡（todos/topics 结论）+ 长期待办 todos.json，至少命中一个关键词、按命中关键词数优先再按 createdAt 倒序，返回 recording_id/material_id 与接力提示；③ `search_parlor_context` 继续只检索学习库 5 域白名单并排除 `点亮灯火/` | **为什么（排除 `点亮灯火/` 是否因为录音主动触发事件）**：录音就绪主动事件只是触发入口；`search_parlor_context` 排除 `点亮灯火/` 的根本原因是该目录同时存放 Agent 自己的记忆（`agents/*/memory`）、产物（`artifacts/`）、事件卡和整理草稿，混进学习库检索会产生「自我污染/回声引用」（把自己刚写的结论当外部资料引用回去，也正是 `assertAllowedLibraryRead` 拒绝读 `点亮灯火/` 的原因），正路是补强 Echo 专属检索通道 `search_echo`。**非目标**：不改 5 域白名单与 `assertAllowedLibraryRead`；不新增说话人真名映射表（另立任务）；不在工具内自动联网搜索。**回退代价**：仅工具层检索与 Key 校验逻辑调整，无磁盘 schema 迁移，回退代码即恢复，已落盘录音/逐字稿/洞察不受影响（停用工具仍由 `disabledTools` 生效） | tools.ts、team/mcp/tools-defs.ts、tool-defs.ts、team-instructions.ts、team-engine.ts |
| D43（已锁定，2026-12-31 老板拍板，覆盖冲突旧表述） | 12-31 | **录音概要、原始 ASR 落盘与音色报告防 400**：① `buildSummary` 输入改为带 speaker 标签的行（`说话人N：文本`），prompt 不再写「不限制字数」等僵硬话术（自然约 100–200 字场景与主题概要感）；LLM 概要失败绝不静默吞错——素材照常 `ready` 并保留原文兜底概要，同时把错误信息写入 `material.summaryError`，成功时清除；② 百炼结果下载后原始 JSON 原样落盘 `recordings/<id>/asr-raw.json`，`TranscriptSegment` 保留可选 `words`（`beginTime`/`endTime` 为毫秒 ms）与 `sentenceId`（由 `sentence_id` 转字符串，`cleanSegments` 与分片合并均保留）；③ 轻量概要模型识别修复 `k3.2-flash` 等无前缀 K3 别名落入 `temperature:0.2` 分支的问题（统一走 `isKimiK3Family`，K3 系固定 `temperature=1` 并发 `reasoning_effort`）；④ 声学洞察 `buildInsightsPrompt` 默认**不再拼入逐字原句**（只传音频 + 说话人统计时长/句数辅助对齐），触发 HTTP 400 时自动做一次纯音频精简 prompt 重试，再失败落 `audioInsightsError` | 概览与事件卡双粒度：ingest 概览只做场景/主题简述，深层话题/待办/引文由主助理 `save_event_card` 产出；不自动为历史录音全量重跑 | `kimi.ts`、`ingest.ts`、`asr.ts`、`asr-dashscope.ts`、`audio-insights.ts`、`ipc/echo.ts` |
| D44（已锁定） | 12-31 | **百炼 `qwen-audio-3.1-asr-flash-filetrans` ASR 参数按官方文档查证接入，绝不传 `language`**：官方 HTTP API 文档确认该模型 `/services/audio/asr/transcription` 接口支持 `input.file_urls`、`input.context`（上下文增强数组，`role` + `content[{type:'input_text',text}]`，单条文本上限 400 字符）、`parameters.diarization_enabled`、`parameters.speaker_count`（文档 2–100，现行设置 UI 维持 2–20 逻辑）、`parameters.vocabulary_id`（预编译热词词表 ID）、`parameters.vocabulary`（即时热词 map）、`parameters.language_hints` 等；**无 `language` 参数**，老板明确不加语种参数（`language_hints` 也不传）。`submitDashScopeAsrTask` / `transcribeDashScopeFile` 新增 `extraInput` 参数（`extraParameters` 进 `parameters`，`extraInput` 进 `input` 且不覆盖 `file_urls`）；`EchoSettings` 新增可选 `asrVocabularyId`、`asrContextText` 并在设置页 `echo-scan-settings` 内提供输入框（独立走 `echoSettingsSave`） | 参数证据 URL：`https://help.aliyun.com/zh/model-studio/qwen-audio-asr-filetrans-http-api` 与 `https://help.aliyun.com/zh/model-studio/improve-asr-accuracy`（Qwen-Audio-ASR-Filetrans Tab 示例明确 `model=qwen-audio-3.1-asr-flash-filetrans` + `input.context`）。新参数只影响下一次转写，老录音复用 `transcript.json` 重跑解析无需重跑 ASR | `asr-dashscope.ts`、`ipc/echo.ts`、`src/types/echo.ts`、`EchoSettings.tsx` |
