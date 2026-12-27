---
status: current
verified: 2026-12-27
---

# 24 小时轮询、A 社后台讯息与主动 Agent 事件契约（D29–D31，D33 调整）

## 1. 当前事件类型与边界

- **`recording.ready`（录音文件就绪）**：在主群展示 `kind=event` 卡片并触发主助理正式非交互回复；主助理调用 `get_transcript` / `get_audio_insights` 后用 `tag_recording_areas` 标记录音主分区（工作 / 学习 / 写作 / 生活）与次分区，并按团队成员专长选择是否 `invoke_agent` 分流（正文必须醒目 `@成员名字`）。
- **`briefing.poll.changed`（本地学习库轮询变更）**：只包含非 A 社本地资料（notes/repository、苏格拉底对话、books、writing）变更。展示事件卡与主助理简短研判（≤280 字）。
- **A 社新博客更新不透出**：A 社远端列表与 `Anthropic博客/` 本地文件变化仍写入统一 `.catalog.json` 与变更/diff 库，并额外汇总到 `<学习库>/点亮灯火/anthropic-background.json`（最近 100 项按条目去重的最新变化），但**不生成主群事件卡、不触发主助理主动播报**。主助理负责 A 社讯息消费：在用户聊到 A 社或相关话题时用 `list_briefing_changes(domain="anthropic")` / `search_parlor_context` 按需检索。

## 2. 抓取共用与动作分级

- A 社远端抓取继续共用 `runAnthropicBlogRefresh`（进程级 single-flight），不另造抓取器。
- 博客页手动 discover/import 后走 `scheduleBriefingActivitySync` 防抖同步（`trigger='blog-realtime', refreshRemote:false, emitAgent:false`）：只更新摘要/diff 与后台库，**不更新 `lastFullPollSuccessAt`**，也不触发模型。
- 配置页「立即同步」走 `manual + refreshRemote:true`，受「轮询有变更时发主群聊 Agent 事件」开关控制（仅对非 A 社本地变化生效）。
- 并发调用共享 `BriefingSyncService.inflight` Promise，同一时刻只有一个完整同步体在跑。

## 3. 24 小时调度器（无 5 秒启动轮询）

设置字段（`<学习库>/点亮灯火/settings.json`）：

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `briefingDailySyncEnabled` | `true` | 是否启用 24 小时自动轮询 |
| `briefingDailyTriggerEnabled` | `true` | 非空非 A 社本地变更是否触发主群 Agent 事件 |
| `recordingEventTriggerEnabled` | `true` | 录音就绪是否触发主群 Agent 事件 |

运行机制（`BriefingSyncService`）：

- `start()` 立即做一次 `tick()` 检查（不再设 5s/15s 启动定时器），并设一个 `unref` 的 **1 小时**兜底检查定时器。
- 前端进入点亮灯火页时调用 IPC `echo:briefing-entry-sync`（`tick()`）：距 `lastFullPollSuccessAt` 满 `24h` 才执行完整远端+本地轮询，否则直接返回 `{ ran:false }`。旧数据缺少 `lastFullPollSuccessAt` 时回退读取 `lastSuccessAt`。
- 远端 A 社抓取失败：不阻断本地变更扫描与摘要更新，记录 `lastResult.remoteError`；此时不把任何 `listing:*` scope 当完整 scope，避免误判博客文章 `removed`。
- 在 `registerAllIpc` 中随 `registerEchoIpc` 启动；`main.ts` `before-quit` 调 `closeAllBriefingSyncServices()` 停止。`NODE_ENV === 'test'` 默认不自动 `start()`。

## 4. 录音就绪与失败重试闭环

- `IngestEngine` 对音频完成转写、概览摘要与可选声学洞察后触发 `onMaterialReady`；投递回调抛错（非 E2E `skipped`）会清除 `agentEventAt` 并把素材 `agentEventStatus` 标为 `error`，避免「一次投递失败终身静默」。
- 主群事件卡进入 `queued / running / done / error` 时，服务端同步把状态写回对应素材的 `agentEventStatus` / `agentEventError`。
- `retryAgentEvent(itemId)` 把失败事件重新置为 `queued` 入队；对已有同 `eventId` 且状态为 `error` 的事件再次 `emitAgentEvent` 也会走重入队而不是被 `duplicate` 吞掉。`retryMaterialEvent(materialId)` 按素材找最近录音事件重试（不必重跑 ASR）。
- UI：主群失败事件卡有「重试助理研判」按钮；录音卡片显示主助理处理状态与失败重试入口。
- 所有主动事件轮 `runCodexTurn` 传 `nonInteractive: true`；主助理通过 `invoke_agent` 委派成员时，子任务同样继承 `nonInteractive`（成员侧审批立即拒绝、追问跳过、禁止 `create_agent`）。用户正在主群对话时事件循环等待用户轮结束。
- Codex 可执行文件查找：Windows 下 `resolveCodexCommand` 合并用户/系统注册表 PATH、`npm-global`、Codex 桌面版 `WindowsApps` 资源目录并用 `where.exe` 兜底，优先 `.exe`（`.cmd` 用 `shell` 兼容），避免 Electron 主进程裸 `spawn codex` 报 ENOENT。
