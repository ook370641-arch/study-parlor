# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## 项目概述

学者夜话 (Study Parlor) —— 本地 Electron 学习助手，用 Kimi API 做苏格拉底式辅导。管理用户本地的 `.md` 学习笔记。

- **技术栈**: Electron 30 + React 18 + TypeScript + Tailwind CSS + Zustand
- **构建**: electron-vite (无独立 vite.config.ts)
- **测试**: Vitest
- **打包**: electron-builder (Windows nsis)

## 未来两周核心目标：点亮灯火计划

**时间范围**：2026-12-22 至 2027-01-05。第一期已完成合并并推送远程；后续按「第二期对话页 → 第三期素材页 → 第四期配置页」逐页精修。

- 实时进度总控：`docs/点亮灯火计划/项目总控.md`（只写进度/里程碑；详细 WBS/范围/风险与日志在 `docs/点亮灯火计划/delivery/`）。普通改动不维护决策表；只有下述 L2 不可逆决策才在归属模块 `README.md` 留短决策块。
- 模块文档地图：`docs/点亮灯火计划/README.md`（按 runtime/conversation/agents/skills/materials/settings 分模块；旧拆分文件路径已删除）；产品/界面基准 `docs/点亮灯火计划/modules/conversation/prd-conversation.md` 与 `docs/点亮灯火计划/modules/settings/prd-product-and-compat.md`；真实参考原图在 `docs/点亮灯火计划/ref-screenshots/`，第一期实机验收截图在 `docs/点亮灯火计划/verification-screenshots/`。
- 代码入口：封面「点亮灯火」→ `src/pages/Echo.tsx`（3 标签 `对话/素材/配置`），状态 `src/store/echo.ts`；主进程核心在 `electron/lib/echo/` 与 `electron/ipc/echo.ts`。
- 核心红线与现行底座（D28–D31）：绝不回写 `notes/` 等原笔记正文；学习库内写 `<学习库>/点亮灯火/`，并允许维护用户明确授权的跨模块共享 `<学习库>/.catalog.json`（与夜航简报共用统一摘要库）和 `<学习库>/.briefing-changes/`（共享变更/快照）；ASR Key 仍加密存 `~/.studyparlor/asr-key.enc`。Agent 配置/记忆/会话、Team 原生 `CODEX_HOME` 与技能物化均在学习库内。现行对话走 Codex `app-server`（`electron/lib/echo/team/`），技能按 Codex 原生 `SKILL.md` 按需加载；A 社抓取与 24 小时轮询共用 `electron/lib/anthropic-refresh.ts`：随应用启动与进入点亮灯火时检查，距上次完整轮询满 24h 自动同步（无 5s 启动定时器）；A 社新博客只进后台摘要/diff 与 `anthropic-background.json` 不透出主群，录音就绪与非 A 社本地资料变更作为 `kind=event` 卡片进主群并触发主助理非交互回复（审批自动拒绝、子任务委派继承非交互）。ASR 只保留本地离线 SenseVoice 与阿里云百炼两种，旧 `openai-compatible`/`volcengine` 分支已删；录音独立存放 `点亮灯火/recordings/<id>/`（含原声、逐字稿与 `runs.json` 解析流水），左栏「录音」页签含「录音库 / 解析记录」。详见 `docs/点亮灯火计划/modules/skills/README.md` 与 `docs/点亮灯火计划/modules/skills/triggers-and-agent-events.md`。
- macOS 跑 Echo E2E：统一用 `node scripts/e2e-echo-run.cjs`（已内置 `--use-mock-keychain` 防系统钥匙串弹窗、`caffeinate -dims` 防 Idle Sleep、`--workers=1` 串行 0 retry、`PLAYWRIGHT_HTML_OPEN=never` 防报告服务器驻留、预置模型全指本地 mock），本机无系统 `ffmpeg` 时用 `FFMPEG_PATH` 指向独立安装的 `ffmpeg-static`，勿在 `/tmp` 存二进制。

## Codex 默认开发隔离流程

为保护用户正在主工作区通过 `npm run dev` 使用的应用，所有代码修改默认采用独立 branch + worktree。

1. 开始修改前，从用户当前集成分支创建 `codex/<任务名>` 分支。
2. worktree 必须放在主工作区之外的兄弟目录，例如 `../study-parlor-worktrees/<任务名>`；禁止放在主仓库内部，避免被 Vite 监听。
3. 所有源码编辑、依赖安装、单元测试和构建均只在独立 worktree 中进行。此流程明确授权在该分支提交代码；未经用户另行要求，不推送远程。
4. 主工作区视为受保护区域：开发期间不得直接编辑其中文件，也不得合并、rebase、切换分支或重启其开发服务。
5. 未经用户明确确认，不得启动第二个应用实例，也不得运行可能启动 Electron、占用开发端口或执行进程清理的 E2E 测试。
6. 完成后汇报修改内容、测试结果、分支及 worktree 路径，并询问是否合并。用户要求“提交并推远程”时，视为同时明确要求合并到当前集成分支：必须完成合并，不能只推送 `codex/` 分支后停手；用户明确不要求合并的除外。
7. 合并前须有用户明确授权（包括第 6 条所述“提交并推远程”）。合并可能触发应用刷新或重启，应提醒用户先保存工作；合并后确认主工作区运行的是新代码。
8. 合并并验证后再清理 worktree；有未提交改动、测试失败或合并冲突时停止并汇报。
9. 纯阅读、解释、文档问答不创建 worktree；用户明确要求直接在当前工作区修改时，以用户要求为准。

执行时还需检查：

- 主工作区已有未提交改动时，不得贸然合并；先说明情况并采取保留措施。
- 本仓库同时在 Windows 与 Mac 两台电脑迭代，两边各有 Orca 与同名「狐狸枪」bot：代码汇合只认 GitHub `origin/main`，开工与合并前先核对远端最新提交，跨机共享结论写进模块 README 决策表，不依赖某台电脑上的聊天记忆。
- 记事板认领记录 `~/.studyparlor/notepad-claims.json` 只存在本机、不进 Git：双机并行处理记事板需求前必须明确按条目/模块分工，不能靠认领文件防跨机撞车。
- worktree 首次使用时需要安装独立的 `node_modules`，否则无法独立构建和测试。

### 夜航简报评审历史

逐轮 Impeccable 双代理评分、代码基线 commit 与余留项记录见 `docs/impeccable/briefing-ui-rounds.md`（全量逐条快照在本地 gitignore 的 `.impeccable/critique/`）。

## 常用命令

### Windows 桌面开发启动器

需要创建或更新桌面「学者夜话（开发）」图标时，按 `.agents/skills/desktop-dev-launcher/SKILL.md` 执行；通用 EXE 位于 `resources/dev-launcher/StudyParlorDev.exe`。

```bash
# 开发模式（需要保持终端运行）
npm run dev

# 构建生产版本
npm run build

# 打包 Windows 安装包 → release/ 目录
npm run package

# 运行所有测试
npm run test

# 测试监视模式
npm run test:watch

# 运行单个测试文件
npx vitest run tests/prompts.test.ts
```

### 清理开发环境

如果 `npm run dev` 启动变慢或出现端口占用，通常是之前的 Electron 进程没有干净退出：

```bash
# Windows
taskkill /F /IM electron.exe /T
taskkill /F /IM node.exe /T
rm -rf .electron-cache
```

从 v1.1.x 起，`scripts/dev.js` 会在启动前自动执行上述清理。

## E2E 定向测试

功能迭代后跑定向测试（按 git diff 匹配 `e2e/source-map.json`），**不跑全量**。全量 E2E 不作为合并前门禁，仅在用户明确要求时运行。

```bash
node scripts/e2e-changed.js --run             # 执行受影响 spec（自动先构建 out/）
node scripts/e2e-changed.js --run --no-retries # 本地迭代加速（失败不翻倍）
node scripts/e2e-changed.js                    # 仅列出（不执行）
npm run test:e2e                               # 全量（仅用户明确要求时）
```

> E2E 跑 `out/` 构建产物：`e2e-changed.js --run` 自动先构建；手动 `npx playwright test` 前须先 `npx electron-vite build`。并行 workers 已配置。

**单元测试同理**：改哪个文件就跑哪个测试，不跑 `npx vitest run`。改 3 个以内文件时手动指定路径。

**source-map 维护**：新建 E2E spec 或新增页面/组件/IPC 模块时，必须同步更新 `e2e/source-map.json` ——在对应 group 的 `specs` 中添加新 spec，或新建 group（全新功能域）。`e2e-changed.js` 运行时会自动检测未被任何 group 覆盖的孤儿 spec 并输出 WARNING。

## 路径别名 (tsconfig)

- `@/*` → `src/*`
- `@shared/*` → `src/types/*`
- `@electron/*` → `electron/*`

## 架构总览

### 进程隔离与通信

三层结构：**主进程** (`electron/main.ts`) → **Preload** (`electron/preload.ts`) → **渲染进程** (`src/`)

- 严格 `contextIsolation: true`, `nodeIntegration: false`
- IPC API 定义在 `src/types/index.ts` 的 `IpcApi` 类型中
- IPC 处理器按域拆分在 `electron/ipc/{files,llm,state}.ts`

### LLM 层 (`electron/lib/`)

`kimi.ts` 封装 Kimi Coding API (OpenAI 兼容端点)。**关键约束**：该 API 要求特定 User-Agent (`'claude-code/0.1.0'`)，否则返回 403。使用 undici Agent 做连接池 keep-alive。

`prompts.ts` 负责系统 prompt 装配链，这是一个**顺序拼接**过程：

1. `learner-base.md` (基座)
2. `mode-review.md` (仅 review 模式，注入文件 body)
3. `difficulty-mid.md` 或 `difficulty-low.md` (条件注入)

卷宗由 `profile-prompt.ts` 的 `withProfilePrompt` 在 `kimi.ts` 的 `buildChatBody` 统一注入，流式与非流式请求共享同一实现；各功能 prompt 不再重复拼接 profile。

`llm-tasks.ts` 封装非流式调用（灵感生成、归档 finalization）。

### 设置中心

- `src/pages/Settings.tsx` 是三栏外壳：左栏复用 `BriefingSourceSidebar` 保留「写作 / 博客 / 书籍」来源，中栏复用 `BriefingListColumn`（标题「设置」）合并展示「常规 / 卷宗 / 扩展」及其子导航，右栏由 `GeneralSettings` / `ProfileSettings` / `ExtensionSettings` 承载内容；点击来源返回对应简报页。
- 常规子页固定为「AI 与搜索 / 界面与画作 / 学习库与归档」；扩展含「我的语言 / 自选配图 / 本地 Agent 打通」，原扩展学习库说明并入「学习库与归档」。
- 主页只保留设置入口；简报原烛光位置改为设置入口。设置页不再提供「返回夜话」按钮，通过来源栏返回简报、通过封面按钮返回封面。旧 `profile` / `extension` 独立路由已移除。
- 设置页右上角保留换画，版式切换替换为界面字号的 `− / +`，与写作页共用 `writingUIFontSize` 并直接缩放设置导航与右侧内容，来源列保持固定字号；学习第二列与界面控件跟随界面字号（`studyFontSize` 随 `writingUIFontSize` 同步），正式 Study 页仍保留版式切换。

### 夜航简报双字号与主题约束（2026-12-27）

- **双字号旋钮**：夜航简报只保留「阅读字号」（`briefingFontSize`，驱动博客/书籍/写作/笔记正文与标题、学习报告正文）与「界面字号」（`writingUIFontSize` 并同步 `studyFontSize`，驱动列表、树、工具栏等 UI）两个旋钮；右上 `BriefingReaderControls` 并排显示「阅读」「界面」两组步进器（阅读对沿用原 `-font-size-*` testid，界面对用 `-ui-font-*` testid），列表标题与 meta 由 `--briefing-list-title-size` / `--briefing-list-meta-size` 驱动。写作列表列头随 `文章/仓库/笔记` 动态显示，列表栏收起状态存 localStorage 持久化。笔记仍保留在写作内（`文章/仓库/笔记`），不单列来源。
- **双主题硬约束**：`NotesShelf`/`NoteRow`/`NoteMetaHeader`、写作工具栏、博客列表分组头、聊天面板与下拉弹层必须按 `briefingTheme` 分支颜色，禁止 `void theme` 或硬编码浅色字；`BriefingListColumn` 报纸浅底显式设深字色作为子元素兜底色。 笔记来源/排序筛选只在 `NotesShelf` 一处渲染（`NotesWall` 经 `showFilters={false}` 关闭重复筛选），选项标签共用常量。右侧 280–360px 窄栏内的导读/笔记预览/聊天气泡使用独立受限字号（约 14–18px，聊天气泡 15px 且 h1>h2>h3>正文），不直接继承主阅读区 33px 正文；`BriefingReaderControls` 外层及画名标签不拦截点击（`pointer-events-none` + 画名绝对定位出流）。 第三轮确定性收口约定：写作保存状态与 `ConfirmDialog` 弹层同样按 `briefingTheme` 分支，`ConfirmDialog` 内层带 `role="dialog" aria-modal="true" aria-labelledby` 且打开聚焦取消钮；写作保存失败提供重试按钮与 `role="status"`；写作助手 `助手/对照/浏览器` 用 `role="tablist"` + `role="tab"` + `aria-selected`，发送/停止按钮显示中文文字；写作文件树行动按钮 `tabIndex={-1}` 不占 Tab 序列，方向键在容器层生效，`Shift+F10`/`ContextMenu` 键打开行 `⋯` 菜单。博客封面卡传强底部暗渐变 `scrimStyle` 保证标题对比，`AlbumGrid` `minWidth` 保证卡片宽度 ≥210px、日期 `whitespace-nowrap`，0 计数分组不渲染冗余「暂无文章」块；学习报告 `hideHeader` 时用 `stripLeadingReportMetaHeading` 只剥离正文开头重复 H1 与紧邻场次 H2；旁读输入工具按钮与输入分行排列让输入吃满宽度。 博客「推荐记录」分组默认收起为单行摘要（新推荐 `recommendViewVersion` 递增或点击状态条/手动展开时打开），首屏优先展示阅读库；博客在 `<1600px` 且右栏展开时列表栏用 `resolveEffectiveListCollapsed` 做会话内临时收起（不写 localStorage，右栏关/窗口拉宽自动恢复，手动点击优先）；博客无封面兜底标签限制在封面顶部 38% 区域并带独立哑光底。
- 烛光随行及其光层、开关和专属样式已移除；移除墓碑见 `docs/superpowers/plans/2026-11-11-settings-center.md` 与共享 spec。

### 会话生命周期 (`src/lib/`)

渲染进程侧的会话驱动逻辑分散在两个文件中，需配合阅读：

- **`session-runtime.ts`**: 注册 SSE 监听器 (`onLlmChunk`/`onLlmDone`/`onLlmError`)，管理 `sendOrInterrupt`（用户中途发消息时 abort 旧请求并立即发新请求）。会话历史截断策略：`history.slice(-MAX_PAIRS * 2)`，当前 `MAX_PAIRS = 30`。
- **`finalize.ts`**: 结束会话时调用。`progress` 模式 → 调 LLM 提取标题+正文 → 写新 `.md`；`review` 模式 → 在原 `.md` 末尾追加复习记录段 + 更新 frontmatter。

### 状态与持久化

- **运行时状态**: Zustand 单 store (`src/store/index.ts`)
- **持久化状态**: `~/.studyparlor/state.json` (profile / lastUsed / groupInspirations / topicContinueSuggestions / session_count 等)
- **内容置顶**: `<学习库>/.pins.json` 按库保存五类 pin 与置顶区手动顺序；经 `state:get` 叠加、`state:patch` 分流和 Zustand 统一更新，不写入全局 `state.json`
- **迭代记事板**: 开发时读写项目根目录 `notepad.json`（Git 追踪，跨端同步）；打包版读写 `~/.studyparlor/notepad.json`。`notepadItems` / `notepadLog` 首次读取时从 `state.json` 自动迁入，认领仍存 `~/.studyparlor/notepad-claims.json`。
- **环境配置 (`.env`)**:
  - `npm run dev` 时读取项目根目录的 `.env`
  - 打包安装后读取 `~/.studyparlor/.env`
  - E2E 测试时读取临时配置目录的 `.env`
- **学习库**: 用户指定的 `.md` 目录（通过 `.env` 的 `STUDY_LIBRARY_PATH`），应用只读/写，不锁定格式。frontmatter 用 gray-matter 解析，schema 见 `src/types/index.ts` 的 `Frontmatter`。

> 为什么 `state.json` 和 `.env` 分开：`.env` 在开发时放在项目根目录方便编辑；`state.json` 统一放在 `~/.studyparlor`，这样 `npm run dev` 和打包版共享同一份用户状态，E2E 测试通过 `E2E_CONFIG_DIR` 完全隔离。

### 迭代记事板

全局右下角铅笔按钮打开的记事板面板，用户随手记录对应用的迭代需求；入口与面板不再随旁注或写作浏览器左移；记事板打开时暂时隐藏原生浏览器视图，关闭后恢复原页面，避免右下面板被覆盖。**2026-10-19 起条目化**：每条需求三分类（bug / 新功能 / 功能优化），面板 ✓ 完成后自动归档到档案页。

**当用户说"看看我最近的迭代需求"、"看下新需求 / 新功能"、"看下迭代"、"记事板"、"notepad"（或类似表述）时**：直接读项目根目录 `notepad.json` 的 `notepadItems` 字段，同时读取 `~/.studyparlor/notepad-claims.json` 并在汇报中标出已认领条目及认领者。认领文件在工作区外，沙箱读取可能需要提权。**注意：这里说的"新需求 / 新功能"永远指本应用自己的迭代记事板，不要走网页搜索外部产品的功能资讯。** 如果用户问的是某个具体功能点（如"沉浸模式"），先在 `notepadItems` / `notepadLog` 里按关键词匹配条目，命中即汇报原文；未命中再考虑其他解释。

读取待办时若开发应用正在运行，除磁盘文件外还须通过既有 CDP 9222 调用 `window.api.getState()` 核对运行中的 `notepadItems`，以运行态为准；不要仅凭一次磁盘读取就断言没有 bug / 需求。

**当用户说"看下评论"、"追下 issue"（或类似表述）时**：`issue` 专指已完成条目下的评论。只读取 `notepadLog[].comments[]` 中没有 `resolvedAt` 的条目，不要查看或处理 `notepadItems` 里的新需求 / 功能迭代 / bug；已有 `resolvedAt` / `resolution` 的是历史处理记录，不要重复接单。评论挂在已完成条目下，不重新移回待办。

**关键字段（notepad.json）**：

- `notepadItems: [{ id, title?, text, category, createdAt, images? }]` — 待办条目；`category` 为 `'bug' | 'feature' | 'improvement'`；`title` 短标题创建时自动生成兜底（纯图片条目为「图片需求」）；`images` 为图片引用（磁盘格式见下方分离规则），输入框可连续选择/粘贴多图并显示可移除缩略图，待提交、待办、编辑态与档案中的图片均可双击打开原图预览（✕ / Esc 关闭）；编辑待办可增删图片并支持 Ctrl+V 粘贴，只有图片、文字为空也可录入
- `notepadLog: [{ id, title?, text, category, createdAt, resolvedAt, source: 'user' | 'agent', comments? }]` — 迭代档案（已解决），面板「已完成」时间线数据源；`title` 短标题 ≤15 字，skill 归档时由 agent 总结；`comments: [{ id, text, createdAt, images?, resolvedAt?, resolution? }]` 是用户对已完成条目的反馈，点「评论」按钮才展开右侧输入框，局部草稿输入 250ms 防抖自动保存，失焦/收起立即保存（避免逐键全量写盘），无保存/取消按钮，点评论区域外自动收起；评论可粘贴图片，图片随评论持久化并可双击预览；同 ID 评论重开等待旧实例读图保存完成并采用其最终快照，等待中收起/改开会使旧请求失效；待办读图保存期间改开其他待办时排队，保存后自动切换；已有评论（含已处理）可双击继续编辑，清空全部文字与图片即自动删除，无删除按钮
- `notepadFontSize: 'sm' | 'base' | 'lg'`、`notepadPanelSize: { w, h } | null` — 面板字号与自定义尺寸
- `coverNotepad`（纯字符串）已废弃，仅作一次性迁移源（非空且 notepadItems 为空时按行迁入后清空）
- **图片分离存储**：磁盘 `notepad.json` 的 `notepadItems[].images`、`notepadLog[].images` 与两者 `comments[].images` 只存 `"notepad-images/<hash>.<ext>"` 相对引用，图片文件独立放在 `notepad.json` 同目录的 `notepad-images/` 子目录；开发版在项目根 `notepad-images/`（随开发版 `notepad.json` 一起进 Git 跨机同步），打包版在 `~/.studyparlor/notepad-images/`（随打包版 `notepad.json` 只在本机、不进 Git）。旧内嵌 base64 首次被主进程 `loadNotepadData` 读取时自动懒迁移落盘（含 `.bak` 覆写为小 JSON）。
- **Agent 读图与手动维护纪律**：直接读磁盘 `notepad.json` 时若需看截图，用读图工具打开 `notepad.json` 同目录下引用对应的图片文件，不要假设 `images` 里还有 base64；手动认领、归档或改 `notepad.json` 时不要改动或手造 `images` 引用字符串（保留原字段原样，不凭空虚构 `notepad-images/...` 文件名），新图正常走应用内粘贴/选择由主进程落盘。`scripts/notepad-claim.cjs` 只按 `id` 认领不受影响。
- **Git 提交纪律（防 Mac pull 后图片 404）**：在开发版项目根手动改了 `notepad.json` 或触发迁移生成/更新了 `notepad-images/` 时，`git add` / commit 必须把 `notepad.json` 与 `notepad-images/` 相关图片文件一起提交，禁止只提交 `notepad.json` 漏掉图片目录。
- **运行态接口口径**：`window.api.getState()` 返回的 `images` 是可直显的 `sp-notepad-img://local/<文件名>` 地址；`patchState` 写回时兼容协议地址、`notepad-images/` 引用和旧 `data:` base64 三种格式，落盘统一写成 `notepad-images/` 相对引用。

**Agent 接单协议**：用户指定条目后，开始探索或修改前先认领；取消接单时释放。使用当前分支名作为认领者：

```bash
node scripts/notepad-claim.cjs claim <item-id> <current-branch>
node scripts/notepad-claim.cjs release <item-id> <current-branch>
```

已被其他 Agent 认领时默认跳过；只有用户明确要求接管时才在 `claim` 末尾加 `--force`。同一 Agent 重复认领幂等，不设置自动过期。

**归档约定**：agent 完成某条需求后，必须自行把该条目从 `notepadItems` 移入 `notepadLog`（写 `resolvedAt` + `source: 'agent'`），不得要求用户手动点 ✓。**app 运行中不要直接改 state.json / notepad.json**（内存旧值会覆盖），须通过运行应用的 `state:patch` 通道完成同构更新并同步渲染进程 store；开发实例可通过既有 CDP 9222 连接调用。面板/`state:patch` 归档会自动清理认领。应用关闭后可写回 `notepad.json`，再执行上述 `release` 并确认认领已清理。无法归档属于交付阻塞，不得把手动打勾交给用户。详见 `.agents/skills/notepad-triage/SKILL.md`。

**评论处理记录**：agent 实际完成并验证评论要求的修改后，为对应 comment 写 `resolvedAt` 和简短 `resolution`（做了什么、验证结果、提交号），供面板展示和后续 agent 查阅。写回同样禁止直接修改运行中的 app 状态；先请用户关闭 app，再继续写回。

相关代码：`src/components/NotepadPanel.tsx`（双 tab 面板：待完成 / 已完成时间线；已完成条目右侧评论；与入口常驻右下侧）、`src/lib/notepad.ts`（分类猜测/迁移/统计/短标题纯逻辑）、`src/store/index.ts`（`notepadItems` / `notepadLog` / `addNotepadItem` / `resolveNotepadItem` / `saveNotepadComment`）、`electron/ipc/state.ts`（DEFAULT 字段）。

**接单时按 category 自动区分打法**（看到条目先识别类型，不要用同一套流程套所有需求）：

- `bug`：先定位根因再修，优先跑/写一个能复现的测试；禁止只糊表面症状。
- `feature`：动手前先用一两句话跟用户确认交互方案（给默认建议 + 1 个备选），避免大返工。
- `improvement`：对照现状与用户预期，做能达成预期的最小改动；不顺手重构、不扩大范围。

### 文件系统 (`electron/ipc/files.ts`)

- `files:scan` — 扫描 `STUDY_LIBRARY_PATH/*.md`，解析 frontmatter，返回 `FileMeta[]`
- `files:writeProgress` — 写新 `.md`，自动处理重名（后缀加 `-HHMM`）
- `files:appendReview` — 在原文件末尾追加复习记录段，更新 frontmatter 的 `review_count` 和 `last_reviewed`
- `files:recoveryDump` — IO 失败时把会话内容暂存到 `~/.studyparlor/recovery/`

### 推荐逻辑 (`electron/lib/llm-tasks.ts`)

- `generateContinueSuggestions` — 根据主题历史生成续谈推荐
- `generateGroupInspiration` — 根据分组内主题生成分组灵感

### 学习来源（2026-11-21）

- 夜航简报现有四来源：学习 / 写作 / Anthropic 博客 / 书籍；学习位于首位。学习图标使用金／橙／玫红渐变「书页烛火」线性 SVG，由打开的书页与上方烛火组成，不含光晕或火星，普通、选中与折叠态均保留彩色，不再使用黑白 `✦` 字符。`briefingSource` 持久化，封面「夜航简报」恢复上次来源，无合法历史回退写作；「点亮灯火」保留原位但仅 `aria-disabled`，不再进入旧首页。学术主题的来源选中态统一使用 ember 暖色文字、浅底与左边线，折叠后来源列及当前图标仍保留。
- 学习来源使用 `StudySourcePanel`（可收起分组／主题／session 树，分组默认收起以区别于学习墙，界面控件用 `STUDY_FONT_STYLES` 档位）+ `StudyWall`（页头 `h1` 与分组 `h2` 层级、页头单一「ⓘ说明」菜单收纳复习与图表说明、分组前的独立意外之径、分组内推荐与主题／session 列表墙）+ `StudyTopicBoard`（历史 session 与报告／对话／图表／寓言／复习页签，报告正文用 `var(--briefing-body-size)` 阅读字号且报告页不重复铺大标题）。每个非空分组均可有推荐卡；推荐与主题共用同一多列容器，推荐卡固定为一个主题行高且标题／钩子单行截断，窄屏占满内容区，宽屏与主题单列等宽，不独占一行留下右侧空白。主题标题与 chevron 只展开／收起 session；续谈、重命名、归档保持主题级，session 行固定「报告｜图表｜寓言｜复习／复检记录｜注销」五项操作（未生成的图表／寓言用虚线弱化表示生成动作，「注销」显示文字并保留确认弹窗），不展示对话或待复习／已复习状态。置顶与普通主题在宽屏均为双列，展开后的 session 历史同样在主题内部双列排列，窄屏回退单列。报告、对话、寓言等文字产物与其他阅读正文一样使用可用宽度，不再限为 720px／600px 居中窄栏，产物滚动条仅滚动时短暂显示。分组指南纳入设置的信息说明开关；推荐策略入口位于页头下方独立行，不与右上工具重叠。旧 `Home`、`StudyLibrary`、`SessionViewer`、`GroupRibbon` 已移除，主题不再分页。
- 新建、重命名、解散分组，主题继续、复习、重命名、归档，后台归档占位与报告，图表／寓言生成和卫星拖拽均沿用原 IPC 与文件格式；归档主题不进入树或墙，仍在设置中恢复。
- 正式学习页同样常驻来源列和学习第二列，二者独立收起。切来源、打开其他主题与返回前先保存快照，失败留在当前会话；后台 SSE、外部资料与摘要按 `abortId` 守卫，恢复同一 live session 时不重复 kickoff。
- 外部资料保留资产卡，完整摘要改为学习工作区「对话／外部资料」页内页签，不再使用独立 `ExternalSummaryPanel`。
- 新的小径本地资料除上传文件外，可经二级弹窗直接选择写作资料／仓库／笔记；复用只读挑选器与 `LocalMaterial` 注入、归档链路，单份 ≤512KB。

### 博客推荐墙与学习辅助控件对比度契约

- 学习推荐卡钩子（`GroupRecCard`/`WildCardRecCard`）与搜索占位符颜色统一取 `src/lib/briefing-ui-contract.ts` 的 `BRIEFING_CONTRAST_TOKENS`（由 `tests/briefing-p1p2-contract.test.tsx` 断言在其真实背景上 WCAG 对比度 ≥4.5:1），搜索框不得加 `outline-none` 吞掉全局焦点环。写作助手在报纸版下 `WritingAssistantPanel` / `WritingAssistantMessages` / `WritingAssistantInput` 三件套同步走浅底深字分支，`ArticleDivider` 传真实 `theme`；写作助手输入区用底部 `pb-16` 垂直避让右下记事本按钮。

### Anthropic 博客阅读

- 博客／书籍简报阅读器中的 GIF 默认只显示静态首帧，用户点击「播放动画」才加载动画，可切回静态图。博客正文不随鼠标悬浮或导读章节联动显示橙色选中态。
- 博客与书籍的聊天统一称「旁读」，默认直接回答；模型按需调用苏格拉底引导、联网搜索，相关博客只在用户明确提出需求时调用。旁读不再有搜索／苏格拉底开关，深度思考保留；工具开始、完成与失败以弱色、默认折叠的记录随会话持久化。相关博客对全部有效候选做标题粗筛（≤400 篇／批并行）→ 汇总 ≤24 篇补摘要（≤240 字符）做语义精选（≤5 篇），不做关键词淘汰；完整目录与封面不进入主模型上下文，单批失败保留其他批次结果并标记不完整。卡片经 `importAnthropicArticle(url, { open:false })` 仅保存不跳转。旁读浮窗与右栏页签共用会话、工具和流式状态，浮窗可拖拽／缩放，位置与尺寸在放置切换时保留但不跨重启。
- 对照按主文路径（博客文章／书籍章节）保存单篇映射：显式选择优先，无显式映射时恢复已有关联笔记，无笔记则清空，不自动创建；切换主文、章节、来源或重进对照均不得残留旧主文对照。文章／仓库复用 `writingCompanionMap` 恢复各自主文的对照文。
- 博客／书籍右栏四个页签以竖线分隔；折叠与展开只改变右栏可见性，保留先前选定的页签。对照笔记快捷入口按「新建当前笔记／打开已有笔记」显示 hover 文案；对照恢复时按需加载笔记元数据，AI 笔记入口不依赖先进入书架；对照头部为笔记快捷入口预留独立空间，不与 AI／分割线按钮重叠；可编辑对照的 gutter「+」仅在编辑器聚焦后显示。
- 博客不进入博客自身的对照槽：仅右栏展开且实际显示对照时，点击博客只提示「博客不能加入对照，请从写作或笔记中选择」，主文与当前对照均保持不变；右栏折叠或显示导读／旁读／浏览器时正常切换主文，残留的 `articlePanelMode = 'companion'` 不拦截。对照文仍通过写作挑选器选择。

### 写作功能 (`electron/lib/writing-tree.ts`, `electron/lib/writing-catalog.ts`, `electron/lib/writing-assistant/`)

夜航简报来源之一（写作；当前三来源 = 写作 / Anthropic 博客 / 书籍，书籍见下节）。Typora 式 WYSIWYG Markdown 编辑 + 分组目录树管理 + AI 写作助手。

- **存储**: `<学习库>/writing/` (新写作) + `<学习库>/repository/` (过去积累)，分组 = 嵌套子目录
- **编辑器**: Milkdown v7 (ProseMirror)，所见即所得，产出纯 `.md`
- **AI 助手**: 停靠式右栏面板，渐进式披露（`read_local` 单一本地读取工具），网络搜索 + 思考深度开关
- **对照冻结**: 对照面板展开时，文章、仓库、笔记等所有打开请求只切换对照文，主文保持冻结；折叠面板后才恢复正常主文切换。
- **主进程模块**: `electron/lib/writing-tree.ts` (CRUD)、`electron/lib/writing-catalog.ts` (摘要)、`electron/lib/writing-assistant/` (工具协议/循环)
- **IPC**: `electron/ipc/writing.ts` (文件树)、`electron/ipc/writing-assistant.ts` (AI 对话)
- **渲染组件**: `src/components/writing/` (编辑器/树/工具栏)、`src/components/writing-assistant/` (助手面板)
- **专辑墙视图**: 文章／仓库固定使用响应式双列列表（窄屏单列），顶级分组、子分组与文件列表用逐级减弱的圆角容器、底色和字号区分层级；字数／类型和修改时间位于标题下方，有封面时显示缩略图（无封面的 Markdown 不占位），不显示文件路径，保留删除，不提供卡片切换或封面生成入口；博客与笔记继续使用卡片。
- **持久化**: `state.json` 字段 `writingFontSize`/`writingTone`/`writingWallViewMode`/`assistantSearchEnabled`/`assistantThinkingEffort` 等
- **全文复制**: 写作与笔记编辑器通过共享 `CopyFullTextButton` 复制当前完整 Markdown 正文；书籍章节与博客阅读器使用同一入口，图标位于右上常驻阅读工具栏的换画按钮右侧（报纸版式无换画时为最左），正文标题区不再重复显示。
- **行为基准**: 编辑器行为以当前代码与 `tests/writing-*.test.ts` 为准；旧设计快照（如 `docs/superpowers/specs/2026-08-11-writing-paste-and-formatting-design.md`）仅作按需参考，不作改动前强制阅读项

### 书籍来源（简报第三来源，2026-10-27 上线）

导入本地 PDF 或同一目录的 Markdown 文档序列 → 写入 `<学习库>/books/<书名>/`（PDF 复制为 `source.pdf`；Markdown 按文件名自然排序，每个文件一章）→ 切章为 `chapters/*.md`。扫描版 PDF 明确报错不入架；Markdown 章节标题取首个 H1（无则取文件名），无页码时阅读器只显示章号。核心映射：**书 = 来源，章 = "文章"**，章节完整复用导读/对照/旁注/笔记体系。

- **新用户内置书（2026-11-16）**：`resources/default-books/` 保存两本书的净化快照（原件 + `book.json` + 解析章节，不含任何导读/对话/标注）。仅在首次 `setup:writeConfig` 时由 `electron/lib/default-books.ts` 复制；同名目录跳过，失败留在向导供重试。后续换库、升级与删书不补发，现有学习库不受影响；打包经 `electron-builder.yml` 的 `extraResources` 携带。

- **主进程**: `electron/lib/book-parse.ts`（目录页解析/页码偏移/章节切分 + 版面重建纯逻辑）+ `electron/lib/books.ts`（库 IO）+ `electron/lib/book-cover.ts`（PDF 首页原封面渲染与回填）+ `electron/lib/book-guide.ts`（章节导读）+ `electron/ipc/books.ts`（`books:list / import / chapters / readChapter / bookGuide / delete` 六通道）
- **原封面（2026-11-24）**：PDF 导入后完整渲染第 1 页为 `cover.png`，`book.json.cover` 记录 `{ file, sourcePage }`；已有 PDF 书在书籍或笔记列表加载时补齐，失败不阻断导入或阅读。书籍列显示 40×56 缩略图，无封面不占位；书籍笔记优先使用对应 PDF 原封面，不再为其提供重新生成入口。Markdown 文档序列没有 PDF，不生成原封面。
- **正文重建（parserVersion 6）**: `itemsToRows` 保留每行的 `y/h/x0/x1` → `rowsToBlocks` 按行距/字号/首行缩进判段与标题层级 → `blocksToMarkdown` 输出 `##`/`###`；左边距取多数正文行起点，编号或字母列表先合并局部缩进续行。高置信度的顶部 `Figure` 图题会渲染为 `assets/*.png`，章节只保存相对路径，BookReader 展示时经既有资产 IPC 加载，旁读与复制仍使用原始 Markdown。低置信度版式保留原文字层。
- **重解析**: `books:reparse` 先精确比较新旧章节标题，不一致则拒绝并保留旧书；一致时原子替换正文，并原样回迁 `.assistant.md`、`.annotations.md`、`.guide.md` 与其他用户文件，保留封面、全书导读和笔记关联；`book.json` 与已有图片资产也纳入失败回滚。重解析、全书导读和封面回填共用按书写入锁，批量迁移同时检查开发版与安装版进程。`parserVersion < 6` 的旧书在书架显示「重新解析」。除 JTBD 外的批量迁移使用 `scripts/reparse-books-safely.ts <学习库> --apply`，仅在 Study Parlor 未运行时执行，逐书核对笔记目录哈希，Markdown 书与目录变化书跳过。
- **渲染**: `src/components/books/`（BookPanel / BookListColumn（书卡任意区域长按 200ms 即可拖拽排序、卡内移动不取消计时，顺序由 `booksOrder` 持久化，卡片另提供可聚焦 `⋯` 上移／下移菜单；展开章节列表限高独立滚动但仍直接附属书卡；书卡不重复展示全书导读摘要；无独立 chevron 列，点击其他书卡会选中并展开，点击当前书卡折叠／展开，各书展开状态保留；有无封面使用同高内容区，标题最多两行；章节直接附属书卡、不显示目录标题行或分区染色，章节行 hover 显示完整标题；圆点标记最近阅读，非空普通笔记与 AI 笔记在章节行末分别显示 `●` / `✦`，AI 标识优先） / BookReader）；store 字段 `booksList` / `activeBookDir` / `activeBookToc` / `activeChapter`；`booksLastChapters` 按书恢复最近章节并滚动定位，`booksLastChapter` 保留全局最近阅读，`bookScrollMemory` 以规范化书目录为 key、每书只保存当前章节的滚动位置，旧全局单槽在启动时迁入所属书，划词备注/五色高亮与博客共用 `ArticleAnnotations`
- **导读**: 全书导读只传目录不传正文（prompt `electron/prompts/book-overview.md`，装配在 `llm-tasks.ts` 的 `buildBookOverviewPrompt`，缓存进 `book.json`）；生成后书卡显示「查看全书导读」，点击在书籍主区概览面板阅读全文（书卡内仍不重复铺导读摘要）；章节导读 prompt `electron/prompts/book-guide-v2.md`，无缓存时右栏显示手动「生成导读」入口，打开章节或切换页签不自动调用模型；生成动画提供取消，中断规划/搜索/写作且不保存半成品
- **类型**: `BriefingSourceId` 含 `'book'`；`NoteSource` 含 `'book'`，`NoteMeta.book` / `chapter` 记书名与章节（笔记按书聚合）
- **记录**: `docs/superpowers/specs/2026-11-23-book-pdf-cover-design.md`（原封面 current）；`docs/superpowers/specs/2026-10-27-books-source-design.md` + 同名 plan（historical）；章节聚合与笔记封面通用机制见 `docs/superpowers/specs/2026-11-02-notes-annotations-and-covers-design.md`（current）

### 右栏内置浏览器（2026-11-16；2026-11-22 接入写作）

- **交互**: 博客与书籍右栏共用「导读 / 对照 / 浏览器」，写作右栏提供「助手 / 对照 / 浏览器」；三来源复用同一 `BrowserPanel`。单页面、紧凑单排工具栏，支持 URL/Bing 搜索、导航、滚动、网页内查找与外部打开。
- **实现**: `electron/lib/browser-view.ts` 懒创建单个 `WebContentsView`，`electron/ipc/browser.ts` 提供固定用途 IPC，`src/components/article-assistant/BrowserPanel.tsx` 承载工具栏与占位区；切页签、文章来源或折叠只隐藏视图，不销毁页面。
- **收藏**: 地址栏工具行提供当前页星标与内联书签区；每个收藏直接显示一个紧凑书签，数量多时横向滚动，按 URL 去重，支持当前视图打开与 hover／焦点显示的单条删除；`browserFavorites: [{ url, title, addedAt }]` 持久化到 `state.json`，三来源共享。报纸版式页签与浏览器工具图标使用深褐／酒红色，不使用浅底米色文字。
- **持久化**: session 固定为 `persist:study-parlor-browser`；`browserLastUrl` 保存最后合法导航地址。博客/书籍启动时回退导读；写作恢复 `writingPanelMode`，仅当写作右栏打开且停留在浏览器页签时恢复地址，其余情况不自动请求网页。
- **边界**: 仅允许 HTTP(S)，拒绝网页新窗口与权限请求，保持 sandbox / contextIsolation；页内查找通过主进程注入 DOM 选区完成，不向网页暴露应用 IPC。

### 笔记封面与阅读标注（2026-11-02）

- **章节聚合**: `src/lib/notes-list.ts` 派生书组，专辑墙、笔记列与对照挑选器共用 `BookChapterSelect`；不合并或改写用户原始笔记，旧标题只在视图层补章节。
- **整书笔记工作区（2026-11-22）**: `NoteMeta.bookScope: 'whole'` 标识独立整书笔记；书籍笔记页顶部按目录列出整书与全部章节，未建主笔记的章节点击后按需创建，右侧 `BookNoteWorkspace` 复用 `ArticleDivider`，独立选章和切换笔记／导读。整书可重复 AI 整理，入参仅章节主笔记、全书导读、目录和末尾已有全书原笔迹；排除旁注、章节导读／原文与上一版 AI 正文，普通章节笔记仍为一次性生成。
- **封面生成**: `electron/prompts/note-cover.md` 让模型根据正文自由创造三枚内容专属符号；`electron/lib/note-covers.ts` 严格校验七类图元并本地装配 SVG，禁止任意 SVG、脚本、外部资源、transform/style。候选仅在内存预览，选中后写 `notes/covers/` 并原子更新 `NoteMeta.cover`；读取只接受该目录内 SVG。
- **封面显示**: `NoteEntry.coverUrl` 使用安全 data URL；书籍笔记优先对应 PDF 首页原封面，其余为生成封面 → Anthropic 原图 → 来源渐变；无 PDF 封面的书组仍可复用任一章节已有生成封面。无图卡片提供生成入口，非书籍笔记的已有生成封面可在笔记信息区重新生成；点击生成后整个封面画幅显示动画并静默运行，不自动弹窗，入口依次显示「生成中」「待挑选」，完成后由用户点击打开未选候选。
- **笔记第二列（2026-11-27）**：封面为 `2.5em × 3.5em` 并随界面字号缩放；元信息只显示有内容的评分与来源，不显示「未评」或日期；同书章节选择器独占标题下一行并占满文字区宽度。
- **阅读标注**: `ArticleAnnotations` 支持备注与 ember / gold / yellow / green / blue 五色高亮；切换标记时旧卡片延迟关闭只作用于原 anchor。

### 全局置顶（2026-11-26）

- 学习主题、文章／仓库的具体 MD／HTML 文件、笔记显示项（普通单篇／书籍书组）、博客文章、书籍均支持置顶。学习分组、session、写作目录、博客分组、书籍章节和内置宪法报告不参与；书籍没有独立专辑墙，不为此新建。
- 第二列与已有专辑／列表墙共享 `<学习库>/.pins.json`：独立「置顶」区先于普通分组，条目不重复并保留原分组标识，博客置顶卡不重复显示来源组标签；普通区沿用 `writingOrder`、博客 `order`、`booksOrder`，置顶区顺序单独保存。搜索与筛选先过滤再拆分，后台刷新和归档不清理休眠 pin。共享 `PinnedSection` 在所有来源统一为中性图钉、标题、数量和底部分隔线，不使用橙色外框或整片染色。
- 文章／仓库第二列重命名与删除收进「⋯」；笔记第二列与书籍删除走右键菜单，笔记专辑墙卡片提供置顶与删除。卡片操作按钮只在 hover / `focus-within` 显示，博客详情「⋯」同样，菜单打开后外点或 Esc 关闭。
- 学习主题与写作路径重命名会迁移 pin，删除成功清理对应 pin；博客 Engineering／Research slug 归一为同一 pin key。设计现状与验收矩阵见 `docs/superpowers/specs/2026-11-24-content-pinning-across-sources-design.md`。

## 画作策展（Pictures 画库）

脚本序列：`curation-fetch.cjs`（唯一图源获取通道）→ `wikiart-batchN.cjs`/`dl-tmdb.cjs` → `assemble-bN.cjs` → `curation-gallery.cjs` → 用户导出 selection.json → `curation-merge.cjs`。批次历史可参考 `docs/superpowers/plans/paintings-collection-draft-2026-09-28.md`，无需先读外部 rules 文件。

## 轻规格开发协议（SDD 最小集；本仓库覆盖插件 skill 默认流程）

事实源优先级：**代码类型/schema 与可执行测试 > 模块现行 README > 历史 spec/plan 快照**。Codex 运行时不会自动读取 `.claude/rules/`，因此本文件自带全部 SDD 规则，不依赖跳转 rules 文件。

- **L0 默认档（bug、小优化、可逆 UI/逻辑改动）**：**不写 spec、plan 或审批文档，不新建 `.md` 设计稿，不更新 `docs/README.md`**。直接 TDD（复现/行为测试 → 最小实现 → 定向测试）。历史 spec 仅在用户点名或代码/测试无法说明关键行为时按需参考。
- **L1 跨模块或新交互**：确有歧义或多方取舍时才在对话里给 ≤8 行方案（UI 出口、边界、验收测试），方案正文不写文件。用户已明确授权自主推进（如「看下 bug」「几个一起修」「一口气做了」「其他同意，去做吧」）时，视为已批准 L0/L1 方案，直接做完汇报，不中途停等审批。
- **L2 不可逆/高代价决策（存储与迁移、权限安全、运行时选型、核心数据契约）**：只写 ≤1 页短决策块到**归属模块 README**（结论、为什么、非目标、回退代价）；不另建 spec+plan 对、不抄字段表、不重复登记到总控或根 README。
- **Skill 选择覆盖规则**：L0/L1 和明确授权自主推进的批次任务，**不要调用 `superpowers:brainstorming` 或 `superpowers:writing-plans` 等会触发生产文档与停等审批的插件 skill**——只要不调用，其内部 HARD-GATE 就不会进入上下文。仅当用户显式点名这些 skill，或明确要求「先写 spec / plan 文档再实现」时才调用。TDD 测试先行纪律保留，但不强制产出独立 plan 文件。
- **历史文档冻结**：`docs/superpowers/` 与 `docs/README.md` 功能域索引视为历史档案。功能交付不强制改旧 spec `status`、不补墓碑、不补索引/历史链、不给新文档加 frontmatter。只有当你发现某旧文档正在误导本次改动时才顺手处理。
- **门禁与止损**：跑 `npm run docs:check` 仅校验显式 status 格式、显式指针目标和 `AGENTS.md` 引用的文档路径有效性，**不校验索引覆盖**。非用户主动要求的文档治理不得单独占用实现轮次；若连续两轮在搬目录/改状态/同步索引而功能无进展，立即停止文档治理回到代码。

## 关键配置

### `.env` 必需字段

```
KIMI_API_KEY=sk-kimi-...          # 不能是占位符，否则启动阻断
KIMI_BASE_URL=https://api.kimi.com/coding/v1
KIMI_MODEL=kimi-k2.6
STUDY_LIBRARY_PATH=...            # 学习库根目录
```

`electron/env.ts` 加载并校验 `.env`。占位符白名单：`['sk-kimi-replace-me', 'sk-kimi-...', 'your-api-key']`。

### 启动顺序

`main.ts` bootstrap：加载 `.env` → 若配置缺失则进入 setup wizard → 创建窗口 → `registerAllIpc()` → 探活模型 → 扫描学习库 → 初始化状态。

**注意**：如果 `loadEnv()` 抛出（如 API key 是占位符），应用进入首次配置向导而非 fatal error。配置完成后通过 `setup:writeConfig` IPC 触发正常启动序列。

## 视觉与 UI

- 暗色主题，调色板：深褐 `#2a1f1a` / 米色 `#e8d5b7` / 暖橙 `#d97757`
- Tailwind 自定义颜色在 `tailwind.config.ts` 中定义（`parchment`, `ember`, `wine`, `ink`, `slate` 等）
- 书籍与博客正文的滚动条仅在沉浸模式下改为滚动时短暂显示，停止 700ms 后隐藏；不改变版心宽度或滚动记忆。
- 页面路由：`cover` → `briefing` → (`study` | `settings`)；`preStudy` 是模态层，旧 `home` 路由已移除

## 启动问题排查

遇到启动慢 / 二次加载 / 棕色闪屏 / 端口占用，入口顺序：

1. `npm run dev` 看 `[startup-watchdog]` 健康摘要（HEALTHY / UNHEALTHY），⚠ 报警行自带病因与修复指引
2. 长期跟踪文档（历次启动问题的根因、修复与诊断命令）：`docs/superpowers/plans/2026-07-10-fix-dev-hang-and-orphan-processes.md`
3. 自动化回归：`npx playwright test --config e2e/playwright.config.ts startup-health`
4. 一键恢复：`npm run dev:clean`

## 测试

测试文件在 `tests/` 目录，覆盖：
- `env.test.ts` — `.env` 加载与校验
- `frontmatter.test.ts` — gray-matter 解析与序列化
- `prompts.test.ts` — 系统 prompt 装配链
- `recommend.test.ts` — 推荐算法
- `archive.test.ts` — 重名冲突、复习记录追加
- `kimi.test.ts` — SSE chunk 解析
- `llm-tasks.test.ts` — 灵感生成、归档提取
- `safe-json.test.ts` — state.json 读写与备份
