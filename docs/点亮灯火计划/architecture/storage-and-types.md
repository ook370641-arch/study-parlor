---
status: historical
---

> 拆分来源：原《初期版本PRD与设计稿》。第一期存储目录与类型历史快照（由原 PRD §9 原样搬移；现行统一摘要/库内 runtime 路径以 architecture/README.md 为准）。原始章节正文逐字保留。

## 9. 存储目录、数据模型与视觉 Token

### 9.1 专属独立目录树（`<学习库>/点亮灯火/`）
```text
点亮灯火/
  audio/                  # 原始音频 <materialId>.<ext>
  transcripts/            # <materialId>.json（segments + rawText）与 <materialId>.md
  cards/                  # <cardId>.json + <cardId>.md
  drafts/                 # 扩写与周报草稿 .md（不外写 writing/）
  skills/                 # 用户覆盖/新建技能 <skillId>/SKILL.md
  prompts/                # base.md
  sessions/               # <sessionId>.json（history + traceBlocks 持久化）
  index/                  # context-index.json（夜航简报检索元数据缓存）
  materials.json          # 素材索引与状态
  todos.json              # Echo 待办
  settings.json           # 非敏感配置（llmConfigId、model、disabledTools、disabledDomains、disabledSkills）
```
ASR Key 只存 `~/.studyparlor/asr-key.enc`（`safeStorage` 加密），绝不放学习库。所有写入用 `assertInsideEchoDir` 校验必须落在 `<学习库>/点亮灯火/` 内；JSON 原子写（`.tmp` → rename）。

### 9.2 核心类型
```ts
export type MaterialStatus = 'queued' | 'transcoding' | 'transcribing' | 'summarizing' | 'ready' | 'failed' | 'canceled'
export type RecordingMaterial = {
  id: string; title: string; fileName: string; format: string; sizeBytes: number; durationSec: number
  sourceType: 'drop' | 'pick' | 'mic' | 'fixture' | 'text'
  status: MaterialStatus; progressText?: string; errorMessage?: string
  provider: string; model: string; summary?: string; tags: string[]
  linkedSessionId?: string; cardIds: string[]; createdAt: string
}
export type EchoToolCall = { id: string; name: string; arguments: string }
export type AgentMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: EchoToolCall[] }
  | { role: 'tool'; tool_call_id: string; name: string; content: string }
```

### 9.3 视觉 Token（第一期实现基准）
- 浅色暖白基底 `#fbfaf8` / `#f7f4ee`（报纸版式），学术版式为画作 + `rgba(250,248,244,0.90)` 磨砂；左栏 `rgba(240,236,228,0.7)`（学术）或 `#f0ede6`（报纸）。
- 墨黑文字 `#262421`、次级灰 `#6f6a62`、弱提示灰 `#a49e94`；分隔线 `rgba(0,0,0,0.07)`；工具行图标底 `#f0ede7`（`#f5f3ef` 亦可）。
- 赤陶 `#c96445` 仅用于品牌/主对话小圆点与极少量文字链接；主按钮墨黑圆角；成功小勾 `#7ca98c` 小字；错误文字 `#b04a3a` 无底色。
- **禁止**：彩色胶囊标签、大色块 banner、默认展示 JSON、3 层以上嵌套框、emoji 当功能按钮图标（统一用简洁线性 SVG 图标，参照 Codex/Muse 图标尺寸 15–18px）。

---

