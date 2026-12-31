---
status: current
verified: 2026-12-31
---

# 技能模块（Skills）· 模块总纲

## 1. 模块职责与代码入口

本模块把「技能定义」与「动态上下文/事件数据」分开：**`SKILL.md` 是稳定的操作手册与工作流；夜航简报摘要、快照、diff 和触发配置属于数据面/调度面，绝不塞进 SKILL.md 正文。**

| 职责 | 代码入口 | 深入契约 |
| --- | --- | --- |
| 技能注册、校验、覆盖、启停、统计 | `electron/lib/echo/skills.ts` | 本文件 §2–§3 |
| 内置技能定义（7 context + 4 task） | `electron/lib/echo/builtin-skills.ts` | 本文件 §2 |
| 每线程技能物化与 Codex 原生挂载 | `electron/lib/echo/team/skills-mounter.ts`、`team-engine.ts`（`skills/extraRoots/set`） | `modules/agents/agent-team-design.md` §6–§7 |
| 统一摘要库与增量摘要 | `electron/lib/writing-catalog.ts`、`electron/lib/briefing/source-scanner.ts`、`sync-service.ts` | [`summary-context-and-diff.md`](./summary-context-and-diff.md) |
| 共享变更日志与前后 diff 查询 | `electron/lib/briefing/change-journal.ts`、`diff.ts`、`electron/lib/echo/context-search.ts` | [`summary-context-and-diff.md`](./summary-context-and-diff.md) |
| 每日轮询与跨模块刷新实例 | `electron/lib/briefing/sync-service.ts`、`runtime.ts`、`electron/lib/anthropic-refresh.ts` | [`triggers-and-agent-events.md`](./triggers-and-agent-events.md) |
| 主动事件与主群聊队列 | `electron/lib/echo/team/team-engine.ts`（`emitAgentEvent` / `drainAgentEvents`）、`turn-runner.ts`（`nonInteractive`） | [`triggers-and-agent-events.md`](./triggers-and-agent-events.md) |
| 配置页与事件卡 UI | `src/components/echo/EchoConfigPanel.tsx`（`ContextTab`）、`src/components/echo/team/EchoTeamRoomMain.tsx` | 本文件 §4；`modules/conversation/README.md` |
| 本模块早期构想来源 | `research/echo-poc-master-plan.md`「想法 1」（三层渐进披露与摘要索引原始构想） | 历史构想参考；落地以本目录三篇 current 文档为准 |
| 配置页原始 PRD | [`prd-skills-and-context-ui.md`](./prd-skills-and-context-ui.md)（原 PRD §8 原文） | 现行 Tab 结构见 Settings 模块 README |

## 2. `SKILL.md` Schema 与内置技能

frontmatter 字段：

- `name`：必填，必须与目录名一致，`/^[a-z0-9][a-z0-9-]{1,60}$/`。
- `title`、`description`：中文显示名与触发描述；`description` 进入技能索引与 Codex 原生技能发现。
- `type`：`context`（数据访问方法/纪律）或 `task`（输出工作流模板；非 task 一律按 context）。
- `tools`：字符串数组，须属于 `SKILL_TOOL_NAMES`（`ECHO_TOOL_NAMES` 加上 Team 自包含的 `save_memory_note`、`save_artifact`、`invoke_agent`、`create_agent`）。注意：当前 `tools` 用于配置页 Skill→工具关系展示与合法性校验；**运行期实际工具权限**仍由 Team MCP `toolsForRole(role, disabledTools)`、Codex 原生工具和全局 `disabledTools` 决定，`tools` 列表本身尚不作为逐次 MCP 调用的硬白名单（不要误以为在 SKILL.md 里少写一个工具就会禁止该工具）。

内置技能共 **11 个**（7 上下文 + 4 任务）：

- 上下文（7）：`parlor-notes`、`parlor-study`、`parlor-books`、`parlor-writing`、`parlor-anthropic`、`parlor-changes`（变更事件、增量游标与 diff 查询纪律）、`create-agent`（新增：识别独立领域并经 GUI 提问卡确认创建成员的团队基建技能，见 Agents README D32）。
- 任务（4）：`ingest-recording`、`expand-inspiration`、`weekly-review`、`daily-briefing-digest`（新增：轮询变化研判工作流，指导先查事件清单和 diff 再输出研判/产物）。

## 3. 存储、覆盖与挂载生命周期

1. 用户自定义或覆盖文件在 `<学习库>/点亮灯火/skills/<name>/SKILL.md`；同名覆盖内置技能时优先读取覆盖文件，恢复默认即删除覆盖文件并回退内置版本。无效覆盖不会污染列表（回退内置默认；自定义无效目录跳过）。
2. 启停状态持久化在 `<学习库>/点亮灯火/settings.json` 的 `disabledSkills`；调用计数存 `<学习库>/点亮灯火/index/skill-stats.json`。停用技能不会物化到线程目录。
3. Team 每轮 turn 先经 `teamSkillNamesForAgent(agent.skillNames)` 自动附带基建技能 `create-agent`（不篡改 `agent.json` 勾选，技能页停用该技能仍不物化），再调用 `materializeThreadSkills(libraryPath, threadId, ...)` 把启用且选中的技能写到 **`<学习库>/点亮灯火/runtime/skills/<threadId>/`**，并通过 Codex `skills/extraRoots/set` 注册；同时尽量屏蔽非 Echo 非 `.system` 的外部技能，避免同名技能重复。
4. 模型通过 **Codex 原生技能机制按需加载 `SKILL.md` 正文**，Team MCP 不重复提供 `load_skill`。运行时提示只列出本会话已启用的专有技能名，提醒模型按需读取。

## 4. 渐进披露与配置页呈现

- **L0 提示词/原生技能元数据**：只有技能 `name + description` 与已启用技能名，不塞文章摘要。
- **L1 摘要与事件索引**：统一存 `<学习库>/.catalog.json`，Agent 用 `search_parlor_context`、`list_briefing_changes` 检索标题/摘要/标签/变更；首轮基线或手动抓取先写现成摘要与快照。
- **L2 原文与 diff 工具**：按需用 `read_parlor_items`（支持 `offset` 分页）、`get_briefing_diff` 拉取正文片段或前后行级 diff；结果带字符预算与截断提示。

配置页「上下文与提示词」子 Tab 的「夜航简报摘要与主动事件」卡片（`data-testid="echo-briefing-sync-card"`）展示 **24 小时周期**开关、事件触发开关、上次完整轮询时间和最近变更，并支持「立即同步」与展开前后 diff（不再提供固定几点几分输入框）。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D29（已锁定） | 12-26 | **每日轮询更新变更文档摘要并复用已有摘要**：按本地时间每日定时增量同步，复用 `.catalog.json`/`progress_summary`/frontmatter/guide 现成摘要，缺摘要变更正文才走 LLM | 首次基线只建档不刷全库 LLM、不发全量新增事件；变更项写入统一 `.catalog.json` 后夜航简报 UI 与 Agent 共享；0 变更轮询记录运行账但不触发 Agent | `BriefingSyncService`、`source-scanner.ts`、`change-journal.ts` |
| D30（已锁定） | 12-26 | **跨模块共用 A 社实时抓取与变更检测**：博客页已有抓取直接复用，不单独做抓取器；变更检测跨夜航简报和 Echo 共用 | 抽出 `runAnthropicBlogRefresh`（原 `discoverArticles` + 缓存 + 回填合并，进程级 single-flight）供博客 IPC 与轮询共用；博客手动 discover/import 后做防抖增量同步但只更新摘要/diff 库不唤醒模型；非完整 scope 不判删除 | `anthropic-refresh.ts`、`anthropic.ts`、`briefing/runtime.ts`、`summary-context-and-diff.md` |
| D31（已锁定） | 12-26 | **主动事件是主群聊一等公民（Q3=B）**：当前事件包括录音文件就绪与夜航简报轮询变更；事件本身在主群展示并触发主助理正式回复 | `kind=event` 结构化事件卡 + 主助理群聊 turn（不插伪造用户气泡）；eventId 幂等、串行队列、重启恢复、用户轮优先；无人值守 `nonInteractive` 审批立即 decline、跳过提问 | `team-engine.ts`、`turn-runner.ts`、`ingest.ts`、`EchoTeamRoomMain.tsx`、`triggers-and-agent-events.md` |
| D33（已锁定，调整 D29/D31 透出边界） | 12-27 | **24 小时滚动周期 + A 社新博客后台静默不透出**：取消固定 08:00 与自然日去重，取消启动 5s/15s/30s 短定时；改为随应用启动检查与进入点亮灯火时检查 `lastFullPollSuccessAt` 是否满 24 小时（小时级兜底），`single-flight` 去重。A 社新博客仍共用 `runAnthropicBlogRefresh` 并更新摘要/diff 与 `<学习库>/点亮灯火/anthropic-background.json`，但**不发主群事件卡、不由主助理主动播报**；只有非 A 社本地资料变化发 `briefing.poll.changed` | `blog-realtime` 只更新摘要且不污染 `lastFullPollSuccessAt`；A 社远端抓取失败不阻断本地变更扫描且不判 listing 伪删除；A 社后台讯息由主助理负责（`parlor-anthropic` skill + developer 说明），不预置「A社观察员」成员；失败事件卡支持手动重试（`retryAgentEvent`），主助理主动轮可选 `invoke_agent` 分流（成员侧继承 `nonInteractive`）并在正文 @ 成员 | `sync-service.ts`、`runtime.ts`、`Echo.tsx`、`EchoConfigPanel.tsx`、`team-engine.ts`、`team-instructions.ts`、`builtin-skills.ts` |
| D4 | 12-22 | **Skill 方案**：选双层（上下文数据技能 + 任务模板技能），**必须可在一个单独入口查看、管理、可视化** | 在 Echo 工作台设独立一级入口「技能中心」，不只藏在配置页 Tab；`load_skill` 工具动态加载 | 技能系统、UI |
| D45（已锁定，2026-12-31 老板拍板，覆盖冲突旧表述） | 12-31 | **录音事件轮全文直读 + 主助理自然摘要 + 单次 `save_event_card` 主写**：① 事件带 `materialId` 且本地 `transcript.json` 可读时，`buildAgentEventPrompt` 直接把全部带 speaker 与时间戳的逐字稿放进 `<recording_transcript>`（>120 万字按时间连续分块全部附上，不丢中段、不截前几千字），并附 `<speaker_overview>`（各 speaker 句数/时长/代表发言）；不再依赖模型 `exec_command` 读 `SKILL.md`，核心 `ingest-recording` 提取规则直接内联 guide；② 气泡是给老板的**主助理口吻自然、连贯、有逻辑的口头摘要**（来龙去脉、核心结论与分歧、需老板关注/拍板的事，末尾一句提示卡片在右栏），**不设字数上限也不设下限**（删除「≤400 字」「不限制字数」话术），不堆【待推进】标签碎片；详情写进事件卡 `brief`/`topics`；③ 落盘只调一次 `save_event_card`，不再单独调 `save_todos`（服务端原子同步 `todos.json` 与 `material.cardIds`），本轮不擅自 `propose_agent`/`create_agent`；④ 身份由 agent 基于全文证据推断并说明依据（不做老板身份卡表单），专名同音/异写自归一（邦迪/方迪、PDA/PDE），存疑音译标注存疑，严禁编造原话没有的分工/截止/待办；⑤ `get_transcript` 采用通道安全分页（UTF-8 字节预算约 5600B，来源：Codex MCP 实测约 6KB 截头留尾砍中段），尾注与 `structured.coverage.nextStartSec` 给精确游标，`start_sec=nextStartSec` 续读不重不漏，`handleMcpCall` 透传 `structuredContent`（错误结果不附以免 PreferStructured 覆盖纠错文本）；`team-engine` 修正 `threadRecord.plan` 自赋值 bug（赋 `res.plan`） | 录音主动事件开关 `recordingEventTriggerEnabled` 语义不变；显式重跑走唯一 `eventId=recording:<id>:rerun:<ts>` 新事件卡 | `team-engine.ts`、`tools.ts`、`builtin-skills.ts`、`tools-defs.ts`、`tool-defs.ts` |
