---
status: historical
---

# Reading Companion Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将博客／书籍旁读升级为自动调用苏格拉底、联网搜索与按需相关博客检索的双形态工作区，并保留可折叠工具痕迹。

**Architecture:** 主进程用有界原生工具循环替代预搜索与全局模式开关；相关博客在工具内部做 24 篇本地初筛和最多 5 篇语义精选。渲染进程用同一 `ChatWindow` 在浮窗与右栏间切换，工具事件写入现有会话消息。

**Tech Stack:** Electron 30、React 18、TypeScript、Zustand、Vitest、Kimi OpenAI-compatible tools。

**Spec:** `docs/superpowers/specs/2026-12-03-reading-companion-skills-design.md`

## Global Constraints

- 只在独立 worktree 开发，不启动第二个 Electron，不运行全量或会启动应用的 E2E。
- 相关博客只在用户明确提出需求时调用；不注入完整目录，不向主模型回传封面等 UI 字段。
- 工具痕迹完成后仍保留，默认折叠且弱于正文；旧会话无新字段时可读。
- 卡片保存不跳转；浮窗／侧栏共享会话、工具和流式状态。

---

### Task 1: 工具协议、提示词与有界循环

**Files:**
- Create: `electron/lib/article-assistant/tool-protocol.ts`
- Create: `electron/lib/article-assistant/loop.ts`
- Create: `electron/lib/article-assistant/tools.ts`
- Modify: `electron/lib/article-assistant-prompt.ts`
- Test: `tests/article-assistant-tool-loop.test.ts`

- [x] 先写失败测试：普通回答不带工具；苏格拉底调用后追加教学约束；搜索失败仍可回答；最多三轮后无工具逼答；相关博客只在工具目录存在时暴露。
- [x] 运行 `npx vitest run tests/article-assistant-tool-loop.test.ts`，确认因模块／行为缺失而失败。
- [x] 实现三个工具的严格 JSON 参数解析、工具定义和循环；`runArticleAssistantTurn` 接受依赖注入以便确定性测试。
- [x] 默认系统提示词改为直接回答，明确学习才调用苏格拉底，明确相关博客需求才调用检索。
- [x] 重跑测试至通过并提交本任务。

### Task 2: 相关博客两阶段检索

**Files:**
- Create: `electron/lib/article-assistant/related-blogs.ts`
- Test: `tests/article-assistant-related-blogs.test.ts`

- [x] 写失败测试：200 篇候选最多只把 24 篇送入精选；摘要 240 字符、锚点 1200 字符；排除当前 URL；精选只接受候选 URL、去重且最多 5 篇。
- [x] 写空目录、无匹配、非法 JSON、未知 URL 和工具回显字段测试；主模型结果不含封面／保存状态。
- [x] 运行测试确认失败，再实现词汇初筛、一次非流式精选与结构化卡片结果。
- [x] 将真实原型数据记录在 spec，删除所有 `*.local.ts` 探针，不提交临时脚本。
- [x] 重跑测试至通过并提交本任务。

### Task 3: IPC、状态、工具事件与仅保存

**Files:**
- Modify: `src/types/index.ts`
- Modify: `electron/preload.ts`
- Modify: `src/lib/ipc.ts`
- Modify: `electron/ipc/article-assistant.ts`
- Modify: `src/lib/assistant-session-runtime.ts`
- Modify: `src/store/index.ts`
- Modify: `electron/ipc/state.ts`
- Test: `tests/store-article-assistant.test.ts`
- Test: `tests/assistant-session-runtime.test.ts`
- Test: `tests/anthropic-import-open.test.ts`

- [x] 写失败测试：start／done／error 更新当前及 inactive 会话；旧消息兼容；空正文工具消息可持久化；重试不传旧开关；`open:false` 导入不改主文。
- [x] 增加 `ArticleAssistantToolEvent`、`toolActivity`、`blogCards` 和 `assistantPlacement`，删除旁读搜索／苏格拉底运行时开关。
- [x] 将 sendMessage 接到工具循环，注册 `articleAssistant:tool` 监听；所有事件以 `abortId` 隔离。
- [x] `importAnthropicArticle` 增加默认不变的 `{ open?: boolean }`。
- [x] 重跑三组测试至通过并提交本任务。

### Task 4: 双形态聊天、工具痕迹与博客卡片

**Files:**
- Modify: `src/components/article-assistant/ArticleAssistantPanel.tsx`
- Modify: `src/components/article-assistant/ArticleGuideTabs.tsx`
- Modify: `src/components/article-assistant/ChatWindow.tsx`
- Modify: `src/components/article-assistant/ChatMessageList.tsx`
- Test: `tests/article-assistant/ChatWindow.test.tsx`
- Test: `tests/article-guide-tabs.test.tsx`
- Test: `tests/assistant-markdown.test.tsx`

- [x] 写失败测试：移除两个开关；浮窗停靠和侧栏弹出共用会话；切换不丢位置；四页签最小宽度不溢出；工具完成后仍有折叠记录。
- [x] 写卡片保存状态、仅保存、失败恢复与无封面不占位测试。
- [x] 提升浮窗 position／size 到面板瞬态状态；增加放置切换，保持拖拽和四角缩放只用于浮窗。
- [x] 实现弱色 `<details>` 工具行及紧凑博客卡片，保存调用 `{ open:false }`。
- [x] 重跑组件测试至通过并提交本任务。

### Task 5: 文档与交付验证

**Files:**
- Modify: `AGENTS.md`
- Modify: `docs/README.md`
- Modify: `docs/superpowers/specs/2026-12-03-reading-companion-skills-design.md`
- Modify: `docs/superpowers/plans/2026-12-04-reading-companion-skills.md`

- [x] 将 planned 指针改为已落地现状，记录实际上下文上限、工具痕迹与双形态行为。
- [x] 运行所有受影响单测、`npx electron-vite build`、`npm run docs:check` 与 `git diff --check`。
- [x] 检查最终 diff 不含探针、构建产物或无关文件；汇报真实原型结果、测试证据、分支和提交。
- [x] 未经用户明确授权不合并、不推送。

### Task 6: 全量标题召回改进

- [x] 移除关键词评分与全库 Top 24 淘汰，改为全部有效候选按 400 篇分批并行标题粗筛。
- [x] 粗筛汇总最多 24 篇，再补 240 字符摘要精选最多 5 篇；主模型仍只收到精简结果。
- [x] 覆盖零词汇重叠、401 篇并行全覆盖、部分批次失败与长理由截断测试。
- [x] 使用 850 条真实元数据压测并记录 14.6 秒耗时与显式 JSON 失败边界。
