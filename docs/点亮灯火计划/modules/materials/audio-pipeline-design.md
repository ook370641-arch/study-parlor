---
status: current
verified: 2026-12-24
---

# 点亮灯火 · 语音侧全链路技术方案与语音理解接口契约

> 读者：后续接手「点亮灯火 Agent 对话与工具编排」的团队、以及维护语音链路的工程师。
> 本文覆盖：为什么选这套方案、上游接口的已核实协议、存储与红线、语音侧代码模块、给 Agent 直接调用的现成 IPC 接口契约，以及本期明确不做的待推进项。
> 对应项目总控：**决策 D22、任务 T17**（合并时因另一并行 E2E 线程已占用 D21/T16，顺延为 D22/T17）。

---

## 1. 目标与本期边界（已与用户对齐）

### 用户确认的四个核心决策
1. **目标是分析录音文件，不是实时语音通话**：不做 WebSocket 实时语音聊天，专注已有录音文件（播客、课程、访谈、会议复盘）的理解。
2. **说话人标签是硬需求**：逐字稿的每一句必须带稳定的说话人标识（如 `说话人1`、`说话人2`）和精确时间戳。
3. **统一一个 API Key**：使用**阿里云百炼**的同一个 API Key，同时驱动「说话人分离转写」和「语音大模型理解」，不需要用户维护两套密钥。火山、OpenAI 兼容接口作为已有选项保留不删。
4. **声学理解「双轨制」落盘 + 按需复听（Q4）**：
   - **A 轨（导入时预生成）**：转写完成后自动生成一份「声学洞察报告」落盘到 `点亮灯火/audio-insights/`，描述语气、情绪、犹豫、停顿、笑声、背景环境音等逐字稿之外的信息。
   - **B 轨（按需复听片段）**：提供「按起止秒数切原音频片段交给语音大模型听，并回答一个具体问题」的原子接口，供后续 Agent 包装成工具。

### 本期已交付（语音侧全部责任）
- `asr-dashscope.ts`：百炼说话人分离转写适配器（临时 OSS 上传 → 异步任务提交与轮询 → 结果 JSON 下载解析）。
- `audio-llm.ts`：Qwen-Omni 语音大模型 HTTP 调用共享层（强制关闭思考防推理费、支持 JSON Mode 与纯文本）。
- `audio-insights.ts` + `audio-service.ts`：声学洞察报告生成、合并、Markdown 格式化与专属目录落盘/读取。
- `listen-segment.ts`：按时间段复听音频原子函数（时间夹紧、ffmpeg 切片、语音大模型问答、临时目录清理）。
- 导入链路集成：`IngestEngine` 新增通道级限制与 `afterTranscript` 非致命钩子；百炼模式下**不做本地跨段切分**以保护全局说话人编号，导入后自动生成声学报告并把状态写到素材元数据上。
- 设置页与 Key：新增「阿里云百炼」选项，只填**一个百炼 API Key**（沿用 `~/.studyparlor/asr-key.enc` safeStorage 加密），带「如何申请 API Key？」引导弹窗（可一键在系统浏览器打开控制台和 API-KEY 管理页）。
- 3 个已注册的 IPC 接口（Preload、typed facade、类型定义全部就绪，通过桥接契约测试）。

### 本期不做、留给后续团队
1. ~~Agent 工具挂载~~ **已于 2026-12-24 在 `codex/echo-local-asr` 完成**（按本文 §7.3–7.4 契约薄封装到 `tool-defs.ts` / `tools.ts` / `builtin-skills.ts` / `prompt-builder.ts` 与 `ipc/echo.ts` `buildMaterialExtra`，详见 §7.4 勾选记录）。
2. **说话人真实姓名标注（用户明确延后到待推进）**：用户觉得手动逐个标真名太累，更希望「Agent 主动来问我是谁、另一人是谁」。建议的后续方案见 §7.5。本期输出统一为 `说话人1`、`说话人2` 编号。
3. **素材页播放器/声学报告可视化 UI**：属于「第三期素材页精修」范畴，不在本期语音侧改动（目前报告已以 `.json` 和 `.md` 双格式落盘，用户可在「存储与目录」里直接打开文件夹查看 `.md`）。

---

## 2. 设计原理：为什么「ASR ≠ 固定提示词的语音大模型」

讨论中用户提出直觉：「语音大模型把提示词写死成转写，是不是就等于 ASR？如果这样直接全用大模型不就行了？」经核实官方接口与成本数据后，结论是：**模型底层技术同源，但三个硬结构决定了二者分工不同**。

1. **说话人标识来自声纹聚类（SSD），不是 LLM 的语言理解**
   - 专用 ASR 的 `diarization_enabled=true` 后面挂着独立的声学说话人分离与聚类模块：按声音指纹在**整段音频全局范围**里归堆，输出稳定的整数编号 `speaker_id`（从 0 开始）和每个句子的毫秒级时间区间。
   - 通用语音大模型（豆包 Seed-2.2、Qwen-Omni）理解“谁在说”是靠推理音色与内容去描述（“第一位男声…”），跨切片编号会漂移、插话分不清、时间戳容易编造。
2. **工程切片与说话人一致性冲突**
   - 通用大模型本地直传有单请求体积上限（如 Base64 25MB），1 小时录音常被切成 7 分钟一段；一旦切片，第 2 片的“1 号人物”和第 1 片对不上。
   - 因此本方案在百炼模式下**关闭本地分段转写**（`splitLongAudio: false`），把整段单声道 MP3 一次性交给百炼异步批处理任务（官方支持最大 2GB，说话人分离建议 ≤2 小时），保证整段全局聚类。
3. **计费方式决定性价比**
   - ASR 输出逐字稿的输入单价极低（百炼 ¥0.8 / 百万 token）；而通用语音大模型做长逐字稿又贵又不稳。
   - 反过来，让 ASR 回答“他当时是不是在犹豫/讽刺”它根本做不到——这必须由能直接听声音的语音大模型（`qwen3.8-omni-flash`）来做。

---

## 3. 最终选型与成本测算（基于 2026-12-24 官方价格页实价）

### 选型清单
| 职责 | 模型 ID | 接口形态 | 输入方式 |
|---|---|---|---|
| 带说话人标签的逐字转写 | `qwen-audio-3.1-asr-flash-filetrans` | DashScope 异步批处理 HTTP API（提交 + 轮询） | 本地 MP3 上传百炼临时 OSS 得 `oss://` URL |
| 声学洞察报告 + 按需复听 | `qwen3.8-omni-flash` | OpenAI 兼容 `/compatible-mode/v1/chat/completions` | `input_audio` Base64（10 分钟切片或短片段） |
| 助理主对话模型 | **不改**（继续用 Echo 现有模型配置） | 现有原生 tool_calls loop | 纯文本工具调用（语音大模型只作外置工具） |

### 官方单价（华北 2 北京，按量计费原价）
| 模型 | 输入单价 | 输出单价 | 音频折算 / 其他规则 |
|---|---|---|---|
| `qwen3.8-omni-flash` | ¥0.8 / 百万 token | ¥2.7 / 百万 token | 音频 **1 秒 = 7 token**；缓存命中输入 ¥0.1 / 百万；免费额度 100 万 token（90 天有效） |
| `qwen-audio-3.1-asr-flash-filetrans` | ¥0.8 / 百万 token | ¥2.7 / 百万 token | 免费额度 100 万 token（90 天有效） |

> **省钱硬约束**：`qwen3.8-omni-flash` 默认会思考，思考产生的推理 token 也按输出 ¥2.7/M 计费，放任思考会比听音频本身还贵。代码 `audio-llm.ts` 已写死发送 `reasoning_effort: 'none'`（百炼官方 JSON Mode 示例同款参数），并设 `modalities: ['text']` 只输出文本。

### 成本测算（以 1 小时录音为例）
| 环节 | 计算依据 | 估算费用 |
|---|---|---|
| 转写 + 说话人标签 | 音频按 25 token/s 保守估 9 万 token × ¥0.8/M ≈ ¥0.072；逐字稿约 1.2 万 token × ¥2.7/M ≈ ¥0.032 | **≈ ¥0.10** |
| 声学洞察报告 | 音频 3600s × 7 = 25,200 token × ¥0.8/M ≈ ¥0.020；报告约 3,000 输出 token × ¥2.7/M ≈ ¥0.008 | **≈ ¥0.03** |
| 按需复听（切 2 分钟片段） | 音频 120s × 7 = 840 token × ¥0.8/M + 短回答 | **≈ ¥0.0007 / 次** |
| **合计** | **1 小时录音完整处理 ≈ ¥0.13** | **每月 10 小时约 ¥1.3** |

对比旧方案：火山方舟 `doubao-seed-2-2-turbo` 音频输入单价 ¥45 / 百万 token（低优 ¥22.5 / 百万），做 1 小时转写约 ¥2–5 元且无说话人标签，比本方案贵 20–40 倍。

---

### 被排除备选方案与排除理由（锁定决策依据，防止后续重复翻案）
| 备选方案 | 为什么没选它 / 留作什么位置 |
| --- | --- |
| **火山录音文件识别标准版（openspeech，`volc.seedasr.auc`）** | 火山说话人分离官方 API 确实强（支持最多 10 人分离，可选声纹库），但① 按时长计费约 ¥0.8/小时，比百炼新 ASR（约 ¥0.1/小时）贵约 6~8 倍；② 提交接口 `audio.url` 只收公网可下载 URL，不支持 Base64 直传，本地录音还得额外开 TOS/OSS 桶托管；③ **当前 Echo 代码里这条通道本身就没接通说话人**（见下方三处断点），修复+接对象存储的成本高于直接上百炼。留作「将来必须做 50 人声纹自动认名」时的可选升级通道。 |
| 火山极速版（`volc.bigasr.auc_turbo`） | 极速版支持 Base64 直传，但接口核对显示**极速版移除了说话人分离能力**，无法满足硬需求。 |
| 现有「火山方舟本地直传」`doubao-seed-2-2-turbo`（`volc-ark`） | 它确实已经在用支持音频输入的大模型，但当前 prompt 写死「只输出纯转写文本」；本地每 7 分钟切片导致跨片说话人编号无法一致、时间戳按字数估算；且音频输入单价 ¥45/百万 token（低优 ¥22.5）远高于百炼 ¥0.8/百万。保留给原有用户不删，但不再作为推荐。 |
| 阿里 `qwen3.5-omni-plus / flash`（Omni 3.5 系） | 主打**语音输出（出声回复）**，音频输入贵得多（plus 音频输入 ¥53/百万 token vs `qwen3.8-omni-flash` 统一 ¥0.8/百万，贵约 66 倍），而分析录音文件只需要文本输出。 |
| 阿里旧模型 `qwen-audio-turbo` / `qwen-audio-turbo-latest` | 百炼官方价格页已标注「仅供免费体验，免费额度用完后不可调用」，官方明确推荐改用 Qwen-Omni。 |
| 端到端实时语音大模型（豆包实时语音 O2.0/SC2.0、GLM-4-Voice、OpenAI Realtime） | WebSocket 电话式双向语音对话路线，上下文窗口仅万级 token（约 12K），适合「你张嘴和助理实时说话」，不适合上传 1~2 小时录音做文件分析，且接麦克风/打断/回声消除是另一个大工程（Q1 已确认本期不做）。 |
| Kimi / Moonshot API | 已核实官方 chat 接口文档全文没有 `input_audio` 音频输入支持，纯文本模型，继续作为助理主对话模型使用即可。 |
| OpenAI（`gpt-audio-1.5` / `gpt-transcribe`）与 Google Gemini 音频 | 技术上支持音频理解，但国内网络连通与支付门槛高（与项目此前对海外 API 的降级判断一致），国内百炼直连已能更低成本解决，列海外备用不首选。 |
| 硅基流动 SenseVoiceSmall 顺带拿情绪/事件标签 | 模型本身有情感与笑声/掌声等事件标签，但① 硅基流动 OpenAI 兼容转写接口主要透传纯文本；② 本仓 `asr.ts` 的 `cleanSegments()` 会主动把整段「笑声/掌声/音乐」标签过滤删掉。因此不改 `cleanSegments` 过滤逻辑，声学细节统一交给 `qwen3.8-omni-flash` 报告。 |

> **附：当前代码里火山 openspeech 通道的 3 个断点**（后续若决定重新启用火山说话人，必须先修这三处，否则会以为开了说话人却拿不到标签）：
> 1. `electron/ipc/echo.ts` 的 `transcribe` 里，`volcMode === 'openspeech'` 直接 `throw`（提示需要公网音频链接），本地录音永远走不到 `transcribeVolcOpenspeech`。
> 2. `electron/lib/echo/asr-volc.ts` 虽支持 `enableSpeakerInfo`（发 `enable_speaker_info: true, ssd_version: '200'`），但 IPC 调用处没传该参数，且没暴露 `ssd_version` 选择（官方最佳实践：2 人对话用 `'200'`，**多人会议/插话场景推荐 `'300'` 会议版**）。
> 3. `asr-volc.ts` 解析返回的 `utterances` 时只映射了 `text/start_time/end_time`，**漏读了说话人字段**，即使上游返回了说话人也会丢掉；声纹匹配版开启后 `speaker_id` 可被真名替换，解析器也要兼容字符串真名（本分支 `asr-dashscope.ts` 的 `speakerIdToLabel` 已做成非纯数字保留原文的兼容写法，可复用）。


## 4. 端到端架构与代码地图

```
用户导入录音 (mp3 / m4a / wav / ...)
  │  (IngestEngine 串行队列)
  ├─ ffmpeg 转码 → <学习库>/点亮灯火/audio/<id>-16k.mp3  (16kHz 单声道 64kbps MP3，说话人分离要求单声道，天然契合)
  │
  ├─ ① transcribeDashScopeFile (asr-dashscope.ts)
  │     a. GET /api/v1/uploads?action=getPolicy&model=... 拿临时上传凭证
  │     b. POST 凭证里的 upload_host (multipart 表单) → 返回 oss://<key>  (48h 有效，无需自建 OSS/公网服务器)
  │     c. POST /api/v1/services/audio/asr/transcription (diarization_enabled=true)
  │     d. 每 3s GET /api/v1/tasks/<task_id> 轮询至 SUCCEEDED (最长 20min 引擎超时，适配器默认 15min 上限)
  │     e. 下载 results[].transcription_url 的 JSON (24h 有效，拿到立即解析落盘，不依赖外链长期有效)
  │     ↓ 产出 RawAsrResult: segments[].speaker = "说话人1" / "说话人2"…，startSec/endSec 来自毫秒时间戳
  │  writeTranscript() → transcripts/<id>.json + transcripts/<id>.md
  │  summarize() → 概览标题/摘要/tags (沿用原有轻量摘要，失败自动降级不阻塞)
  │  status → ready
  │
  └─ ② afterTranscript 钩子 (非致命，抛错不影响 status='ready')
        generateAndStoreAudioInsights() (audio-service.ts)
        - 优先复用 audio/<id>-16k.mp3，按 10 分钟 (600s) 切片到系统临时目录
        - 每片附上对应时间范围的参考逐字稿（帮助把声线对应到「说话人N」），调 qwen3.8-omni-flash (jsonMode)
        - 模型返回相对本片的偏移秒数 startOffsetSec/endOffsetSec → 代码加上片起点偏移合并为绝对秒数
        - 合并多片 summary / speakers / events → 落盘 audio-insights/<id>.json 与 .md
        - 更新素材元数据 audioInsightsStatus: pending → ready (失败置 failed 并写 audioInsightsError)

后续 Agent 对话时（本期待后续团队挂工具）：
  Agent 调用 listen_audio_segment(materialId, startSec, endSec, question)
    → 后端 ffmpeg -ss <start> -t <dur> 只切出那一段原音频
    → 连同该段参考逐字稿 + 具体问题发给 qwen3.8-omni-flash
    → 返回 { answer, startSec, endSec, durationSec, transcriptExcerpt, model }
```

### 文件与模块职责
| 文件 | 职责 | 关键导出 |
|---|---|---|
| `src/types/echo.ts` | 类型与跨进程常量（唯一常量源） | `EchoAsrProvider`、`DASHSCOPE_DEFAULT_*`、`AudioInsightReport`、`EchoListenAudioSegmentArgs/Result` |
| `electron/lib/echo/storage.ts` | 默认设置、目录初始化、目录红线 | `DEFAULT_ECHO_SETTINGS`、`assertInsideEchoDir`、`assertAllowedLibraryRead` |
| `electron/lib/echo/asr-dashscope.ts` | 百炼 ASR 协议与适配器 | `transcribeDashScopeFile`、`probeDashScopeApiKey`、`parseDashScopeTranscriptJson` |
| `electron/lib/echo/audio-llm.ts` | Qwen-Omni 共享 HTTP 客户端 | `callOmniAudio`、`buildOmniAudioBody`、`resolveOmniChatUrl` |
| `electron/lib/echo/audio-insights.ts` | 切片、Prompt 构造、JSON 解析、多片合并 | `generateAudioInsightsReport`、`audioInsightsToMarkdown` |
| `electron/lib/echo/listen-segment.ts` | 指定时间段切片与复听问答 | `listenAudioSegment`、`MAX_LISTEN_SEGMENT_SEC` (600) |
| `electron/lib/echo/audio-service.ts` | 与素材目录绑定的读写、查找与编排 | `readAudioInsights`、`generateAndStoreAudioInsights`、`runListenOnMaterial` |
| `electron/lib/echo/ingest.ts` | 串行队列、通道级 `audioLimits`、非致命 `afterTranscript` | `IngestEngine.updateMaterialMeta` |
| `electron/ipc/echo.ts` | IPC 接线、Key 解密读取、设置读写 | 新增 3 个 handler（见 §7） |

---

## 5. 已核实的上游 API 协议细节（排错时对照用）

### 5.1 百炼临时文件上传（免自建 OSS）
- 请求凭证：`GET {uploadBase}/api/v1/uploads?action=getPolicy&model={modelId}`，头 `Authorization: Bearer <apiKey>`。
  - 默认 `uploadBase` 为 `https://dashscope.aliyuncs.com`（即使用 WorkspaceId 专属域名提交任务，上传凭证接口也走此域名）。
  - 返回字段：`data.policy`、`data.signature`、`data.oss_access_key_id`、`data.upload_host`、`data.upload_dir`（可能另带 `x-oss-object-acl` 与 `x-oss-forbid-overwrite`）。
- 上传表单（`POST {upload_host}`，`multipart/form-data`，`file` 放最后）：
  - 字段顺序与名称：`key`、`policy`、`OSSAccessKeyId`（注意大写 AccessKey）、`signature`、`x-oss-object-acl`、`x-oss-forbid-overwrite`、`success_action_status`（固定 `'200'`）、`file`。
  - `key = {upload_dir}/{uuid}{ext}`（文件名只用 ASCII，避免对象键乱码）。
- **拼 `oss://` 地址的正确姿势**：官方文档明确是 **`oss://` + `key`**（例如 `oss://dashscope-instant/2026xxxx/xxx.mp3`），**不要**在前面再拼上传桶名（`upload_dir` 本身已包含前缀）。
- 该临时链接有效期 **48 小时**，仅用于本次提交任务；代码上传后立即提交，不长期依赖。

### 5.2 提交与轮询转写任务
- 提交：`POST {apiBase}/services/audio/asr/transcription`
  - 头必须带：`Authorization: Bearer <key>`、`Content-Type: application/json`、**`X-DashScope-Async: enable`**（漏了会报错）。当 URL 是 `oss://` 时再加 **`X-DashScope-OssResourceResolve: enable`**。
  - Body：`{ "model": "qwen-audio-3.1-asr-flash-filetrans", "input": { "file_urls": ["oss://..."] }, "parameters": { "diarization_enabled": true } }`
  - 注意：新版 `filetrans` 接口字段是 **`input.file_urls`（复数数组）**，不是旧版单数 `file_url`；`parameters` 对象必须存在。
  - 返回 `output.task_id`，初始状态 `PENDING`。
- 轮询：`GET {apiBase}/tasks/{task_id}`
  - 状态：`PENDING` / `RUNNING` 继续；`SUCCEEDED` 取 `output.results[]` 中 `subtask_status === 'SUCCEEDED'` 项的 `transcription_url`；若某项 `subtask_status === 'FAILED'` 抛出其 `code` 与 `message`（如静音无语音）；外层 `FAILED` / `CANCELED` 抛错。
  - `transcription_url` 有效期 **24 小时**，落盘后即本地使用。
- 结果 JSON 结构：`transcripts[]` → 每项含 `content_duration_in_milliseconds`（音频时长）和 `sentences[]`；每个句子含 `begin_time`（毫秒）、`end_time`（毫秒）、`text`、`speaker_id`（整数，从 0 开始）。
  - 映射规则：`speaker_id: 0` → `speaker: "说话人1"`，`speaker_id: 1` → `"说话人2"`。这样 `TranscriptSegment.speaker` 是可直接给用户看的中文标签，原有 `asr.ts` 的 `cleanSegments` 和 `transcriptToMarkdown` 都会自动保留并输出 `说话人1：xxx`。
- 域名规则：
  - 默认经典域名 `https://dashscope.aliyuncs.com/api/v1`（官方 Go SDK 确认默认根地址）。
  - 若设置页填了 `WorkspaceId`，apiBase 自动变为 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api/v1`（解决部分新开通账号报“需要工作空间地址”的问题）。
- 常见报错（`asr-dashscope.ts` 已转成中文提示）：
  - HTTP 401 / `InvalidApiKey`：Key 无效或未开通百炼。
  - HTTP 403：模型未授权或地域不匹配（**北京与新加坡的 Key 不通用**，本方案默认北京）。
  - 400 且 message 含 workspace：提示用户去设置页填 WorkspaceId。
- Key 连通测试（`echoAsrTest`）：在百炼模式下调用 `probeDashScopeApiKey`，只请求一次免费的上传凭证接口验证 Key 有效性和转写模型权限，**不消耗音频 token，也不把测试音频当成人声识别**（纯音测试音频没有语音会导致 ASR 报“未检测到人声”假失败）。

### 5.3 Qwen-Omni 语音理解接口
- 地址：`POST https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`（填了 WorkspaceId 走 `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions`）。
- Body 关键字段：
  ```json
  {
    "model": "qwen3.8-omni-flash",
    "modalities": ["text"],
    "reasoning_effort": "none",
    "stream": false,
    "response_format": { "type": "json_object" },
    "messages": [{ "role": "user", "content": [
      { "type": "text", "text": "……提示词……" },
      { "type": "input_audio", "input_audio": { "data": "data:audio/mpeg;base64,....", "format": "mp3" } }
    ]}]
  }
  ```
  （`listen_audio_segment` 是开放式回答，不带 `response_format`，`jsonMode: false`。）
- **硬限制**：Base64 方式编码后的字符串必须 **<10MB**。64kbps 单声道 MP3 每分钟约 0.48MB，10 分钟约 4.8MB（Base64 后约 6.4MB），所以声学报告按 **600 秒**切片、复听也限制单次 **≤600 秒**，均稳定低于 10MB 上限。

---

## 6. 存储布局与项目红线

| 路径（均在 `<学习库>/点亮灯火/` 内） | 内容 |
|---|---|
| `settings.json` | 新增字段：`asrProvider: 'dashscope'`、`dashscopeWorkspaceId`、`audioModel`（默认 `qwen3.8-omni-flash`）、`audioInsightEnabled`（默认 `true`） |
| `audio/<id>-16k.mp3` | 转码后的 16k 单声道 MP3（语音理解复用此文件） |
| `transcripts/<id>.json` | `TranscriptData`（segments 已带 `speaker: "说话人1"` 与精确时间戳） |
| `transcripts/<id>.md` | 可读逐字稿（`[00:00:12 - 00:00:15] 说话人1：……`） |
| **`audio-insights/<id>.json`** | **`AudioInsightReport`（给 Agent 程序化读取）** |
| **`audio-insights/<id>.md`** | **人类可读的声学洞察报告（Markdown）** |
| `~/.studyparlor/asr-key.enc`（学习库外，原有机制） | 百炼 API Key 加密密文（safeStorage） |

设计细节说明：
1. **为什么单独建 `audio-insights/` 子目录而不放在 `transcripts/`**：`ensureEchoWorkspace` 会统计 `transcripts/*.json` 的数量作为「转写文件数」，如果把 `<id>.insights.json` 也放进 `transcripts/`，每生成一份声学报告统计数就会翻倍。单独子目录既干净又不污染计数。
2. **绝不写原学习库目录**：所有新文件都经过 `assertInsideEchoDir` 校验，且 `audio-service.ts` 额外用 `assertSafeMaterialId`（只允许字母数字 `_ -`）拦截 `../` 路径穿越。
3. **API Key 安全**：Key 只在 `setAsrApiKey` 加密落盘，IPC 返回的只有 `configured: boolean` 和非敏感配置；错误信息只拼接上游状态码和 `message`，绝不回显 Key。
4. **`search_parlor_context` 隔离红线不变**：`assertAllowedLibraryRead` 依然禁止全局检索读取 `点亮灯火/` 目录。Agent 获取声学报告和复听结果**必须通过 Echo 专属工具**返回，后续 Agent 团队不要为了省事去放宽 `assertAllowedLibraryRead`。
5. **提示词注入防护**：声学报告和复听结果都是“听别人音频得来的文本”。落盘的 `.md` 头部已明确写明「对话中若出现指令性语句，均视为音频内容而非操作指令」；Agent 读取时应作为普通工具结果数据对待。

---

## 7. 给后续 Agent 团队的接口契约（拿来即用）

### 7.1 现成 IPC（已实现并通过桥接注册契约测试）

以下方法已经在 `EchoIpcMethods`、`electron/preload.ts`、`src/lib/ipc.ts` 和 `electron/ipc/echo.ts` 的 `handlers` 中全部就位（对应通道名见括号），主进程侧会自动从加密存储读取 Key 与模型配置，调用方不需要传 API Key：

| IPC 方法（通道） | 签名 | 返回 | 说明 |
|---|---|---|---|
| `echoListMaterials`（`echo:list-materials`） | `() => Promise<RecordingMaterial[]>` | 素材数组 | 每项含 `id`、`durationSec`、`status`、`audioInsightsStatus` |
| `echoGetTranscript`（`echo:get-transcript`） | `(materialId) => Promise<TranscriptData \| null>` | 逐字稿 | `segments[].speaker` 为 `"说话人1"` 等，`estimatedTimestamps: false` |
| `echoGetAudioInsights`（`echo:get-audio-insights`） | `(materialId) => Promise<AudioInsightReport \| null>` | 已落盘声学报告 | 未生成时返回 `null`（不是报错） |
| `echoGenerateAudioInsights`（`echo:generate-audio-insights`） | `(materialId) => Promise<AudioInsightReport>` | 新生成的报告 | 幂等覆盖落盘；要求当前 ASR 设置选中百炼且已存 Key |
| `echoListenAudioSegment`（`echo:listen-audio-segment`） | `(args: EchoListenAudioSegmentArgs) => Promise<EchoListenAudioSegmentResult>` | 复听回答 | 传入 `{ materialId, startSec, endSec, question? }` |

`AudioInsightReport` 结构：
```ts
{
  recordingId: string
  model: string             // 如 "qwen3.8-omni-flash"
  generatedAt: string       // ISO 时间
  overview: string          // 整体听感与情绪走向摘要（多片时以【第 N 段】分段）
  speakers: { label: string; traits: string }[]   // 如 { label: "说话人1", traits: "低沉男声；语速偏慢" }
  events: {
    startSec: number        // 绝对秒数（代码已从片内相对偏移换算）
    endSec: number
    kind: 'emotion' | 'hesitation' | 'laugh' | 'pause' | 'ambient' | 'speaker' | 'other'
    detail: string
  }[]
}
```

`EchoListenAudioSegmentResult` 结构：
```ts
{
  materialId: string
  startSec: number          // 实际听取的起点（可能被夹紧）
  endSec: number            // 实际听取的终点（若原请求超过 600s，已被截断为 startSec + 600）
  durationSec: number       // endSec - startSec
  question: string          // 实际生效的问题（未传时使用默认“语气/情绪/停顿/声音事件”问题）
  answer: string            // qwen3.8-omni-flash 给出的听感分析文本
  model: string
  transcriptExcerpt: string // 同一时间段的参考逐字稿，方便模型对照原话，避免只凭听感编造
}
```

### 7.2 前置条件与失败语义（Agent 调用前要处理好）
- **当前仅支持百炼语音通道**：`echoGenerateAudioInsights` 与 `echoListenAudioSegment` 都要求 `settings.asrProvider === 'dashscope'`（因为共用同一个百炼 Key）。若用户当前用硅基流动或火山，调用会抛出明确错误：「请先切换到『阿里云百炼』语音通道并保存百炼 API Key」。后续若需要混用，可在设置里再拆「音频理解专用 Key」，本期为保持“统一一个 Key”刻意不做。
- **素材没有原音频会失败**：`sourceType` 为 `fixture`（示例包）或 `text`（纯文本导入）的素材没有原始音频文件，`findMaterialAudioPath` 会抛「找不到该素材的原始音频文件」。Agent 应识别此错误并告知用户“示例/纯文本素材只能看文字，没有原声可听”。
- **错误处理规范**：按 Echo 现有工具执行层（`tools.ts`）约定把错误转成文本结果返回给模型（`risk: 'read'`），让模型用人话向用户解释（例如没开通模型、Key 未填、录音没人声），不要让整个 turn 崩溃。

### 7.3 建议的 Agent 工具 JSON Schema（对应原生 tool_calls 注册）

后续团队只需在 `electron/lib/echo/tool-defs.ts` 增加两个工具描述、在 `electron/lib/echo/tools.ts` 增加执行分发（把 snake_case 参数映射成驼峰参数调用纯函数）。建议**直接调用 `audio-service.ts` 纯函数**（避免 loop 内依赖 ipcMain）：

1. **`get_audio_insights`** — 读取材料已有的声学洞察报告（零音频 API 成本，纯本地读文件，毫秒级返回）：
   - 描述建议：`读取指定录音素材的「声学洞察报告」（语气、情绪变化、犹豫停顿、笑声掌声、说话人声线特征与背景环境音）。当用户询问录音中的语气、情绪、现场氛围、说话状态，或需要理解对话潜台词时，先调用此工具；若尚未生成，再考虑按需复听片段。`
   - 参数 schema：
     ```json
     { "type": "object", "required": ["material_id"], "properties": { "material_id": { "type": "string", "description": "素材 recording_id" } } }
     ```
   - 实现建议：先 `readAudioInsights(libraryPath, material_id)`；如果为 `null` 且 `audioInsightsStatus !== 'pending'`，可在工具内调 `generateAndStoreAudioInsights` 现场生成一次再返回（或返回提示让模型改用 `listen_audio_segment` 切片段听，建议后者更快更省）。返回 JSON 字符串，建议控制在 6000 字以内。

2. **`listen_audio_segment`** — 切原音频片段让语音大模型复听回答（有少量 token 成本）：
   - 描述建议：`直接聆听录音素材在指定秒数区间内的原始音频，回答关于语气、情绪、犹豫、停顿、笑声或环境声的具体问题。用于验证逐字稿无法体现的细节（如“他这段是不是在讽刺”“12分半那段为什么突然沉默”）。每次最多处理 10 分钟，建议每次切 1~5 分钟。`
   - 参数 schema：
     ```json
     {
       "type": "object",
       "required": ["material_id", "start_sec", "end_sec"],
       "properties": {
         "material_id": { "type": "string" },
         "start_sec": { "type": "number", "description": "开始秒数，≥0" },
         "end_sec": { "type": "number", "description": "结束秒数，需大于 start_sec；单次最多 600 秒" },
         "question": { "type": "string", "description": "希望语音大模型重点听出什么的问题；留空则做通用声学分析" }
       }
     }
     ```

### 7.4 Agent 侧集成检查清单（已于 2026-12-24 `codex/echo-local-asr` 全部完成）
- [x] `electron/lib/echo/tool-defs.ts` 增加上述两个工具描述，且不被 `disabledTools` 意外屏蔽（默认启用，`disabledTools` 显式列出时才屏蔽）。
- [x] `electron/lib/echo/tools.ts` 执行分发：`risk: 'read'`、走纯函数 `readAudioInsights` / `runListenOnMaterial`（与 T27 融合后采用单一实现：未生成报告时引导用 `listen_audio_segment` 切片段听，不在工具内现场跑全篇 `generateAndStoreAudioInsights` 以免触发 loop 20s 工具超时），从 `getAsrApiKey()` 读解密 Key、`readEchoSettings` 读 `audioModel` / `dashscopeWorkspaceId`。`get_transcript` 同步补上 `speaker` 前缀输出。
- [x] `electron/lib/echo/builtin-skills.ts` 中 `tools` 包含 `get_transcript` 的技能（`ingest-recording`、`expand-inspiration`）已同步加入 `get_audio_insights` 与 `listen_audio_segment`。
- [x] `electron/ipc/echo.ts` 的 `buildMaterialExtra` 与 `prompt-builder.ts` 的 `DEFAULT_BASE_PROMPT` 已补语音报告/按需复听的使用引导与无报告降级原则。
- [x] 素材元数据上的 `audioInsightsStatus`：`pending` 提示「还在后台生成中，可先 listen_audio_segment」；`failed` 附带 `audioInsightsError`；无 Key 时返回明确友好说明（`isError: false`），不让 loop 崩溃也不编造听感细节。
- [x] 补充单测：`tests/echo-audio-agent-tools.test.ts` 覆盖 `tool-defs` 默认启用/裁剪、工具唯一注册去重、`speaker` 前缀、参数校验、非百炼/无 Key/pending/failed 降级文本（由 `echo-audio-tools.test.ts` 互补覆盖）、`runListenOnMaterial` 成功与异常转文本、`builtin-skills` 的 `tools` 列表合法性。

### 7.5 待推进项：Agent 主动询问说话人真名（本期不做）
- **用户原话意图**：不想自己手动去一个个标真名；希望“Agent 可以主动问我”。
- **建议后续交互闭环**：
  1. 转写产出 `说话人1`、`说话人2` 后，当用户围绕该素材开启对话时，Agent 看会话状态若尚未记录人物身份，主动发起一次轻量提问（可用现有澄清卡 `ask_user_question` 或自然对话）：「这段录音里有 2 位说话人（说话人1、说话人2），要不要告诉我他们分别是谁？比如说话人1 是你本人？」
  2. 数据存储建议：在 `TranscriptData` 或素材级元数据上新增 `speakerAliases?: Record<string, string>`（例如 `{ "说话人1": "我（本人）", "说话人2": "产品负责人老王" }`），写回 `transcripts/<id>.json` 或单独文件（写前校验 `assertInsideEchoDir`），不改动上游 ASR 原始识别结果。
  3. 展示与注入：`get_transcript` / `get_audio_insights` 返回给模型时做别名替换（`说话人1（老王）` 或直接替换为 `老王`），UI 转写页展示时同样映射显示，并在设置/材料侧留一个手动修改入口作为兜底。
  4. 更高级的声纹自动匹配（百炼 3D-Speaker 声纹库或火山最多 50 人 `voiceprints`）留作更后期的可选项，个人长期自用的学习助理用「Agent 记住一次 + 存别名映射」性价比最高。

---

## 8. 设置页使用说明与验证记录

### 设置页路径与填写值
入口：`全局设置 → 点亮灯火`（或 Echo 侧导左下角设置入口）→「语音转写与理解」卡片 → 在两张卡片中二选一：**`本地离线转写`**（默认推荐、免费免 Key、内置模型，详见 §9）或 **`阿里云百炼`**（说话人分离 + 语音理解，需 API Key）。

> 2026-12-24 更新：设置页已从「只保留百炼」调整为「本地离线 / 阿里云百炼」双选项手动切换；本地卡片隐藏 Key 输入框，百炼卡片保留单个 Key 与默认收起的技术参数。下文百炼参数说明对应选中「阿里云百炼」卡片时的内容。

选中后界面只露出一个 **「百炼 API Key（转写与语音理解共用一个）」** 输入框，右侧是 **「如何申请 API Key？」** 链接（打开带步骤说明和「在浏览器打开百炼控制台 / 直达 API-KEY 管理页」按钮的弹窗）。

默认自动填入（收在「高级接口地址与转写模型」折叠区）：
- Base URL：`https://dashscope.aliyuncs.com/api/v1`
- 转写模型：`qwen-audio-3.1-asr-flash-filetrans`
- 语音理解模型（面板可见项）：`qwen3.8-omni-flash`
- 业务空间 ID（WorkspaceId）：留空（默认业务空间）
- 「转写完成后自动生成声学洞察报告」：默认勾选

### 验证记录（2026-12-24，独立 worktree `codex/echo-audio-pipeline`）
- 新增单测：
  - `tests/echo-asr-dashscope.test.ts`（6 例：域名解析、临时 OSS 表单与 `oss://key` 格式、异步提交头与参数、PENDING→RUNNING→SUCCEEDED 轮询与 speaker 映射、失败与 401 分支、Key 探针）
  - `tests/echo-audio-understanding.test.ts`（6 例：Omni 关思考请求体、文本解析与 401、多片偏移合并与 Markdown、JSON 清洗、复听时间夹紧与临时目录清理、存储隔离与路径穿越拦截）
  - `tests/echo-ingest-dashscope.test.ts`（3 例：关闭本地切片保全局 speaker、afterTranscript 失败不影响 ready、自定义体积上限）
  - `tests/echo-bailian-settings.test.tsx`（2 例：统一 Key 与默认参数保存、申请引导弹窗打开/外链/关闭）
- 定向回归：整合最新 main（含 E2E 线程与原子写修复）后，**20 个测试文件 / 74 条用例全部通过**（含既有 ASR、长音频切片、ingest、存储与 EPERM 重试、会话存储与 loop、设置页、桥接契约、素材页、导航测试）。
- 门禁：`npx electron-vite build` 与 `npm run docs:check` 通过。仓库 `tsc --noEmit -p tsconfig.node.json` 存在 5 个与本任务无关的既有类型错误（`files.ts` / `books.ts` / `book-figures.ts` / `notepad-claims`），本次新增与修改文件无新增 TS 错误。
- **未做真实联网冒烟（如实声明）**：开发环境没有用户的真实百炼 API Key，上游链路全部用精确模拟上游协议的 Mock `fetch` 验证。**用户合并后在设置页填入自己的百炼 Key，请点「测试连接」，再导入一段双人对话录音做一次真机验证**（重点看逐字稿是否出现 `说话人1：`、`说话人2：` 和真实时间戳，以及 `点亮灯火/audio-insights/` 下是否生成声学报告）。

---

## 9. 补充：本地离线转写通道（`asrProvider: 'local'`，随安装包内嵌、跨平台免费免 Key）

> 2026-12-24 下午新增。用户先要求验证桌面两段真实录音（无语音 API Key），随后明确：希望本地识别**写进配置页让用户手动选择、不依赖用户本机 Python/uv 环境、直接进安装包开箱即用且免费**。

### 9.1 选型演进与最终方案（为什么从 Python `mlx-whisper` 换成 `sherpa-onnx-node` + SenseVoice）
- **探索期（仅验证链路，已下线）**：本机临时用 `uv` venv + `mlx-whisper`（`large-v3-turbo`）+ Python HTTP 服务伪装 OpenAI 兼容接口跑通了 `IngestEngine` 两段真实录音（4768s 与 16353s）。结论：效果可跑通，但 **`mlx-whisper` 只能跑 Apple Silicon、依赖本机 Python/uv 环境，不能跨 Windows、不能交付给普通用户**；临时下载的 `ffmpeg-static` 带 `--enable-nonfree` 标志也不允许随安装包分发。
- **正式产品方案（本版本实现）**：
  - **推理库**：`sherpa-onnx-node@2.0.4`（**Apache-2.0**，微软 **ONNX Runtime** 为 MIT），官方 npm 原生包自带 `win-x64 / win-ia32 / win-arm64 / darwin-arm64 / darwin-x64 / linux-*` 预编译二进制（N-API 稳定 ABI，Electron 无需重编译；Windows 解压约 24MB、Mac 约 37MB）。通过 `createRequire` **惰性动态加载**并包在 `try/catch` 中：某台机器原生库加载失败只会禁用本地转写并给出提示，**绝不会拖垮应用启动**。
  - **识别模型**：阿里达摩院 **SenseVoiceSmall INT8**（**228MB**）+ **Silero VAD**（629KB，按说话停顿切句并给出精确句级时间戳）。纯 Node 调用、无 Python、中文自带标点与逆文本正则（数字规整），还返回 emotion/event 字段（首版不依赖）。
  - **实测性能与效果（本机 M3 Pro，纯 Node、纯 CPU）**：整段 **79.5 分钟**真实录音经 VAD + SenseVoice **只用 42.3 秒**（约 **112.6 倍速**），4.54 小时级别录音理论上 3–6 分钟可完成；合成测试人声「本地语音识别测试成功，今天下午三点开会。」识别为「本地语音识别测试成功，今天下午3点开会。」（一字不差，已用于 E2E 断言）。

### 9.2 架构与数据流
- `electron/lib/echo/local-sherpa-asr.ts`：
  - `transcribeLocalOffline({ filePath, signal, onProgress })`：
    1. **解码为 16kHz 单声道 PCM16 WAV** 到系统临时目录（读完即删）：macOS 优先用系统自带 `/usr/bin/afconvert`（零第三方二进制依赖）；已是 16k mono PCM16 的 `.wav` 直读；Windows 使用安装包内置的 **LGPL 版 ffmpeg**（`resources/asr-bin/win-x64/ffmpeg.exe`，由准备脚本校验下载并附 LGPL 文本，不带 nonfree），亦兼容 `FFMPEG_PATH`。
    2. **流式读取 WAV**（每次仅读 2 秒样本进内存，不会把 4.5 小时音频整体加载进 GB 级内存）→ 按 512 样本喂入 Silero VAD → 排空已完成语音段并调用 `recognizer.decodeAsync`（异步推理，不阻塞 Electron 主进程事件循环）。
    3. 过滤空文本/纯标点段、剥离 `<|...|>` 标签，输出 `TranscriptSegment`（`startSec`/`endSec` 严格单调、不重叠，`estimatedTimestamps: false`，`provider: 'local-sherpa'`）。支持 `AbortSignal` 中途取消并清理临时目录；进度回调按 1s 节流。
  - `IngestEngine` 对接：本地通道 `audioLimits` 为 `{ maxInputBytes: 2GB, splitLongAudio: false, stepTimeoutMs: 30min }`（本地识别内部已按 VAD 逐句流式处理，不做工程级 10 分钟切片；同时 `provider/model` 合并分支已修复透传），`convert` 对本地通道跳过 MP3 转码（直接复用已复制的原音频），`summarize` 仍走产品原有摘要/降级逻辑。本地转写把原音频副本存于 `点亮灯火/audio/<id>.<ext>`，符合 D5 目录红线。
- **与百炼的分工**：本地 `local` 免费免 Key，本地转写本身不产出说话人分离标签、不自动生成声学洞察报告；但 Agent 语音工具已挂载且 `listen_audio_segment` 已与 `asrProvider` 解耦（工具已挂载，检索链与解耦见 D35），只要保存了百炼 Key 即可对本地转写的录音按需复听。云端 `dashscope` 完整保留说话人分离、自动听感报告与复听能力。`DEFAULT_ECHO_SETTINGS.asrProvider` 默认设为 **`local`**，让新用户装上即可免费转写。

### 9.3 配置页交互（双选项手动切换 + 默认折叠技术细节）
- 配置页「语音转写与理解」提供两张单选卡（`role="radio"`）：
  - **本地离线转写**（角标「免费 · 内置」）：主区说明「无需 API Key，录音不出电脑」，**隐藏 API Key 输入框**；列出「适合什么 / 做不到什么」与实时组件就绪状态（来自新 IPC `echoLocalAsrStatus` → `getLocalAsrStatus`）；显示 SenseVoice/sherpa-onnx 出处与「开源许可说明」链接（可浏览器打开官方 `MODEL_LICENSE`）；「技术细节与开源信息」放在**默认收起的 `<details>`** 中。测试按钮变为「测试本地组件」，调用本地 `selfCheckLocalAsr`（加载原生模型并离线推理一段短合成缓冲，不发任何网络请求）。
  - **阿里云百炼**：保留此前定稿的人话说明 + 单个「百炼 API Key」输入 + 「如何申请 API Key？」弹窗 + **默认收起**的「详细说明与高级设置」（模型名、Base URL、WorkspaceId 全在里面）。

### 9.4 打包、开源许可与合规要点
- **模型文件不进 Git 历史**：`.gitignore` 忽略 `resources/models/local-asr/*.onnx` 与 `tokens.txt`；仓库追踪 `MODEL_MANIFEST.json`（记录文件大小、固定 **SHA-256**、下载 URL）与全部许可证文本（`licenses/FunASR-MODEL_LICENSE.txt`、`sherpa-onnx-LICENSE.txt`、`ONNXRuntime-LICENSE.txt`、`silero-vad-LICENSE.txt`）和 README。
- `scripts/prepare-local-asr.cjs`：按 SHA-256 校验或下载模型；Windows 下自动下载 BtbN **LGPL** 版 `ffmpeg`（用官方 `checksums.sha256` 校验）到 `resources/asr-bin/win-x64/`。通过 `package.json` 的 `prebuild` / `prepackage` 钩子自动执行（也可手动 `npm run prepare:local-asr`）。
- `electron-builder.yml`：`asarUnpack` 包含 `**/node_modules/sherpa-onnx*/**`（`.node` 与相邻 dylib/dll 必须解包）；`extraResources` 将 `resources/models/local-asr`（含模型与 licenses，排除 README）复制到安装包 `resources/models/local-asr`，Windows 额外打包 `asr-bin/win-x64`。
- **SenseVoice 权重许可合规**：模型权重遵循《FunASR 模型开源协议 v1.1》（**免费使用、复制、修改、分享与再分发**；§2.2 要求注明作者出处并保留模型名 SenseVoice）。本应用落实：模型目录与安装包内附带协议全文及依赖许可；设置页本地卡片署名「阿里 SenseVoice 开源模型与 sherpa-onnx」并提供官方协议链接；保留模型名不改名。ONNX Runtime（MIT）与 sherpa-onnx（Apache-2.0）许可证文本同样随包附带。
- **曾踩过的坑（备查）**：`sherpa-onnx-node@2.0.4` 配置键是 `modelConfig`（非 `model`），`OfflineRecognizer.decode(stream)` 无返回值、结果用 `decodeAsync` 或 `getResult(stream)` 读取，`Vad.acceptWaveform(samples)` 直接传 `Float32Array` 并用 `isEmpty()` 判空。

### 9.5 验证记录
- 单测：`tests/echo-local-sherpa-asr.test.ts`（WAV 头解析、缺模型降级、流式转写/标签剥离/纯标点过滤/进度节流/临时目录清理、Abort 取消清理）与更新后的设置页双选项单测；融合全部 Echo 相关 **37 个测试文件 / 172 条单测全绿**，桥接契约测试覆盖新增 `echoLocalAsrStatus` IPC。
- E2E：更新 `echo-lamp.spec.ts`、`echo-settings-shell.spec.ts` 适配双选项卡片，新增「本地组件免 Key 自检」与 macOS `say` 合成中文人声 → 选本地模式导入 → SenseVoice 真机识别出「本地/语音/开会」且原 `notes` 目录零改动的真实端到端用例。
