---
status: current
verified: 2026-12-26
---

# Settings 模块 · Echo 配置页、全局模型与产品兼容基准

## 1. Echo 配置页现行结构

`src/components/echo/EchoConfigPanel.tsx` 当前有 **3 个子 Tab**：`上下文与提示词`（`context`）、`技能`（`skills`）、`团队`（`team`，后加）。原 PRD §8 只写了前两个 Tab，原文已完整搬至 [`../skills/prd-skills-and-context-ui.md`](../skills/prd-skills-and-context-ui.md) 作基础规格参考。

### 「上下文与提示词」子 Tab（`ContextTab`）

- 保留系统提示词分层预览与 base 编辑、卷宗同源只读、夜航简报 5 域检索开关（`disabledDomains`）和工具开关（`disabledTools`）。
- 新增「夜航简报摘要与主动事件」卡片（详见 [`../skills/README.md`](../skills/README.md) 与 [`../skills/triggers-and-agent-events.md`](../skills/triggers-and-agent-events.md)）：
  - `echo-briefing-sync-switch`：每日自动轮询开关；
  - `echo-briefing-sync-time`：本地每日执行时间（`HH:mm`，失焦保存）；
  - `echo-briefing-event-trigger-switch`：轮询有变更是否发主群 Agent 事件；
  - `echo-recording-event-trigger-switch`：录音就绪是否发主群 Agent 事件；
  - `echo-briefing-sync-now`：立即执行一次共享远端轮询 + 本地摘要同步；
  - `echo-briefing-diff-toggle-<eventId>` / `echo-briefing-diff-view-<eventId>`：展开最近变更的前后 diff。

### 全局设置与密钥红线

- 模型与推理档沿用 Echo 独立设置，可「使用夜航简报的全局模型」，全局 `activeLlmConfigId` 不被 Echo 私自篡改。LLM 调用元数据 `listModelsWithCredentials` 与模型能力解析见 `electron/lib/echo/model-catalog.ts`。
- ASR Key 用 `safeStorage` 加密存库外 `~/.studyparlor/asr-key.enc`，设置页只回显掩码/状态，完整 Key 不进 `settings.json`。

## 2. 产品原则、代码兼容与全局 IA（原 PRD 原样搬移）

产品定位、五条原则、代码级兼容契约（画作/换画/版式/语录/卷宗/设置）、分期路线、参考截图借鉴表与全局信息架构完整保留在 [`prd-product-and-compat.md`](./prd-product-and-compat.md)（含原 PRD 的 H1 引言与 §1–§5 原文；其中提及的存储旧路径以 `architecture/README.md` 为准）。视觉 Token 与原存储类型草案原样在 [`../../architecture/storage-and-types.md`](../../architecture/storage-and-types.md)（历史快照）。
