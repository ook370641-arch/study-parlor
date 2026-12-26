---
status: current
verified: 2026-12-26
---

# Agents 模块 · 身份、三空间、记忆与技能分配

## 1. 核心模型与库内存储（D28）

- 「Agent」是长期身份，「会话线程」是 Codex 上下文句柄。成员有私聊与主群成员两条隔离 thread（共享人设、记忆与技能子集），底层原生 rollout 存放在学习库内 `<学习库>/点亮灯火/runtime/codex-home/sessions/`。
- 每个 Agent 在 `<学习库>/点亮灯火/agents/<agentId>/` 拥有完整自包含目录：
  - `agent.json`：配置（`name, avatarId, specialty, isMain, model, reasoningEffort, soul, skillNames, permissionPreset, includeGlobalProfile` 等）。
  - `SOUL.md`：人设与角色约束；`MEMORY.md` + `memory/<topic>.md`：长期记忆索引与主题事实。
  - `workspace/`（工作区 cwd）、`artifacts/`（产物空间）、`memory/`（记忆空间）。
- 主群卡片、消息序号与 thread 本地状态在 `<学习库>/点亮灯火/rooms/` 与 `<学习库>/点亮灯火/team-threads/`。Agent 配置和会话均随学习库走，不再依赖用户级目录存放 Echo 会话配置。

## 2. 权限、技能与默认成员

- 主助理固定存在（`main-assistant`），只有主助理拥有 `invoke_agent`；子 Agent 不能互叫或反向唤起主助理。用户 @ 具体成员时直接唤起对应成员，不经过主助理。
- 每 Agent 通过 `skillNames` 勾选技能子集；`materializeThreadSkills` 只把启用且选中的技能写进该线程的库内技能目录。新建主助理默认包含 5 个领域上下文技能 + 新 `parlor-changes`、`daily-briefing-digest` + 录音整理与灵感技能。
- 已持久化的老主助理 `agent.json` 不会强行覆盖用户改过的 `skillNames`；主动事件 prompt 会显式给出本轮可用的变更/diff 工具用法，因此旧主助理同样能完成变更研判，也可在成员编辑器里勾选新技能。

## 3. 原始方案文档

完整 Agent Team 设计、Q1–Q13 拍板记录、技能去重表、三空间设计与三方案选型对比保留在 [`agent-team-design.md`](./agent-team-design.md)（`status: current`；方案 1 已落地，方案 2/3 为历史备选记录）。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D23（已锁定） | 12-24 | **拟议：外接本机 harness 替代自研 Agent loop，做「主助理掌管群聊 + 新增 Agent 固定窗口」的 Agent Team**：第一期运行只做 Codex `app-server`（独立 `CODEX_HOME` 与用户个人 Codex 隔离）；主助理和用户可 @/唤起成员，仅主助理有 `invoke_agent` 委派工具，子 Agent 不互唤；Codex 内部 subagent 信任 Codex 自管不限制；每 Agent 独立 workspace/产物/记忆空间与专有技能（与原生工具技能去重）；四家本机历史只读搜索（Q6B 只搜看引用）；删除自研 loop、保留记忆/技能底座 | 用户已选定方案 1（明牌群聊+委派可见），补充硬要求：主助理在聊天气泡里必须明确显示醒目的 `@成员名`，让用户一眼看到艾特了谁。执行环境：分支 `codex/echo-agent-team`、worktree `../study-parlor-worktrees/echo-agent-team`；全代码开发中 | 待用户选定方案并回复 `确认执行`/`按此实施` 后才建 worktree 改代码；尚未拍板前不改现行代码状态 |
