---
status: current
verified: 2026-12-26
---

> 拆分来源：原《初期版本PRD与设计稿》。素材页与录音引擎规格（由原 PRD §7 原样搬移）。原始章节正文逐字保留。

## 7. 第一期「素材页」与独立录音引擎规格

### 7.1 独立录音引擎（`electron/lib/echo/ingest/`）
- 主进程内**串行任务队列**（`concurrency = 1`，同一时刻只跑一段 ASR，其余标 `queued` 排队），与 Agent Loop 完全独立。支持进程重启后对 `queued`/`transcribing` 中断任务标为可重试状态（不静默丢任务）。
- 处理管线（每步更新状态并广播 `echo:materials-progress`）：
  1. `queued`：音频字节/文件复制到 `<学习库>/点亮灯火/audio/<materialId>.<ext>`，校验扩展名与大小（>60MB 友好拒绝并提示先切分）。
  2. `transcoding`：ffmpeg 转 `16kHz` 单声道 `64kbps mp3`（`ffmpeg` 路径优先 `PATH`，回退常见 WinGet 安装路径；检测不到给清晰安装提示）。
  3. `transcribing`：调用 `AsrProvider`：
     - `openai-compatible`：multipart POST `${baseUrl}/audio/transcriptions`（Bearer 加密读取的 Key，`model`、文件 blob，`response_format: 'verbose_json'`；若 400 或返回无 `segments` 则自动改用普通 `json` 重试一次或降级整段切句并标 `estimatedTimestamps: true`）。支持超时（最长 180s）与取消。
     - `fixture`：读取内置两份示例转写（47 分钟混杂会议 / 22 分钟咖啡馆聊书，带真实时间戳 segments），标明 `provider: 'fixture'`。
  4. 落盘：写 `transcripts/<materialId>.json`（含 `segments` 与未删改 `rawText`）和可读的 `transcripts/<materialId>.md`（`[HH:MM:SS - HH:MM:SS] 文本`）。轻清洗只剔除纯 `[音乐]`/`[掌声]`/连续 3 次以上完全相同的单字幻听重复行。
  5. `summarizing`（D12-3A）：用 Echo 当前选定模型发 **1 次 `chatNonStream`（无 tools）**，输入转写前 6000 字，让它只返回 JSON `{ title, summary, tags }`（标题≤16 字、概览≤80 字、标签 2–4 个）。设 10s 超时与 JSON 解析兜底：**失败不报错卡住**，自动用「文件名去扩展名」作标题、前两句转写（截 80 字）作概览、空标签。
  6. `ready`：写入 `materials.json`（原子写 `.tmp` 再 rename），推送完成事件。
  - 手动导入纯文本（`echo:import-transcript-text`）：跳过 ffmpeg 与 ASR，直接走步骤 4–6（`sourceType: 'text'`）。

### 7.2 「素材」页界面（照 Muse Ideas/Goals 列表 + 单一圆角 Dropzone）
- 页面内边距舒适（`px-8 pt-4`），内容限宽 `820px`。
- 标题区：20px 粗体 `素材` + 一行 13px 灰字 `把完整录音交给引擎转写；转好后你想聊哪段就点哪段。` + 右上浅色次按钮 `导入文字`。
- **投放区（参照单一容器模式）**：一个大的浅灰虚线框（`border-dashed`、`16px` 圆角、内边距 `32px`、极淡白底），中央 15px 粗体 `把录音文件拖到这里`，下方一行灰字 `支持 mp3 / m4a / wav / webm · 多选直接排队 · 拖到窗口任意位置也可以`，底部居中三个按钮（一个墨黑实心圆角 `选择音频`，两个浅灰圆角 `录一段` / `载入示例`）。
- **材料列表（照 Muse Ideas/Goals，不做卡片盒子墙）**：
  - 分组小标题带小圆点：`● 正在处理`（accent 色小点）与 `● 已就绪`（灰/绿小点）。
  - **每一行是无外框列表行**：左侧 28px 浅灰圆角小方块里放音频波形小图标；中间是 14px 粗体标题 + 12.5px 浅灰概览（≤2 行省略）或处理中状态文字（如 `语音识别中 · 队列第 1 位` + 2px 细进度条）或失败原因（浅红字）；最右侧放一行浅灰动作链接（hover 时清晰，如 `聊聊这段` + chevron `>`）。
  - 行间只用 **1px `rgba(0,0,0,0.07)` 分割线**，行高宽松（padding 14px 4px）。
  - 点击行主体展开该素材的逐句转写阅读区（原地向下展开带时间戳段落列表 + 顶部两个轻按钮 `整理成卡` 与 `聊聊这段`），或右侧抽屉；V1 用**原地展开**最轻、无需新路由。
  - 列表底部超过 8 条时显示 Muse 式浅灰行 `⠿ 显示更多 (N)`，点击展开全部。
  - **默认不自动整理（D12-2A）**：转好只到 `ready`；卡片/行操作 `聊聊这段 →` 点击后才创建/复用该素材的专题会话（携带该材料挂载 chip 和 100 字概览），跳回对话页并聚焦输入框；`整理成卡` 点击后才发送预设的整理指令触发 Agent run。

### 7.3 全局拖拽「丢录音」体验
- 在 `Echo` 页面根容器监听 `dragenter/dragover/drop`（检查 `e.dataTransfer.types` 包含 `Files`）：拖入音频文件时显示全窗口柔和半透明遮罩（`bg-[#faf8f4]/85` + 中央一句 `松开鼠标，把录音交给引擎`），不改变页面布局。
- `drop` 时把 `File` 读为 ArrayBuffer 传给 `echo:ingest-audio`，自动切到「素材」标签页展示队列（若用户当前正在输入未发送文字，输入内容保留不丢，并 toast 提示「已加入素材队列，可在素材页看进度」）。

---

