# Book PDF Cover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render and persist real PDF first-page covers, then reuse them in the book list and book notes.

**Architecture:** A focused main-process cover module owns PDF rendering and safe cover IO. Existing book import/list flows persist and backfill covers; renderer changes only consume `coverUrl`.

**Tech Stack:** Electron main process, pdfjs-dist, @napi-rs/canvas, React, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-book-pdf-cover-design.md`

## Global Constraints

- Render only PDF page 1; never call an LLM.
- Cover failure never blocks book import or list loading.
- Do not edit the protected main workspace or launch Electron/E2E.

---

### Task 1: PDF cover rendering and persistence

**Files:** `electron/lib/book-cover.ts`, `electron/lib/books.ts`, `tests/book-cover.test.ts`, `tests/books-import.test.ts`, `package.json`, `package-lock.json`

- [x] Write failing tests for rendering the vector PDF fixture, safe cover metadata/data URLs, and non-blocking failure.
- [x] Run the tests and confirm the expected missing-module/failing assertions.
- [x] Add @napi-rs/canvas and implement the smallest renderer and persistence flow.
- [x] Re-run the tests and inspect generated PNGs from the three real books.

### Task 2: IPC, notes, and book-list presentation

**Files:** `electron/ipc/books.ts`, `electron/lib/notes.ts`, `src/types/index.ts`, `src/components/books/BookListColumn.tsx`, `src/components/notes/NoteMetaHeader.tsx`, related targeted tests

- [x] Write failing tests for `BookEntry.coverUrl`, PDF-cover priority in book notes, and thumbnail/no-thumbnail rendering.
- [x] Confirm RED, then implement the data mapping and minimal UI changes.
- [x] Re-run all affected unit tests.

### Task 3: Documentation and delivery

**Files:** `AGENTS.md`, `docs/README.md`, `e2e/source-map.json`, notepad archive via the running app's safe state channel

- [x] Update current-state docs and source-map coverage for the new module.
- [x] Run targeted Vitest, `npx electron-vite build`, and `npm run docs:check`.
- [x] Review the diff, commit on `codex/book-smart-cover`, archive notepad item `nmws1kh6d47lq`, and report without merging.
