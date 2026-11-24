---
status: planned
note: 按用户确认的最终 Visual 交互实施
---

# 四来源全局置顶 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在学习、文章、仓库、笔记、博客、书籍的第二列与已有专辑／列表墙中交付同步、可持久化的全局置顶区及定稿菜单交互。

**Architecture:** 学习库 `.pins.json` 通过 state IPC 接入 Zustand；共享纯函数完成 pin 资格、全局拆分和顺序，来源组件只做自身基础排序与展示。全局置顶区先于普通分组，置顶区手动顺序与原 canonical order 分离。

**Tech Stack:** Electron 30、React 18、TypeScript、Zustand、Tailwind、Vitest、safe-json。

**Spec:** `docs/superpowers/specs/2026-11-24-content-pinning-across-sources-design.md`

## Global Constraints

- 所有修改只在 `codex/content-pin-design` 和当前独立 worktree 中进行，不编辑主工作区。
- 文章／仓库仅 `.md`／`.html` 可置顶；学习按主题，书籍按书，笔记按当前显示项。
- 置顶区先于分组，条目不重复；第二列和已有墙共享 pin 与置顶区顺序。
- 卡片悬停按钮只在其 hover／focus-within 显示；博客「⋯」同样，打开菜单不随移出关闭。
- 不启动第二个 Electron 实例，不运行全量 E2E；只跑受影响 Vitest、构建和 docs 校验。
- 每段先写会失败的测试并确认 RED，再写最小实现并确认 GREEN；不顺手重构相邻代码。

---

### Task 1: pin 数据模型、库内持久化与 store 动作

**Files:**
- Create: `src/lib/content-pins.ts`
- Create: `tests/content-pins.test.ts`
- Create: `tests/content-pins-store.test.ts`
- Modify: `src/types/index.ts`
- Modify: `src/store/index.ts`
- Modify: `electron/lib/library-data.ts`
- Modify: `electron/ipc/state.ts`
- Modify: `tests/library-data.test.ts`（不存在则新建）

**Interfaces:**
- `ContentPinScope = 'studyTopics' | 'writingFiles' | 'notes' | 'blogArticles' | 'books'`。
- `ContentPins` 含五个 key 数组和 `order`；store 暴露 `contentPins`、`toggleContentPin`、`reorderContentPins`。
- 纯函数提供 `canPinWritingPath`、`isContentPinned`、`globalPinnedItems`、`normalItems`、`notePinKey`、路径迁移与删除清理。

**Steps:**
- [ ] 写纯逻辑失败测试：全局拆分不重复、手动顺序、新 pin 追加、取消恢复、MD／HTML 资格、非法数据去重、笔记 key、路径前缀迁移。
- [ ] 运行 `npx vitest run tests/content-pins.test.ts`，确认因模块／行为缺失而 RED。
- [ ] 实现纯函数和类型，复测 GREEN。
- [ ] 写库内读写和 store 失败测试：`.pins.json` 叠加、patch 分流、连续操作写最新快照、最终失败回滚。
- [ ] 确认 RED 后实现 `library-data.ts`、state IPC 和 store 队列，复测 GREEN。
- [ ] 提交共享模型。

### Task 2: 共享展示组件与学习来源

**Files:**
- Create: `src/components/PinToggleButton.tsx`
- Create: `src/components/PinnedSection.tsx`
- Create: `src/components/ItemActionMenu.tsx`
- Create: `tests/pinned-section.test.tsx`
- Modify: `src/lib/study-wall.ts`
- Modify: `src/components/study/StudySourcePanel.tsx`
- Modify: `src/components/study/StudyWall.tsx`
- Modify: `src/components/study/StudyTopicRow.tsx`
- Modify: `tests/study-wall-view.test.tsx`
- Modify: `tests/study-source-panel.test.tsx`（按现有测试文件实际名称调整）

**Steps:**
- [ ] 写失败测试：置顶区在分组前、主题不重复、原组名可见、第二列与墙同步、跨组拖拽更新同一 order、无 pin 时无空区。
- [ ] 确认 RED 后实现共享按钮／置顶区／菜单和学习派生渲染。
- [ ] 验证续谈、session 展开、新报告、归档和 GravityField 普通主题行为不回归。
- [ ] 运行受影响测试并提交。

### Task 3: 文章与仓库

**Files:**
- Modify: `src/lib/writing-wall.ts`
- Modify: `src/lib/writing-tree-utils.ts`
- Modify: `src/components/writing/WritingTree.tsx`
- Modify: `src/components/writing/WritingListColumn.tsx`
- Modify: `src/components/writing/WritingWall.tsx`
- Modify: `src/store/index.ts`
- Modify: `tests/writing-wall.test.ts`
- Modify: `tests/writing-tree.test.tsx`
- Modify: `tests/writing-order.test.ts`

**Steps:**
- [ ] 写失败测试：全局置顶先于目录、只有 MD／HTML 有图钉、置顶文件不重复、第二列「⋯」含重命名／删除、三种墙排序同步。
- [ ] 确认 RED 后实现树和墙的置顶区，普通目录保留 `writingOrder`。
- [ ] 接入重命名／目录前缀迁移和删除清理，保持非 MD／HTML 导入与预览。
- [ ] 验证对照挑选模式不显示管理按钮，编辑器 dirty 保存与打开文件不变。
- [ ] 运行受影响测试并提交。

### Task 4: 笔记第二列与专辑墙

**Files:**
- Modify: `src/lib/notes-list.ts`
- Modify: `src/components/notes/NotesShelf.tsx`
- Modify: `src/components/notes/NoteRow.tsx`
- Modify: `src/components/notes/NotesWall.tsx`
- Modify: `src/store/index.ts`
- Modify: `tests/notes-list.test.ts`
- Modify: `tests/notes-wall.test.tsx`
- Modify: `tests/note-row.test.tsx`

**Steps:**
- [ ] 写失败测试：单篇与书组 key、置顶区先于普通列表、第二列右键删除、卡片 hover 才显示置顶／删除、书组不批量删除。
- [ ] 确认 RED 后实现两视图、右键菜单和确认框复用。
- [ ] 删除最后一篇书组笔记时清理 pin；普通删除只清对应 key。
- [ ] 验证章节选择、封面生成、评分、类型／时间／评分排序和键盘 focus。
- [ ] 运行受影响测试并提交。

### Task 5: 博客“我的／全部”与 hover「⋯」

**Files:**
- Modify: `src/lib/blog-groups.ts`
- Modify: `src/lib/anthropic-articles.ts`
- Modify: `src/components/anthropic/AnthropicBlogPanel.tsx`
- Modify: `src/components/anthropic/BlogCollectionSection.tsx`
- Modify: `src/components/anthropic/AnthropicArticleRow.tsx`
- Modify: `src/components/anthropic/BlogWall.tsx`
- Modify: `src/store/index.ts`
- Modify: `tests/blog-groups.test.ts`
- Modify: `tests/blog-collection-section.test.tsx`
- Modify: `tests/blog-wall.test.tsx`

**Steps:**
- [ ] 写失败测试：我的置顶跨三组、全部共用 URL pin、系统固定项优先、原分组标识、卡片按钮 hover、更多菜单移出不关。
- [ ] 确认 RED 后实现第二列与墙的全局置顶区及置顶拖拽。
- [ ] 保持 saved／read／favorite 迁移、推荐理由、删除、来源筛选和独立折叠。
- [ ] 验证 URL slug 迁移和抓取失败不误清 pin。
- [ ] 运行受影响测试并提交。

### Task 6: 书籍

**Files:**
- Modify: `src/components/books/BookListColumn.tsx`
- Modify: `src/store/index.ts`
- Modify: `tests/book-list-column.test.tsx`
- Modify: `tests/books-store.test.ts`

**Steps:**
- [ ] 写失败测试：置顶区先于普通书架、图钉不选书、右键删除打开原确认、卡片按钮 hover／focus 显示、章节顺序不变。
- [ ] 确认 RED 后实现书籍置顶区、置顶区顺序与右键菜单。
- [ ] 删除成功清 pin，重解析保留 pin，最近阅读和笔记标识不回归。
- [ ] 运行受影响测试并提交。

### Task 7: 总体验证与文档现状

**Files:**
- Modify: `AGENTS.md`
- Modify: `docs/README.md`
- Modify: `docs/superpowers/specs/2026-11-23-content-pinning-across-sources-design.md`
- Modify: `docs/superpowers/specs/2026-11-24-content-pinning-across-sources-design.md`
- Modify: `docs/superpowers/plans/2026-11-24-content-pinning-across-sources.md`
- Modify: `e2e/source-map.json`（仅新增或调整 E2E spec 时）

**Steps:**
- [ ] 运行本功能全部受影响 Vitest，修复回归，不扩大到无关全量测试。
- [ ] 运行 `npx electron-vite build`。
- [ ] 把 spec 标为 current 并更新 AGENTS.md 与 docs 索引；旧 11-23 spec 保持 superseded 指针。
- [ ] 运行 `npm run docs:check` 和 `git diff --check`。
- [ ] 检查最终 diff 只含本功能，汇报分支、提交、测试和 worktree；请求合并许可，不归档未完全验收的需求。
