---
status: current
verified: 2026-12-26
---

# 技能模块（Skills）· 模块总纲

## 1. 模块职责与代码入口

本模块把「技能定义」与「动态上下文/事件数据」分开：**`SKILL.md` 是稳定的操作手册与工作流；夜航简报摘要、快照、diff 和触发配置属于数据面/调度面，绝不塞进 SKILL.md 正文。**

| 职责 | 代码入口 | 深入契约 |
| --- | --- | --- |
| 技能注册、校验、覆盖、启停、统计 | `electron/lib/echo/skills.ts` | 本文件 §2–§3 |
| 内置技能定义（6 context + 4 task） | `electron/lib/echo/builtin-skills.ts` | 本文件 §2 |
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
- `tools`：字符串数组，须属于 `SKILL_TOOL_NAMES`（`ECHO_TOOL_NAMES` 加上 Team 自包含的 `save_memory_note`、`save_artifact`、`invoke_agent`）。注意：当前 `tools` 用于配置页 Skill→工具关系展示与合法性校验；**运行期实际工具权限**仍由 Team MCP `toolsForRole(role, disabledTools)`、Codex 原生工具和全局 `disabledTools` 决定，`tools` 列表本身尚不作为逐次 MCP 调用的硬白名单（不要误以为在 SKILL.md 里少写一个工具就会禁止该工具）。

内置技能共 **10 个**（6 上下文 + 4 任务）：

- 上下文（6）：`parlor-notes`、`parlor-study`、`parlor-books`、`parlor-writing`、`parlor-anthropic`、`parlor-changes`（新增：变更事件、增量游标与 diff 查询纪律）。
- 任务（4）：`ingest-recording`、`expand-inspiration`、`weekly-review`、`daily-briefing-digest`（新增：轮询变化研判工作流，指导先查事件清单和 diff 再输出研判/产物）。

## 3. 存储、覆盖与挂载生命周期

1. 用户自定义或覆盖文件在 `<学习库>/点亮灯火/skills/<name>/SKILL.md`；同名覆盖内置技能时优先读取覆盖文件，恢复默认即删除覆盖文件并回退内置版本。无效覆盖不会污染列表（回退内置默认；自定义无效目录跳过）。
2. 启停状态持久化在 `<学习库>/点亮灯火/settings.json` 的 `disabledSkills`；调用计数存 `<学习库>/点亮灯火/index/skill-stats.json`。停用技能不会物化到线程目录。
3. Team 每轮 turn 调用 `materializeThreadSkills(libraryPath, threadId, agent.skillNames)`，把启用且在该 Agent `skillNames` 中的技能写到 **`<学习库>/点亮灯火/runtime/skills/<threadId>/`**，并通过 Codex `skills/extraRoots/set` 注册；同时尽量屏蔽非 Echo 非 `.system` 的外部技能，避免同名技能重复。
4. 模型通过 **Codex 原生技能机制按需加载 `SKILL.md` 正文**，Team MCP 不重复提供 `load_skill`。运行时提示只列出本会话已启用的专有技能名，提醒模型按需读取。

## 4. 渐进披露与配置页呈现

- **L0 提示词/原生技能元数据**：只有技能 `name + description` 与已启用技能名，不塞文章摘要。
- **L1 摘要与事件索引**：统一存 `<学习库>/.catalog.json`，Agent 用 `search_parlor_context`、`list_briefing_changes` 检索标题/摘要/标签/变更；首轮基线或手动抓取先写现成摘要与快照。
- **L2 原文与 diff 工具**：按需用 `read_parlor_items`（支持 `offset` 分页）、`get_briefing_diff` 拉取正文片段或前后行级 diff；结果带字符预算与截断提示。

配置页「上下文与提示词」子 Tab 新增「夜航简报摘要与主动事件」卡片（`data-testid="echo-briefing-sync-card"`），展示每日开关、时间、事件触发开关、上次同步状态和最近变更，并支持「立即同步」与展开前后 diff。
