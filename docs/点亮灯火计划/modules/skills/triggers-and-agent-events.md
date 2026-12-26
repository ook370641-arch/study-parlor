---
status: current
verified: 2026-12-26
---

# 每日轮询、跨模块打通与主动 Agent 事件契约（D29–D31）

## 1. 用户拍板的原则

- 要**实际实现**每天轮询更新变更文档摘要，并且优先复用项目已有的摘要。
- A 社博客实时抓取在博客页已经有了，**不为技能模块单独做一套抓取器**；博客模块和技能模块彼此打通，变更检测跨模块共用。
- Q3 选 **B**：主动触发本身就是 Agent 事件，直接发生在主群聊，而不是后台私跑一个隐藏线程再贴普通系统消息。当前事件类型明确为两类：
  1. **录音文件事件**：录音转写与概览就绪（`recording.ready`）。
  2. **夜航简报轮询事件**：定时/补跑轮询检测到非空变更批次（`briefing.poll.changed`）。

## 2. A 社抓取共用与动作分级

```text
博客页手动「刷新」 anthropic:discover ─┐
每日定时/到点补跑 refreshRemote      ─┼→ runAnthropicBlogRefresh（共享 single-flight）
                                     │    └─ 原 discoverArticles + metaCache + 回填合并 + state 缓存
                                     ▼
                    collectObservedBriefingItems（本地 5 域 + 缓存列表）
                                     ▼
                    runBriefingChangeBatch（快照 → 摘要 → 统一事件库）
                                     ├─ blog-realtime（博客页动作触发）：emitAgent=false，不唤醒模型
                                     └─ schedule（定时到点/启动补跑）：非基线且 changeCount>0 才发 Agent 事件
```

细则：

- `runAnthropicBlogRefresh` 同时保留原有 `E2E_ANTHROPIC_OFFLINE` / `E2E_ANTHROPIC_BACKFILL` 测试钩子语义。真实路径进程级 single-flight，并发调用不会同时驱动两个隐藏抓取任务，两边传入的回填回调都会收到批次。
- 博客页 `anthropic:discover` 成功和 `anthropic:importArticle` 成功后调用 `scheduleBriefingActivitySync(lib, 1200ms)` 防抖触发一次增量同步（`trigger = 'blog-realtime'`），立即把新条目纳入共享 `.catalog.json` 和变更/diff 历史；**但用户只是手动刷列表或保存一篇文章时，不自动把主助理叫醒**。若想让 Agent 立即研判，可点配置页的「立即同步」（`manual` 且开启触发开关时带 `emitAgent: true`）或在对话里直接问。
- 手动同步如果恰逢定时同步正在执行，`BriefingSyncService.inflight` 保证整个同步体只有一个在跑。

## 3. 每日调度器（主进程内）

设置字段（持久化在 `<学习库>/点亮灯火/settings.json`，`DEFAULT_ECHO_SETTINGS` 给默认值）：

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `briefingDailySyncEnabled` | `true` | 是否启用每日自动轮询 |
| `briefingDailySyncTime` | `'08:00'` | 本地时区每日执行时间 `HH:mm` |
| `briefingDailySyncCatchUp` | `true` | 错过到点时间时是否补跑；为 false 时过期超过 1 小时的窗口跳过 |
| `briefingDailyTriggerEnabled` | `true` | 非空轮询变更是否触发主群聊 Agent 事件 |
| `recordingEventTriggerEnabled` | `true` | 录音文件就绪是否触发主群聊 Agent 事件 |

运行机制（`BriefingSyncService`）：

- `start()` 启动 30s 间隔检查定时器（全部 `unref`），5s 后先跑一次本地基线/离线增量扫描（不抓远端、不发 Agent 事件），15s 后再做一次 tick 检查。
- `tick(now)` 比较本地日期 `YYYY-MM-DD` 与 `lastScheduledSuccessDate`：今天已成功跑过定时就不再跑；当前时间未到今天 `time` 不跑；到点后若 `catchUp` 允许则执行并记录成功日期。因此应用关闭错过 08:00、当天晚些时候启动会补跑一次；重启不会重复跑当天已成功的定时任务。
- 远端刷新返回 `ok:false` 时，写 `briefing-sync.json` 的错误结果，不跑半份变更对比、不发变更 Agent 事件。`sectionStatus` 中有失败的远端栏目不进入 `listing:<section>` 完整 scope。
- 在 `registerAllIpc` 中随 `registerEchoIpc` 启动；`main.ts` `before-quit` 调用 `closeAllBriefingSyncServices()` 停止定时器。`NODE_ENV === 'test'` 默认不自动 `start()`（直接实例化的单测可手动调 `tick`/`runSync`）。

## 4. 录音就绪事件源

`IngestEngine` 对 `job.kind === 'audio'` 的录音完成转写、概览摘要（或超时降级）与可选声学洞察 `afterTranscript` 后：

1. 重新读取当前素材，若 `status === 'ready'` 且 `agentEventAt` 尚未写入，则先 `patch(agentEventAt)` 持久化防重标记，再调用 `onMaterialReady(material, transcript)`。
2. `registerEchoIpc` 注入的回调检查 `recordingEventTriggerEnabled !== false`，组装事件并交给运行时投递；事件 `eventId = "recording:" + material.id` 稳定幂等。
3. 投递回调本身异常被捕获，不会把已经 `ready` 的录音改成失败。

## 5. 主群聊事件卡 + 正式 Agent 回复（Q3=B）

`EchoTeamEngine.emitAgentEvent(input)` 与队列规则：

- `TeamRoomItem.kind` 新增 `'event'`，新增可选字段 `event: EchoAgentEventInput` 与 `eventStatus: 'queued' | 'running' | 'done' | 'error'`。
- 事件卡写入 `<学习库>/点亮灯火/rooms/main-items.json` 并实时推送 `room_item` 事件，**不插入伪造的 `kind:'user'` 用户消息**。卡片下方紧接主助理正常 `kind:'agent'` 回复气泡和可展开工具轨迹。
- 幂等与重启恢复：若已有相同 `event.eventId` 的群聊卡片，返回 `duplicate: true` 不重复跑模型；构造函数从持久化卡片恢复所有 `queued` 或崩溃中断遗留 `running`（重置回 `queued`）的事件 ID，`getSnapshot()` 或 `registerEchoIpc` 的 `resumePendingEvents()` 恢复消费。
- 串行与排队：`eventQueue` 一次只执行一个事件。若用户正在主群聊对话（`activeTurnsHasScope(MAIN_ROOM_KEY)`），事件循环等待用户轮结束再执行；事件开始执行时占用同一个主群 scope 锁并推送 `running`，用户侧停止按钮同样可中止本轮。
- 模型输入：使用 `<echo_agent_event>...</echo_agent_event>` 包裹事件 JSON（`<` 转义防标签闭合），并明确告诉主助理这是系统事件而非用户发言：
  - `briefing.poll.changed`：要求先用 `list_briefing_changes(batch_id)` 核对清单、按需 `get_briefing_diff(event_ids)` 查前后 diff、再 `search_parlor_context` 连接用户已有资料，给出值得关注点与下一步。
  - `recording.ready`：要求按需用 `get_transcript` / `get_audio_insights` 与 `search_parlor_context` 做内容研判和关联，不只复述标题。
- **无人值守非交互执行**：事件轮 `runCodexTurn` 传 `nonInteractive: true`。`respondNonInteractiveRequest` 对命令/文件/权限审批立即返回 `decline` / 空权限，对 `requestUserInput` 自动返回「主动事件自动处理：跳过追问」；绝不进入 `ApprovalBroker` 挂起 30 分钟。普通用户对话轮不受此限制。

## 6. 测试与 E2E 隔离边界

- 单元测试直接验证 `BriefingSyncService`、`change-journal`、`IngestEngine` 回调和 `EchoTeamEngine.emitAgentEvent`；集成测试用 `tests/fixtures/fake-codex-app-server.mjs` 与真 MCP 子进程验证主动事件完整链路、自动审批 decline 和幂等。
- 为防止现有 E2E 套件在正常点击 fixture/上传录音时意外多出 Agent 轮，`NODE_ENV === 'test'` 下录音事件自动投递默认跳过，除非显式设置 `ECHO_ENABLE_AGENT_EVENTS=1`；配置页/服务层逻辑仍可定向测试。E2E 的 Codex `CODEX_HOME` 与技能目录可通过 `ECHO_CODEX_HOME` / `ECHO_TEAM_RUNTIME_DIR` 覆盖。
- 顺带修复了跨平台命令行解析：`parseCommandLine` 不再吞 Windows 路径反斜杠；`CodexAppServerClient.close()` 返回 Promise 并等待子进程退出，`engine.close()` 等待全部客户端退出后再清理。
