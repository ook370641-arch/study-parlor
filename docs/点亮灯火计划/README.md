---
status: current
verified: 2026-12-26
---

# 点亮灯火计划 · 模块文档地图

> 从看见问题，到做出产品。自 2026-12-26 起，文档按**职责模块**组织；跨模块的旧大方案已拆分或整体迁入模块目录，**旧路径已删除、不保留两份**。调研资料完整保留在 `research/`。原型、参考原图与验收截图仍在 `mockups/`、`ref-screenshots/`、`verification-screenshots/`。

## 1. 阅读顺序与事实优先级

1. 先读本文件定位模块，再读目标模块的 `README.md`（现行契约入口）。
2. 事实优先级：**当前代码与测试 > 模块 `status: current` 契约 > `项目总控.md` 快照与决策表 > `status: historical` / `planned` 方案稿**。
3. `historical` 文件完整保留旧设计原文供溯源，禁止把其中已被 Team 运行时取代的自研 loop、旧 8 工具、旧目录路径直接当成实现指令。
4. 新增或修改功能时同步更新对应模块 README/契约、`项目总控.md`（决策/里程碑）与根 `docs/README.md`，提交前跑 `npm run docs:check`。

## 2. 模块地图与职责边界

| 模块 | 入口 | 负责什么 | 不负责什么 |
| --- | --- | --- | --- |
| **Runtime** | [`modules/runtime/README.md`](./modules/runtime/README.md) | Codex app-server 进程/客户端生命周期、线程与 turn 执行、MCP bridge、审批策略、库内 `CODEX_HOME` | 具体技能内容、群聊 UI 排版、Agent 人设文案 |
| **Conversation** | [`modules/conversation/README.md`](./modules/conversation/README.md) | 主群聊/私聊消息流、委派与轨迹展示、会话输入交互、主动事件卡片呈现 | 定时器调度、Codex 子进程管理 |
| **Agents** | [`modules/agents/README.md`](./modules/agents/README.md) | Agent 身份与配置、SOUL/记忆/产物/工作区三空间、专有技能分配、`invoke_agent` 成员边界 | 底层 MCP 传输、通用摘要索引实现 |
| **Skills（本次主建模块）** | [`modules/skills/README.md`](./modules/skills/README.md) | `SKILL.md` 模型/校验/挂载；夜航简报摘要数据面；跨模块变更与 diff；每日轮询与录音/简报主动事件触发策略 | Agent 人设三空间所有权、群聊视觉基线、博客抓取器实现（复用博客模块共享入口） |
| **Materials** | [`modules/materials/README.md`](./modules/materials/README.md) | 录音 ingest 队列、ASR（本地/云）、转写与概览、声学洞察与复听、事件卡/待办；录音就绪事件源 | 主群聊事件消费策略（Skills 模块定义） |
| **Settings** | [`modules/settings/README.md`](./modules/settings/README.md) | Echo 配置页与全局设置、模型/推理档/ASR Key 配置、卷宗/画作/版式兼容、产品级 UI 基准 | 技能检索算法本身 |

## 3. 横向目录

- [`项目总控.md`](./项目总控.md)：宏观里程碑、锁定决策（D1–D31）、WBS、红线与风险；历史日志在 [`delivery/progress-log.md`](./delivery/progress-log.md)。
- [`architecture/README.md`](./architecture/README.md)：跨模块存储边界、统一摘要库 `.catalog.json`、共享变更/diff 目录与库内 Agent 配置/会话布局。
- [`delivery/e2e-plan.md`](./delivery/e2e-plan.md)：1225 E2E 深化执行计划（部分已落地，保留 `planned` 追踪剩余项）；[`delivery/acceptance-checklist.md`](./delivery/acceptance-checklist.md) 为第一期验收历史快照。
- [`research/README.md`](./research/README.md)：调研阅读清单、官方 WithEcho 调研核查 `withecho-research.md`、早期总体方案快照 `echo-poc-master-plan.md`。

## 4. 2026-12-26 本轮锁定决策摘要

- **D27 模块化 docs**：按职责模块拆分/搬移，原章节逐字保留且不重复，旧文件路径删除；调研不丢。
- **D28 学习库内统一存储**：文章摘要与夜航简报共用 `<学习库>/.catalog.json`；Echo Agent 配置、记忆、会话、Team 原生 `CODEX_HOME`（含 rollout）与技能物化都在 `<学习库>/点亮灯火/`；加密 ASR Key 等密钥仍按安全红线存库外。
- **D29 每日轮询更新摘要**：按本地时间每日增量同步变更文档摘要，优先复用 `.catalog.json` / `progress_summary` / frontmatter / 导读现成摘要，缺失变更正文才走受控 LLM 摘要。
- **D30 跨模块共享抓取与变更检测**：A 社博客页实时抓取与每日轮询共用 `runAnthropicBlogRefresh`（不另写抓取器）；变更检测、快照与 diff 查询跨夜航简报和 Echo 共用。手动博客动作只更新摘要/diff 库，不自动唤醒模型。
- **D31 主动事件（Q3=B）**：主动事件本身就是主群聊的 Agent 事件（结构化 `kind=event` 卡片 + 主助理在主群正式回复），当前事件类型为**录音文件就绪**与**夜航简报轮询变更**。
