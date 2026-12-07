# Book Inline Figures and Safe Reparse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship conservative inline PDF figures and a book migration path that provably leaves notes and chapter sidecars unchanged.

**Architecture:** PDF extraction produces relative image assets alongside chapter Markdown; the reader resolves assets only for display. Reparse writes staging output, validates stable chapter titles, then selectively replaces main chapter files with per-book rollback. A separate CLI enforces notes hashes and the Jobs-to-be-Done exclusion.

**Tech Stack:** Electron 30, TypeScript, pdfjs-dist, @napi-rs/canvas, Vitest, vite-node.

**Spec:** `docs/superpowers/specs/2026-12-08-book-inline-figures-safe-reparse-design.md`

## Global Constraints

- Do not write the real library during development tests.
- Do not modify `<学习库>/notes/**` in reparse or migration code.
- Never delete the whole `chapters/` directory during reparse.
- Keep all chapter sidecars and unknown user files byte-identical.
- Exclude `Intercom on Jobs-to-be-Done` from batch migration.
- Main remains protected; implementation stays in `codex/book-figure-inline-spike`.

---

### Task 1: Production figure extraction

**Files:**
- Create: `electron/lib/book-figures.ts`
- Delete: `electron/lib/book-figure-spike.ts`
- Modify: `scripts/spike-book-figure-inline.ts`
- Test: `tests/book-figure-spike.test.ts`

**Interfaces:**
- Produces: `extractBookFigures(pdfPath, pages): Promise<{ pages: string[]; assets: { file: string; data: Buffer }[] }>`
- Keeps: `detectTopCaptionFigure`, `cropRenderedPage`, `replaceFigureTextWithImage` for focused tests.

- [ ] Add failing tests proving relative `../assets/` links and conservative failure fallback.
- [ ] Run `npx vitest run tests/book-figure-spike.test.ts` and confirm the new assertions fail.
- [ ] Move the spike implementation to `book-figures.ts`, return asset buffers, and skip unsuccessful replacements without failing import.
- [ ] Re-run the test and the real Chapter 2 vite-node probe in a new temporary directory.
- [ ] Commit with `feat: extract inline PDF figure assets`.

### Task 2: Import and reader integration

**Files:**
- Modify: `electron/lib/books.ts`
- Modify: `src/components/books/BookReader.tsx`
- Create: `src/components/books/use-book-chapter-images.ts`
- Test: `tests/books-import.test.ts`, `tests/book-reader-polish.test.tsx`

**Interfaces:**
- Consumes: Task 1 `extractBookFigures`.
- Produces: imported `assets/*.png`; `useBookChapterImages(chapter): string` for display only.

- [ ] Write failing tests for imported figure assets and raw-versus-display Markdown.
- [ ] Run the two focused test files and confirm failure.
- [ ] Write assets inside the import staging directory and bump `BOOK_PARSER_VERSION` to 6.
- [ ] Resolve only local chapter images through `ipc.readAssetAsDataUrl`; keep assistant/copy content raw.
- [ ] Re-run focused tests and commit with `feat: render imported book figures`.

### Task 3: Sidecar-preserving reparse

**Files:**
- Modify: `electron/lib/books.ts`
- Test: `tests/books-reparse.test.ts`

**Interfaces:**
- Keeps: `reparseBook(lib, dirAbs): Promise<BookJson & { dir: string }>`.
- Adds: stable-title precheck and protected-file verification.

- [ ] Add failing tests containing `.assistant.md`, `.annotations.md`, `.guide.md`, an unknown file, `cover`, and `bookGuide`.
- [ ] Assert a title-changing result rejects before replacing the old chapter.
- [ ] Implement selective main-chapter writes, asset writes, metadata preservation, and rollback.
- [ ] Run `npx vitest run tests/books-reparse.test.ts` and confirm all cases pass.
- [ ] Commit with `fix: preserve book user data during reparse`.

### Task 4: Explicit guarded migration CLI

**Files:**
- Create: `scripts/reparse-books-safely.ts`
- Create: `scripts/lib/file-manifest.cjs`
- Test: `tests/book-migration.test.ts`

**Interfaces:**
- Produces: `fileManifest(root)` and CLI `reparse-books-safely <library> --apply`.
- Defaults to dry-run; `--apply` requires no running Electron and verifies notes after every book.

- [ ] Test exclusion, dry-run, hash comparison, and stop-on-notes-change using temporary directories.
- [ ] Run `npx vitest run tests/book-migration.test.ts` and confirm failure before implementation.
- [ ] Implement the manifest and CLI with per-book reports and no implicit real-library default.
- [ ] Re-run tests and commit with `feat: add guarded book migration command`.

### Task 5: Integrated verification and handoff

**Files:**
- Modify: `AGENTS.md`, `e2e/source-map.json` only if new source coverage requires it.

- [ ] Run all affected Vitest files.
- [ ] Run `npx electron-vite build` and `npm run docs:check`.
- [ ] Restore generated `src/assets/painting-manifest.json` before committing.
- [ ] Run the real Decision Analysis probe into a fresh temporary directory and inspect the cropped figure and rebuilt Markdown.
- [ ] Request read-only code review and resolve Critical/Important findings.
- [ ] Report the branch, test evidence, backup path, and ask for merge approval; do not migrate real books before merge.
