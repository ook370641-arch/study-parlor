---
status: historical
note: 2026-11-27 已完成实施
---

# 四项 UI 优化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 一次性交付笔记列减负、全来源中性置顶、暖色来源选中态，以及学习／session／文章／仓库的响应式双列布局。

**Architecture:** 复用共享 `PinnedSection` 和现有来源组件，不新增状态或 IPC。学习和写作墙只调整现有行组件与列表容器，笔记和书籍只重排现有信息，所有 store 与数据流保持不变。

**Tech Stack:** React 18、TypeScript、Tailwind CSS、Zustand、Vitest、Testing Library。

**Spec:** `docs/superpowers/specs/2026-11-27-four-ui-optimizations-design.md`

## Global Constraints

- 仅在 `codex/four-ui-optimizations` worktree 修改，不触碰主工作区。
- 不改变来源切换、打开、排序、筛选、拖拽、置顶持久化、右键菜单和 session 固定五列操作。
- 每段先写失败测试并确认 RED，再写最小实现并确认 GREEN。
- 不启动第二个 Electron，不跑全量 E2E；完成后通过运行实例的 `state:patch` 归档四条记事板条目。

### Task 1: 共享栏面样式

**Files:** `src/components/PinnedSection.tsx`、`src/components/BriefingSourceSidebar.tsx`、`src/components/notes/NoteRow.tsx`、`src/components/books/BookListColumn.tsx`；对应 `tests/pinned-section.test.tsx`、`tests/briefing-sidebar.test.tsx`、`tests/notes-shelf.test.tsx`、`tests/book-list-column.test.tsx`。

- [x] 为中性置顶、暖色来源、笔记元信息／封面／下拉位置和书籍摘要移除写失败断言。
- [x] 运行四个测试文件，确认新增断言因旧样式失败。
- [x] 最小修改四个组件，保留所有交互 test id 与事件。
- [x] 重跑四个测试文件并确认通过。

### Task 2: 学习主题与 session 双列

**Files:** `src/components/study/StudyWall.tsx`、`src/components/study/StudyTopicRow.tsx`；`tests/study-wall-view.test.tsx`、`tests/study-topic-row.test.tsx`、`tests/study-gravity-drag.test.tsx`。

- [x] 断言置顶／普通主题列表和 session 列表都具有响应式双列 class，并保留固定五个 session 操作。
- [x] 运行测试确认旧单列布局失败。
- [x] 仅调整列表容器和 session 行布局，窄屏回退单列，不引入配对或额外展开状态。
- [x] 重跑学习与拖拽测试确认通过。

### Task 3: 文章与仓库双列

**Files:** `src/components/writing/WritingWall.tsx`、`tests/writing-wall.test.tsx`、`tests/writing-tree-delete.test.tsx`。

- [x] 断言置顶和普通文件列表为响应式双列，元信息位于标题下，原有封面与操作仍存在。
- [x] 运行测试确认旧横向单列布局失败。
- [x] 重排 `renderFile` 并给列表容器增加双列 class，目录层级不变。
- [x] 重跑写作墙与删除测试确认通过。

### Task 4: 文档、验证与交付

**Files:** `docs/README.md`、`docs/superpowers/specs/2026-11-27-four-ui-optimizations-design.md`、本计划、`e2e/source-map.json`（仅在覆盖关系需要时）。

- [x] 更新已确认原型中的 session 双列稿，记录最终实现状态。
- [x] 运行所有受影响 Vitest、`npx electron-vite build`、`npm run docs:check`。
- [x] 审查 diff，确认只有本轮需求相关修改，然后提交分支。
- [x] 通过运行应用的 `state:patch` 将四条条目移入 `notepadLog`，写 `resolvedAt`、`source: 'agent'` 和短标题，并确认认领清理。
