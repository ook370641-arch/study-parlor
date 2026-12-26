---
status: current
verified: 2026-12-26
---

# Runtime 模块 · Codex Harness 与 MCP 桥

## 1. 现行职责与代码入口

点亮灯火对话运行时已从第一期自研 SSE tool loop 切换到 **Codex `app-server` 子进程 + Echo MCP stdio 桥**。代码事实源位于 `electron/lib/echo/team/`：

| 子职责 | 文件 | 关键契约 |
| --- | --- | --- |
| 会话池与调度编排 | `team-engine.ts` | 主群/私聊线程复用 `CodexAppServerClient`；每成员两 thread 上下文（私聊与房间隔离）；主助理可 `invoke_agent` 委派，成员工具列表无此工具且服务端二次拒绝 |
| Codex JSON-RPC stdio 客户端 | `codex-client.ts` | 启动后 `initialize` 握手；`close()` 返回 Promise，先关 stdin、600ms 后按需 SIGKILL，并在子进程退出（或 1400ms 兜底）后 resolve，确保库内 cwd 句柄释放 |
| 命令解析与 PATH 水合 | `codex-command.ts` | 支持覆盖命令与 `.mjs/.js` 自动经 `process.execPath` 启动；反斜杠仅在转义引号/空白时作转义符，**Windows 路径反斜杠原样保留** |
| Codex 专属 HOME | `codex-home.ts` | 生产默认 `<学习库>/点亮灯火/runtime/codex-home`，首次从旧库外 Echo home 复制认证/配置/sessions 后不再混用个人 CODEX_HOME；非系统个人 MCP 配置在会话 config 中禁用 |
| Turn 执行、沙箱与审批 | `turn-runner.ts`、`approval-broker.ts` | `readonly` → `read-only` sandbox（Echo MCP 仍可写自身记忆/产物），`workspace` → `workspace-write`，`trusted-workspace` → 审批策略 `never`；普通轮审批走 Echo clarify 卡，主动事件轮 `nonInteractive: true` 立即拒绝 |
| MCP stdio 代理与 HTTP bridge | `electron/echo-mcp-server.ts`、`team/mcp/mcp-bridge.ts` | 子进程通过 loopback HTTP + Bearer token 调主进程；token 绑定 agentId/role/scope，记忆和产物写入严格归属 token 对应 Agent |
| MCP 工具定义与工具执行 | `team/mcp/tools-defs.ts`、`electron/lib/echo/tools.ts` | 领域工具列表见下；全局 `disabledTools` 在执行层与 MCP 列表双层生效 |

## 2. 当前 Team MCP 工具边界

- 录音与整理：`get_transcript`、`search_echo`、`save_event_card`、`save_todos`、`get_audio_insights`、`listen_audio_segment`。
- 夜航简报与共享变更：`search_parlor_context`、`read_parlor_items`（支持 `offset`）、`list_briefing_changes`、`get_briefing_diff`（后两者为本轮新增，契约见 [`../skills/summary-context-and-diff.md`](../skills/summary-context-and-diff.md)）。
- 成员自身空间：`save_memory_note`、`save_artifact`（写 token 绑定的 Agent 三空间）。
- 仅主助理：`invoke_agent`（`toolsForRole('member')` 不返回，`mcp-bridge` 对非 main role 调用硬拒绝）。
- 去重原则：不重复提供 Codex 原生的 `web_search`、`update_plan`、`ask_user_question`、`load_skill`。技能正文通过 Codex 原生技能目录按需加载。

## 3. 历史与提案文档索引（不要当现行唯一真相）

- [`external-agent-plan.md`](./external-agent-plan.md)：`status: planned` 的本机 Agent 接入原始总体方案，包含 Orca 对照、Agent 导入设计、本机四家历史搜索与 app-server 协议细则。Codex 运行时底座与部分本机搜索已落地，Agent 导入和外部技能根等剩余提案执行前须重新核对代码。
- [`agent-runtime-ipc.md`](./agent-runtime-ipc.md)：`status: historical` 的原 PRD §10 原文（自研 loop、旧 8 工具、原生 tool_calls 格式），仅作迁移前历史快照。
- 跨模块存储与 Codex HOME 路径详见 [`../../architecture/README.md`](../../architecture/README.md)。
