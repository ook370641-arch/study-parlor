---
status: historical
---

> 拆分来源：原《初期版本PRD与设计稿》。第一期自研 loop / 8 工具历史契约（由原 PRD §10 原样搬移；现行 Team Codex 运行时与 MCP 工具见 runtime README）。原始章节正文逐字保留。

## 10. Agent Runtime、工具与 IPC 契约

### 10.1 原生流式工具 Loop（`electron/lib/echo/`）
- `echo-llm.ts` 独立实现（不改 `kimi.ts` 线上行为）：支持原生 `assistant.tool_calls` + `role:'tool'` 消息；`parallel_tool_calls: false`；SSE 按 `delta.tool_calls` 的 `index` 用 Map 聚合全部工具调用（绝不只取 `[0]`）；分离 `reasoning_content` 与 `content`；120s 空闲超时；429/5xx 退避重试 ≤2 次（1s/2s）；401/402 立即抛可读错误。
- 复用 `withProfilePrompt` 注入全局卷宗（改造为支持 `AgentMessage` 类型或传入纯对象映射，单测保证系统提示末尾包含真实 `# 学习者卷宗`）。
- Loop 护栏：`maxRounds=8`、单工具 20s 超时、顺序执行并逐个 push 对应 `tool_call_id` 的 `role:'tool'` 消息、工具参数解析失败/执行异常回传结构化错误文本给模型自纠、同工具同参连续 3 次提示收敛、达 `maxRounds` 禁工具强总结。
- **中止完整性**：`stop-turn` 触发 `AbortController.abort()`，若为未应答 `tool_call_id` 补齐「用户中止」的 `role:'tool'` 消息后落盘 `history` 与 `traceBlocks`（重启可恢复展开轨迹）。

### 10.2 V1 的 8 个工具
| # | 函数名（中文名） | 风险 | 关键参数 | 行为与边界 |
| --- | --- | --- | --- | --- |
| 1 | `get_transcript`（读取录音转写） | 只读 | `recording_id`（素材 id）, `query_hint?`, `start_sec?`, `end_sec?`, `max_chars?=8000` | 读 `transcripts/`；给 `query_hint` 优先返回命中句前后各 2 句带时间戳 |
| 2 | `search_echo`（搜索 Echo 历史事件） | 只读 | `query`, `from_date?`, `to_date?`, `limit?=8` | 搜素材概览、`cards/` 标题与摘要 |
| 3 | `save_event_card`（保存事件整理卡） | 写自有目录 | `recording_id?`, `title`, `summary`, `category: event\|inspiration`, `topics?[]`, `todos?[]`, `quote_refs?[]`, `ignoredSummary?`, `draftMarkdown?` | 写 `cards/`（长草稿写 `drafts/`）；至少 1 条 `quote_refs` 原话引用防编造 |
| 4 | `save_todos`（保存待办） | 写自有目录 | `items: [{ text, remind_at?, source_recording_id? }]` | 追加写 `todos.json`（可在挂载素材或展开卡查看；第一期主对话侧重文本展示卡片） |
| 5 | `search_parlor_context`（检索夜航简报） | 只读 | `query`, `domains?[]`, `tags?[]`, `limit?=6` | 只在已启用的上下文域对应白名单目录（`notes`、`repository`、`writing`、`books`、`苏格拉底对话`、`Anthropic博客`）检索（标题/tags/`progress_summary`/正文关键词评分），**排除 `点亮灯火/`** |
| 6 | `read_parlor_items`（批量读学习库原文） | 只读 | `item_ids: string[]`（≤8）, `max_chars_per_item?=6000` | 白名单二次校验后批量读，超字截断提示 |
| 7 | `load_skill`（按需加载技能） | 只读 | `skill_name` | 读取已启用 `SKILL.md` 全文（用户覆盖优先），展开轨迹里显示「加载了技能：录音整理成事件卡」 |
| 8 | `web_search`（联网搜索） | 只读 | `query` | 复用 Tavily 与 `getSearchApiKey()`；无 Key 返回提示文本不崩 loop |

### 10.3 IPC 清单（四层接入）
| channel | 说明 |
| --- | --- |
| `echo:workspace-info` / `echo:open-folder` | 幂等建目录与统计 / `shell.openPath` 打开专属目录 |
| `echo:ingest-audio` / `echo:ingest-cancel` / `echo:ingest-retry` | 传路径数组或字节进引擎队列 / 取消 / 重试 |
| `echo:materials-progress`（事件） | `{ materialId, status, progressText, material? }` 队列进度推送 |
| `echo:list-materials` / `echo:get-transcript` / `echo:import-transcript-text` / `echo:use-fixture` | 材料列表、转写读取、文本导入、示例包 |
| `echo:list-cards` / `echo:list-todos` / `echo:toggle-todo` | 卡片与待办读取/勾选 |
| `echo:list-sessions` / `echo:create-session` / `echo:get-session` / `echo:rename-session` / `echo:delete-session` | 会话 CRUD（自动确保 `isMain` 主会话存在） |
| `echo:send-turn` / `echo:stop-turn` / `echo:stream-event`（事件） | 发起一轮 / 停止 / 流式推送文本、思考、trace 更新、卡片变更与结束/错误 |
| `echo:prompt-get` / `echo:prompt-save` / `echo:prompt-preview` | 4 层提示词（含卷宗只读）/ 存基础层 / 干跑预览 |
| `echo:tools-list` / `echo:context-domains-get` / `echo:context-domains-set` | 工具与开关、上下文域开关读写 |
| `echo:skills-list` / `echo:skills-get` / `echo:skills-save` / `echo:skills-delete-override` / `echo:skills-toggle` / `echo:skills-create` | 技能 CRUD 与开关 |
| `echo:llm-options` / `echo:settings-get` / `echo:settings-save` | 可挑模型列表（不含明文 Key）/ Echo 非敏感设置 |
| `echo:asr-settings-get` / `echo:asr-settings-save` / `echo:asr-test` / `echo:health-check` | ASR 配置读取（仅 `configured`）/ 加密保存与测试 / 模型与目录自检 |
| `echo:settings-nav-target` | 跳转全局设置并定位一级/二级 section 的一次性 store 辅助（或在 store 里加轻量 state） |

---

