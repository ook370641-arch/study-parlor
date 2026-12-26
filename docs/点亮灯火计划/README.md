---
status: current
verified: 2026-12-26
---

# 点亮灯火计划 · 模块文档地图

> 从看见问题，到做出产品。自 2026-12-26 起，文档按**职责模块**组织；跨模块的旧大方案已拆分或整体迁入模块目录，**旧路径已删除、不保留两份**。调研资料完整保留在 `research/`。原型、参考原图与验收截图仍在 `mockups/`、`ref-screenshots/`、`verification-screenshots/`。

## 1. 阅读顺序与事实优先级

1. 先读本文件定位模块，再读目标模块的 `README.md`（现行契约入口）。
2. 事实优先级：**当前代码与测试 > 模块 `status: current` 契约与模块决策表 > `项目总控.md` 进度快照 > `status: historical` / `planned` 方案稿**。
3. `historical` 文件完整保留旧设计原文供溯源，禁止把其中已被 Team 运行时取代的自研 loop、旧 8 工具、旧目录路径直接当成实现指令。
4. **决策归模块、进度归总控**：产品/技术决策只写进所属模块 `README.md` 的决策表；`项目总控.md` 只更新进度与里程碑（详细 WBS/风险在 `delivery/v1-plan-and-risks.md`）。变更后跑 `npm run docs:check`。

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

- [`项目总控.md`](./项目总控.md)：只写进度快照与里程碑简表（不放决策表）；详细目标/准出、WBS、范围与风险在 [`delivery/v1-plan-and-risks.md`](delivery/v1-plan-and-risks.md)，日志在 [`delivery/progress-log.md`](./delivery/progress-log.md)。
- [`architecture/README.md`](./architecture/README.md)：跨模块存储边界、统一摘要库 `.catalog.json`、共享变更/diff 目录与库内 Agent 配置/会话布局。
- [`delivery/e2e-plan.md`](./delivery/e2e-plan.md)：1225 E2E 深化执行计划（部分已落地，保留 `planned` 追踪剩余项）；[`delivery/acceptance-checklist.md`](./delivery/acceptance-checklist.md) 为第一期验收历史快照。
- [`research/README.md`](./research/README.md)：调研阅读清单、官方 WithEcho 调研核查 `withecho-research.md`、早期总体方案快照 `echo-poc-master-plan.md`。

## 4. 模块决策入口（决策正文只在各模块内维护）

| 决策归属模块 | 决策正文位置 | 涵盖范围 |
| --- | --- | --- |
| Skills（技能与触发） | [`modules/skills/README.md`](modules/skills/README.md#本模块已锁定决策) | 双层技能、每日摘要轮询、跨模块变更共用、主动事件类型与触发 |
| Architecture（跨模块存储与治理） | [`architecture/README.md`](architecture/README.md#架构与文档治理决策) | 存储红线、统一摘要/Agent 存储归属、模块化 docs 与「总控只写进度」治理 |
| Conversation（对话交互） | [`modules/conversation/README.md`](modules/conversation/README.md#本模块已锁定决策) | 会话形态、会话流组件、Composer 交互、对话页方案 A 与事件卡呈现 |
| Settings（产品框架/视觉/模型配置） | [`modules/settings/README.md`](modules/settings/README.md#本模块已锁定决策) | 交付形态、模型选择与档位、UI/视觉方向、结构兼容、配置外壳 |
| Materials（语音与素材） | [`modules/materials/README.md`](modules/materials/README.md#本模块已锁定决策) | ASR 选型、火山/百炼/本地离线通道、现成摘要复用 |
| Agents（团队身份与协作） | [`modules/agents/README.md`](modules/agents/README.md#本模块已锁定决策) | Agent Team harness、主助理委派与三空间身份模型 |
| Delivery（交付与验收） | [`delivery/README.md`](delivery/README.md#交付与验收决策) | 高光顺序、分期节奏、实机/E2E 闭环、价值筛选与 WBS/风险 |
