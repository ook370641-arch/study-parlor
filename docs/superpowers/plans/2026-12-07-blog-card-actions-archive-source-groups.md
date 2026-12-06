# 博客卡片操作、归档与来源分组 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 统一博客卡片 hover 操作，提供紧凑可恢复归档，并仅在具体来源下增加状态分组。

**Architecture:** 归档作为 `.collection.json` 的用户状态，不污染网络文章缓存。渲染层复用现有分组派生和卡片组件；筛选类型增加仅「全部」可用的 `archived`。

**Tech Stack:** React 18、TypeScript、Zustand、Electron IPC、Vitest。

**Spec:** `docs/superpowers/specs/2026-12-07-blog-card-actions-archive-source-groups-design.md`

## Global Constraints

- 不修改全部来源布局；不删除任何用户文章或附属数据。
- 不运行会启动 Electron 的 E2E；只做定向 Vitest、`npx electron-vite build`、`npm run docs:check`。

### Task 1: 卡片操作栏一致性

**Files:** 新建共享 `BlogCardActions.tsx`；修改 `AnthropicArticleRow.tsx`、`BlogCollectionSection.tsx` 及对应测试。

- [x] 先写三种卡片同位、同尺寸、无截断及操作不冒泡的失败测试。
- [x] 共享独立操作行，直接保留置顶/收藏/已读，把删除收进「⋯」。
- [x] 跑相关测试并提交。

### Task 2: 可恢复归档

**Files:** `src/types/index.ts`、`electron/lib/blog-collection.ts`、`electron/ipc/anthropic.ts`、`electron/preload.ts`、`src/store/index.ts`、筛选与卡片组件及测试。

- [x] 先写归档快照、幂等、恢复、持久化和筛选切换的失败测试。
- [x] 加 `archived` 记录、IPC、store action 与卡片菜单；已归档卡显示恢复。
- [x] 「全部」来源下拉追加紧凑「已归档」，切回「我的」时回退全部来源。
- [x] 跑相关测试并提交。

### Task 3: 具体来源分组与非博客过滤

**Files:** `AnthropicBlogPanel.tsx`、`BlogWall.tsx`、双进程 `anthropic-sections.ts`、抓取测试与墙/面板测试。

- [x] 先写全部来源不变、具体来源非空分组、置顶去重及团队页过滤的失败测试。
- [x] 实现最小分组和过滤，保留现有共享顺序。
- [x] 跑全部受影响测试、构建和 docs 检查并提交。
