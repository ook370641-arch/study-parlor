---
status: current
verified: 2026-12-23
---

# 会话流完整组件盘点与 Echo 交互设计（对标 Codex）

> 目标：不是只修「输入时 user message 消失」，而是从 0 到 1 把一条成熟 Agent 会话流的所有必需零件盘点清楚、按职责分层，并在点亮灯火（Echo）里实现一套**用起来接近 Codex 桌面端**的完整闭环。
>
> 本文是 Echo 会话流交互与组件的事实源之一；实施分支 `codex/echo-bug-c`（worktree `../study-parlor-worktrees/echo-bug-c`）。

## 1. 源码调研依据（真实文件，非凭印象）

| 参考实现 | 本地位置 | 重点研读的会话流模块 |
| --- | --- | --- |
| **Codex CLI / app-server**（本轮 sparse clone 官方 `openai/codex`） | `Desktop/repository/codex/codex-rs/` | `app-server-protocol/src/protocol/v2/item.rs`（16 类 `ThreadItemPayload`）、`protocol/turn_items_view.rs`（summary/full 投影）、`tui/src/chatwidget.rs` 与 `chatwidget/user_messages.rs`（乐观消息 `client_id` 对账、pending steer、queued user messages）、`chatwidget/compaction.rs`（`Compacting context` → `Context compacted · 3s`）、`bottom_pane/pending_input_preview.rs`、`history_cell/plans.rs`（`update_plan` / Updated Plan）、`history_cell/separators.rs`（`Worked for Xs`）、`core/src/compact.rs`（压缩保留历史、pending input 策略） |
| **Claude Code** | `Desktop/repository/learning-agent/claude-code/src/` | `QueryEngine.ts`、`query.ts`、`components/Messages.tsx`、`components/messages/GroupedToolUseContent.tsx`、`components/CompactSummary.tsx`、`components/Spinner.tsx`、`services/compact/autoCompact.ts`（有效窗口 = 模型窗口 − 输出预留；阈值 + 连续失败熔断）、`services/compact/compact.ts`、`tools/TodoWriteTool`、`tools/AskUserQuestionTool`、`REPL.tsx`（promptQueue / toolUseConfirmQueue / spinner 不闪断） |
| **Hermes Agent** | `Desktop/repository/learning-agent/hermes-agent/` | `agent/conversation_loop.py`、`agent/context_compressor.py`（保护尾部 token 预算、摘要 token 上限、工具结果折叠）、`ui-tui/src/app/turnStore.ts`（单一 `TurnState`、turn 结束归档 Todo）、`turnController.ts`、`ui-tui/src/components/todoPanel.tsx`（`Todo (done/total)` 折叠计数、状态图标与颜色）、`streamingAssistant.tsx`、`lib/liveProgress.ts`、`ui-tui/src/lib/todo.ts` |
| **OpenClaw** | `Desktop/repository/learning-agent/openclaw/` | `ui/src/ui/views/chat.ts`、`ui/src/ui/session-run-state.ts`、`ui/src/ui/chat/run-lifecycle.ts`（按 sessionKey/runId 清理流式态、reconcile 终态）、`chat/chat-queue.ts`（`Queued (n)` 队列、Steer、移除）、`chat/tool-expansion-state.ts`（按会话缓存展开状态、初始化只一次、尊重手动覆盖）、`chat/input-history.ts`（按会话快照 + 方向键召回历史输入）、`chat/context-notice.ts`（context % 用量与 Compact 按钮）、`src/agents/compaction.ts` |
| **Codex 桌面端实机参考图** | `docs/点亮灯火计划/ref-screenshots/codex-01/02/03.png` | `codex-03`：用户浅灰右对齐气泡 → 单行弱色 `Worked for 16秒 ›`（点击原地展开全部过程）→ 无框 Markdown 结论正文 → 底部轻操作图标 → 底部大圆角 composer（内嵌 `+`、模型文字、黑色圆形停止/发送键） |

补充：`Desktop/repository/deepseek-harness` 已内置 `@openai/codex@0.147.0` 包与 codex hooks/subagent 适配，可用于核对 CLI 二进制分发，不必重复安装全局 CLI。

## 2. 从零到一：一条流畅会话流的完整生命周期

```text
① 用户在 Composer 输入（中文 IME 合成中 Enter 不发送；草稿按会话隔离；↑/↓ 召回历史输入）
        │ Enter / 发送
        ▼
② 提交准入层 Submit Admission
   ├─ 会话空闲：生成稳定 turnId → 立即同步插入乐观用户气泡 + running 状态 → 异步 echo:send-turn
   └─ 会话运行中：不 abort 旧任务，进入该会话的 Queued 队列（悬挂在输入框上方，可删除，前一轮 done 后自动续发）
        ▼
③ 上下文装配 Context Builder + 压缩 Compaction
   ├─ 历史清洗：补齐缺失 role:'tool'、剔除孤儿 tool 消息与空 assistant 文本，避免 400
   ├─ 预算估算：达到自动阈值（或用户点「压缩上下文」/输入 `/compact`）→ 摘要早期轮次、保留最近完整 user turn 尾部
   └─ 原始 turns 永远保留供人阅读；压缩只改变模型上下文，UI 在对应轮次之间显示「上下文已压缩」分隔行
        ▼
④ Turn Runtime（按 sessionId 隔离，可切后台继续跑，回来不丢进度）
   ├─ turn_start（携带完整 userMessage 与 turn 快照，对账同一 turnId，绝不清空用户气泡）
   ├─ reasoning delta → 折叠思考块；text delta → Markdown 流式增量（节流 + 尾帧 flush）
   └─ 只有当前用户贴底时才自动跟随滚动；用户上翻阅读时绝不抢滚动条（提供「回到底部」）
        ▼
⑤ 原生 Tool Loop（每轮 assistant.tool_calls + 紧随其后的 role:'tool'）
   ├─ 普通工具：连续工具合并单行汇总 → 展开单步人话摘要 → 再展开参数/返回 JSON；超时与异常转为 tool 结果让模型自纠
   ├─ update_plan：同步 session.plan → 悬挂在输入框上方的 Todo 面板实时更新（done/total、in_progress、completed）
   └─ ask_user_question：在流内插入问题澄清卡并挂起 Promise；选项/自由输入回复后作为 tool result 恢复 loop
        ▼
⑥ 结论开始 / Turn 终态
   ├─ 最后工具组之后一旦出现结论正文（或 turn 完成）→ 过程轨迹自动折叠为单行「已工作 Xs ›」（手动展开过则尊重用户）
   ├─ 正常 done：更新会话列表 updatedAt/标题，drain 该会话下一条排队消息
   ├─ 用户停止 stopped：工具 running 项标 stopped、补齐全部 tool 响应、未答澄清标「已取消」、可立即继续聊
   └─ 错误 error：turn 本体标 error 并显示错误条，解除全局锁，草稿可恢复；重启后遗留 running 自动恢复为 stopped
```

## 3. 会话流全部必需组件清单（6 层 · 28 件）

图例：`✅ 本次落地/加固`｜`◐ 已有基础，本次修补`｜`— 当前 Echo 工具域不适用（预留扩展位）`

### A. 会话与导航层（Session Shell）

| # | 组件 | 职责与 Codex 对标行为 | 参考来源 | Echo 状态与落点 |
| --- | --- | --- | --- | --- |
| A1 | 会话列表与主会话 | 新建、切换、重命名、删除、按最近活跃排序、运行中会话小圆点；主会话保护不可删 | Codex thread list / Hermes sessionPicker | ◐ `Echo.tsx` 侧栏补运行态标识；`selectSession` 序号防慢返回覆盖新选择 |
| A2 | 按会话隔离的运行注册表 | 多会话可各自在后台跑；A 会话完成事件不能把正在看 B 会话的全局 `streaming` 误置 false/true | OpenClaw `session-run-state.ts` / `run-lifecycle.ts` | ✅ store 新增 `activeTurnBySession: Record<sessionId, turnId>`，`streaming` 由当前会话派生同步 |
| A3 | 会话内实时缓存（Live Turn Cache） | 切走的会话收到 `turn_update` 也写入缓存；切回时与磁盘合并，不丢切走期间产生的块 | Codex live thread projection / OpenClaw session cache | ✅ `sessionCache` + `mergeTurn`（按 turn.id upsert，空 userMessage 不覆盖非空） |
| A4 | 历史加载与僵尸轮次恢复 | 进程重启/异常退出后遗留 `running` 不可永久转圈或留下无法点的澄清卡；自动收口为 `stopped` 并补齐 tool 响应 | Codex rollout resume / OpenClaw main-session-restart-recovery | ✅ `recoverStaleSession` 在 `echoGetSession` 校验 `activeTurns` 并落盘修复 |
| A5 | 删除会话的安全联动 | 删除运行中的会话先 abort 主进程 loop，防止后台 loop 又把 JSON 写回来或留下悬空澄清 Promise | Codex thread archive/stop | ✅ `echoDeleteSession` 先 `activeTurns.get(id)?.abort()` |

### B. 消息与流式渲染层（Transcript）

| # | 组件 | 职责与 Codex 对标行为 | 参考来源 | Echo 状态与落点 |
| --- | --- | --- | --- | --- |
| B1 | 乐观用户消息与幂等对账 | 点击发送**同一帧**出现右对齐浅灰气泡；客户端生成 `turnId` 贯穿 `echoSendTurn` 与事件；发送失败标记 error 并恢复草稿 | Codex `remember_optimistic_user_message` / `client_id` 去重 | ✅ 修复根因：去掉 `turn_start` 插入 `userMessage:''` 以及 `await` 后才乐观插入的旧逻辑 |
| B2 | 助手 Markdown 正文块 | `assistant_text` 按时间顺序分块渲染 GFM Markdown；结论块与过程块区分 | Codex `AgentMessage` / markdown stream | ◐ 已有 react-markdown，保持按块渲染并接结论定位 |
| B3 | 思考过程 Reasoning 块 | 模型 reasoning delta 折叠展示，不与正文混排 | Codex `Reasoning` / CC thinking block | ◐ `<details>` 默认折叠，归入可展开过程区 |
| B4 | 工具轨迹组 Tool Trace Group | 连续工具合并单行摘要（`正在…` / 动作汇总），展开看步骤摘要，再展开单步入参/返回 mono 块；默认无裸 JSON 外露 | Codex activity group / CC GroupedToolUse / OC tool-expansion-state | ◐ `TraceGroupView` 补 `update_plan` 文案；展开状态由外层轨迹折叠统一管理 |
| B5 | 结论驱动自动折叠 + Worked 摘要行 | 运行中展示实时步骤；最后工具后结论正文开始出现（或 turn 结束）时，自动折叠整段过程为 `已工作 Xs ›`；手动点开后保持用户选择 | Codex `Worked for 16秒 ›` + `separators.rs` + OC expansion override | ✅ `TurnView` 分离 trace / conclusion 区间并加 `WorkedTrace` 容器 |
| B6 | 终态状态行（停止 / 错误 / 重试提示） | `stopped` 与 `error` 在对应轮次原地显示；`turn_error` 直接携带已持久化 session 更新 turn，不留下永久 running | Codex turn completion / OC reconcile | ✅ `turn_error` 扩展携带 `session` |
| B7 | 智能贴底滚动 + 回到底部 | 只有用户位于底部附近时流式自动滚到底；用户上翻时不抢滚动，出现悬浮「↓ 回到底部」；自己发新消息强制贴底 | Codex scroll_state / OpenClaw `onChatScroll` / `onScrollToBottom` | ✅ `EchoChatPanel` scroll 容器跟踪 `isNearBottom` |
| B8 | 回答复制操作 | 结论下方弱色复制按钮，一键复制该轮回答文本（不打断排版） | Codex 回答下方 copy 图标 | ✅ 复制本轮 `assistant_text` 合并文本 |
| — | Command / FileChange / MCP / SubAgent 专属块 | shell 终端、diff patch、MCP server、子 Agent 活动卡 | Codex `ThreadItemPayload` 对应变体 | — Echo V1 工具域为录音/检索/总结/写自有卡，暂无 shell 与改文件工具；数据层 `TraceBlock` 联合类型可扩展 |

### C. 运行中干预层（Steer / Queue / Stop / Plan / Clarify）

| # | 组件 | 职责与 Codex 对标行为 | 参考来源 | Echo 状态与落点 |
| --- | --- | --- | --- | --- |
| C1 | 运行中消息排队 Queue | 生成中按 Enter 仍可输入并排队，不静默打断旧轮；输入框上方显示 `排队消息 (n)`，每条可删除；本轮 `done` 后按顺序自动发送 | Codex `pending_input_preview` queued messages / OpenClaw `chat-queue.ts` | ✅ `queuedBySession` + Composer 上方队列卡 + 终态自动 drain |
| C2 | 停止按钮 Stop / Esc 中断 | 黑色方形停止键中止 SSE、工具与澄清等待；补齐 `role:'tool'` 保证下一轮不 400；Esc（非 IME/弹窗态）也可停止 | Codex interrupt / CC abort / Echo 既有 AbortController | ◐ 保留停止键与 20s 工具超时，补 Esc 快捷键、澄清取消标记与并发拒绝保护 |
| C3 | 输入框上方 Todo / Plan 面板 | `update_plan` 工具驱动 `session.plan`；标题 `任务清单 (done/total)` + 折叠箭头；完成划线、进行中高亮、待办弱色；全部完成后自动收起，切换会话各自恢复 | Codex `update_plan` / `history_cell/plans.rs` + Hermes `TodoPanel` + CC TodoWrite | ✅ 新增 `update_plan` 工具 + `EchoPlanPanel` 悬挂于 Composer 白框正上方 |
| C4 | 问题澄清卡 Clarify Card | 选项按钮（带描述）+ 自由输入框（Enter 提交）；提交中防重复点击；只有后端 `ok:true` 才标已回答，失败恢复可重试；turn 已结束或中断显示失效/已取消而非假可点 | Codex `requestUserInput` / CC `AskUserQuestionTool` | ✅ 修 `answerClarify` 先乐观写 `answered` 导致假成功挂死 15 分钟的问题 |

### D. 上下文与压缩层（Context & Memory）

| # | 组件 | 职责与 Codex 对标行为 | 参考来源 | Echo 状态与落点 |
| --- | --- | --- | --- | --- |
| D1 | 上下文 token 估算与用量提示 | CJK/英文加权估算消息 token；Composer `+` 菜单显示估算量，便于判断何时压缩 | OpenClaw `context-notice.ts` / CC `tokenEstimation.ts` | ✅ 共享纯函数 `src/lib/echo-context.ts` + `+` 菜单项 |
| D2 | 历史协议清洗 Sanitizer | 发送 LLM 前补齐缺失 `role:'tool'`、清理无对应 tool_call 的孤儿 tool 消息、删除无 tool_calls 的空 assistant 消息（防中继 `text content is empty` / 400） | OpenClaw `session-transcript-repair` / Echo `ensureToolResponsesComplete` | ✅ 扩展为 `sanitizeAgentHistory` 并在 `buildTurnMessages` 统一调用 |
| D3 | 手动压缩 `/compact` 与菜单按钮 | 空闲时可手动触发；把早期历史压缩为结构化摘要写入 `contextSummary`，保留最近完整 user turn；UI 原对话不消失 | Codex `/compact` + CC manual compact + OC Compact 按钮 | ✅ IPC `echoCompactSession` + `/compact` 斜杠指令 + `+` 菜单入口 |
| D4 | 自动压缩与压缩状态事件 | 估算 token 达阈值自动压缩；压缩期间状态显示「正在压缩上下文…」，完成后原位提示「上下文已压缩 · before → after tokens」；摘要失败保留原历史不丢上下文 | Codex `Compacting context` → `Context compacted` / CC autoCompact 熔断 / Hermes tail budget | ✅ `compaction.ts` + `context_compaction` 流事件 + `EchoSession.compactions` 分隔行 |

### E. Composer 输入层

| # | 组件 | 职责与 Codex 对标行为 | 参考来源 | Echo 状态与落点 |
| --- | --- | --- | --- | --- |
| E1 | 中文 IME 安全与自适应高度 | `e.nativeEvent.isComposing` / `keyCode===229` 时 Enter 只选字不发送；Enter 发送、Shift+Enter 换行；textarea 高度随内容在 2–8 行间自适应 | Codex `chat_composer.rs` | ✅ 修复中文输入选词 Enter 直接发出去的问题 |
| E2 | 按会话草稿隔离与发送失败找回 | A 会话写一半切到 B 不串字；IPC 发送失败时若草稿框为空自动回填原消息 | Codex `ThreadComposerState` / `RestoreIfInterrupted` | ✅ `draftsBySession` |
| E3 | 上键召回历史输入 | 输入框为空或光标在首行按 ArrowUp 依次召回本会话用户消息，ArrowDown 回到草稿（保留未发草稿快照） | OpenClaw `input-history.ts` / Codex `chat_composer_history.rs` | ✅ 纯函数历史列表 + Composer 键盘导航 |
| E4 | `+` 行式附件/动作菜单 | 上传音频、现场录音、粘贴文本、示例包 + 压缩上下文；点击外部/Esc 收起 | Codex Add 菜单（`codex-02`） | ◐ 保留原 5 项，新增「压缩上下文」行 |

### F. 横切可靠性层（Cross-cutting）

| # | 组件 | 职责 | Echo 落点 |
| --- | --- | --- | --- |
| F1 | 同会话并发准入保护 | 主进程同一 session 同时只跑一个 loop；`echoSendTurn` 遇到 active turn 明确报错而不是静默 abort 上一轮 | `electron/ipc/echo.ts` |
| F2 | 初始化与卸载清理 | `dispose()` 退订事件并递增 `initSeq`；后台完成事件不会把已离开页面组件写脏 | `src/store/echo.ts` |
| F3 | 权限审批组件（Approval Gate） | **适用条件**：高权限 shell / 任意文件写工具接入时插在 tool 执行前挂起审批 | — Echo 红线工具仅只读 + 写自有 `点亮灯火/` 目录且路径校验，PRD 明确免逐次审批；组件位在清单预留，未来加高权限工具必须先接审批再接工具 |

## 4. Echo 状态与事件契约（本次定型）

### 4.1 数据模型（`src/types/echo.ts`）

- `EchoPlanItem { id, text, status: 'pending' | 'in_progress' | 'completed' }`；`EchoSession.plan?: { explanation?: string, items: EchoPlanItem[], updatedAt: number }`。
- `EchoSession.contextSummary?: string`：模型上下文专用摘要，注入系统层 `<conversation_summary>`，不伪装成 user 气泡。
- `EchoSession.compactions?: { id, at, afterTurnIndex, beforeTokens, afterTokens }[]`：渲染在两个 turn 之间的压缩分隔行；`afterTurnIndex` 为被压缩掉的最后一个 user 轮在 `turns` 中的下标。
- `TraceBlock` 保持 4 类；clarify 块新增可选 `canceled?: boolean`（区分「用户已回答」与「已取消/本轮已结束」）。
- `EchoStreamPayload`：
  - `turn_start` 增加 `turn: EchoTurn`（含完整 `userMessage`）。
  - `turn_error` 增加 `session?: EchoSession`。
  - 新增 `{ type: 'context_compaction', sessionId, phase: 'start' | 'done' | 'error', beforeTokens?, afterTokens?, session? , message? }`。
- IPC：`echoSendTurn` 入参加 `turnId?`；新增 `echoCompactSession({ sessionId })`。

### 4.2 视觉与交互细则（对齐 Codex 桌面截图）

1. **用户气泡**：右对齐浅灰 `#edeae3`、圆角 20px，发送瞬间即存在且在整个流式期间位置稳定（只在文字上方追加过程与结论，不重排已有节点 key）。
2. **过程折叠**：
   - 没有工具也没有 reasoning 的纯文本闲聊轮：直接显示正文，不画多余折叠条。
   - 有过程块：trace 区间 = 从开头到最后一个 `tool_group`/`clarify`/`reasoning`（含其间的过程性短文本）；若最后一个过程块之后还有 `assistant_text`，那部分就是 conclusion。
   - `turn.status === 'running'` 且 conclusion 尚未出现：过程区默认展开，展示工具组摘要行；一旦出现 conclusion 或 `status !== 'running'`，默认折叠为弱色一行 `已工作 Xs ›`。点击该行原地展开全部过程块（块内工具组仍可继续点参数），再点收起。
3. **Todo 面板**：放在 Composer 圆角白框正上方同一 `max-w-[640px]` 容器内，白底圆角细边框，默认在存在 `in_progress` 步骤时展开、全部完成时收起为计数行；不显示录音业务待办 `todos.json`（两者语义不同：`update_plan` 是 Agent 本轮工作计划，`save_todos` 是从录音提取的用户行动项）。
4. **排队面板**：仅在该会话有排队消息时出现于 Todo 面板下方、Composer 上方；样式为紧凑白底行列表，右侧 `×` 移除。
5. **错误可见性**：错误横幅只显示在当前对应会话，且 `turn.status === 'error'` 在本轮下方显示 `本轮出错：...`，不再只闪一个全局文本然后找不到哪轮失败。

## 5. 测试与验收矩阵

| 验证层 | 文件 | 覆盖点 |
| --- | --- | --- |
| 纯逻辑/Loop 单测 | `tests/echo-context.test.ts`（新增）、`tests/echo-loop.test.ts` | token 估算、尾部安全切分（不切散 tool pair）、sanitize 补齐/清理、自动压缩阈值触发与摘要注入、手动压缩、update_plan 更新 session.plan 并回传 tool、澄清中止标 canceled、turn_start 带 userMessage |
| Store 单测 | `tests/echo-store.test.ts`（新增） | 同步乐观气泡（IPC 未完成前可见）、`turn_start` 同 id 合并不清空 userMessage、切后台会话更新缓存切回不丢块、`turn_error` 收口、A 会话 done 不影响 B 会话 streaming、排队入队与 done 自动 drain、选择会话竞态守卫 |
| 组件测试 | `tests/echo-chat-panel.test.tsx` | 运行中过程展开 → 结论出现后自动折叠 `已工作` → 手动展开两级参数；Todo 面板悬挂与折叠计数；Clarify 提交失败回滚与 Enter 提交；队列 UI 删除；IME 合成 Enter 不发送；ArrowUp 召回历史 |
| 契约测试 | `tests/echo-bridge.test.ts`、`tests/echo-ipc-contract.test.ts` | preload 新增方法均注册真实 IPC handler，类型一致 |
| 专项 Electron E2E | `e2e/specs/echo-session-flow.spec.ts`（新增并登记 `source-map.json`） | 独立临时 config + 独立临时学习库 + 本地 mock SSE LLM，不影响主工作区运行实例：①慢首 token 下用户气泡全程不消失；②流式 + 工具 + Todo 悬挂 + 结论后自动折叠与手动展开；③澄清选择与恢复；④排队消息自动续发与停止后继续聊；⑤手动 `/compact` 与低阈值自动压缩及分隔行；⑥切会话后台继续跑与草稿隔离；全部断言用 `toBeVisible()` |
