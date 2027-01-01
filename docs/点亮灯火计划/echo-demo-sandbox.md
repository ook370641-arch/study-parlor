# 封面「点亮灯火（测试）」演示沙盒

用于向访客演示 Echo 与首次 onboarding：入口在封面正式「点亮灯火」按钮正上方（`data-testid="echo-demo-entry"`）。点进去的是 **100% 真实 Echo 页面与主进程链路**（真实对话、真实录音转写、真实事件卡与 Codex 追问），不做 fork UI 或 mock 界面；每次进入都是全新首次使用，退出 Echo 即清空。

## 实现机制（单点路径重定向，面向未来迭代自动生效）

- **不碰全局 `libraryPath`**：沙盒目录建在 `os.tmpdir()/studyparlor-echo-demo-<timestamp>-<hex>/`，其下含空 `点亮灯火/`（故意不建 `.profile.json`）与 `scan-inbox/`（专用空扫描目录）。
- **两个主进程收口函数**（`electron/lib/echo/demo-sandbox.ts` 持有模块级 `activeDemo` 会话）：
  - `getEchoDir`（`electron/lib/echo/storage.ts`）：`activeDemo` 非空（含 closing）时统一返回 `<sandboxLibRoot>/点亮灯火`，`assertInsideEchoDir` 随之以同一有效根校验。
  - `profilePathFor`（`electron/lib/library-data.ts`）：`activeDemo` 非空时统一返回 `<sandboxLibRoot>/.profile.json`，因此 `loadProfile` / `saveProfile`（含 `.bak`）、`patchState` 的 profile 分支、未来 onboarding 的称呼读写都自动进沙盒。
- **不直接拼目录名的补充收口**：`team/codex-home.ts`（`getEchoCodexHome`）与 `team/skills-mounter.ts`（`getRuntimeBaseDir` 与技能源目录）原先直接拼 `'点亮灯火'`，已改走 `getEchoDir`。未来 Echo 在 `getEchoDir` 下新增的 `onboarding.json`、`people.json` 等文件无需沙盒代码认识文件名即自动隔离。
- **Codex 隔离环境开箱可用**：`runtime/codex-home` 在 `<有效Echo根>/runtime/codex-home`。进入沙盒时只从真实 codex-home 复制 `auth.json`、`config.toml`、`installation_id` 与 `skills/`（如存在），并经 `prepareEchoCodexHome` 强制 `[windows] sandbox = "unelevated"` 与关闭 Codex 原生 memories；**绝不复制** `sessions/`、`*.sqlite*`、`memories*` 等历史与数据库文件，也禁用旧 `~/.studyparlor/echo-codex-home` 的 sessions 迁移。全局 ASR Key（`~/.studyparlor/asr-key.enc`）与全局 LLM 配置不在学习库内，演示照常可用。
- **Agent 初始模板来自代码**：`agent-store.ts` 的 `ensureTeamSeed` 用代码内置 `defaultMainAgent` / `buildDefaultSoul` 在空沙盒 `agents/` 下生成默认主助理（不复制老板已调教名字、头像或 SOUL）。

## settings 白名单与后台开关语义（有代码依据）

- **继承白名单（仅模型/ASR/Codex 运行参数）**：`followGlobalModel`、`llmConfigId`、`model`、`reasoningEffort`、`asrProvider`、`asrBaseUrl`、`asrModel`、`dashscopeWorkspaceId`、`audioModel`、`audioInsightEnabled`、`asrSpeakerCount`、`teamCodexCommand`、`teamMaxDelegationsPerTurn`、`teamDefaultPermissionPreset`。不继承 `asrVocabularyId`/`asrContextText`（个人热词上下文）、`disabledTools` 等。
- **关闭/指向沙盒的开关**：
  - `recordingScanAutoEnabled: false`（关闭 15s 自动扫盘定时器，且进入 demo 时 `stopScanTimer`，退出后按真实 settings 恢复 `refreshScanTimer`）。
  - `recordingScanDir: <sandboxLibRoot>/scan-inbox`（沙盒内专用空目录，绝不继承老板真实扫描目录——扫描规则会 unlink 移走源文件；且该目录位于 `libRoot` 内，`validateScanDirectory` 还会二次拒绝执行扫描，双保险）。
  - `briefingDailySyncEnabled: false`、`briefingDailySyncCatchUp: false`、`briefingDailyTriggerEnabled: false`：关闭后台自动拉取简报与变更触发 LLM 主动事件（`BriefingSyncService.tick` 在 `enabled=false` 时直接返回 `{ran:false}`）。
- **保留开启的开关**：`recordingEventTriggerEnabled: true`——它控制的不是后台定时器，而是录音转写完成后的 `recording.ready` 主助理事件投递与事件卡整理（`electron/ipc/echo.ts` `onMaterialReady` / `ingest.ts`）；关掉会导致演示手动上传录音后不出事件卡，因此显式保留开启。手动 `pick`/`drop` 上传只复制文件，源文件在 `scanDir` 内才 unlink（`ingest.ts`），演示访客的手动上传不会误删其原文件（源不在沙盒 `scanDir` 内）。

## 退出时机与清理顺序（防竞态与防迟到写落真实盘）

- **什么算退出**：渲染层订阅 `useStore`，仅当 `isEchoTopLevelView(prev)` 为 true 且 `isEchoTopLevelView(next)` 为 false 时触发 `exitEchoDemoFlow`（`src/lib/echo-demo-session.ts`）。Echo 内嵌设置页（`currentPage === 'settings' && settingsReturnTo === 'echo'`）算 Echo 内，右栏切标签、弹窗不算退出。
- **严格顺序**：
  1. 渲染层先停手：取消正在运行的团队回合（`echoTeamStop` best-effort）、`dispose()` 两个 Echo store（作废在途流与快照序号）、清 Echo localStorage/sessionStorage、重置 store 业务字段为初始态（保留 actions）、`epoch++` 强制 `<Echo key={epoch}>` 子树重挂载，并立即把 `demoSessionActive=false` 摘掉导航钩子。
  2. 主进程 `stopEchoDemo` 进入 `closing`：此间 `getEchoDir`/`profilePathFor` **仍指向沙盒**，同时所有新到的非 start/stop `echo:*` IPC 与沙盒外 `writeJsonAtomic` 写入直接被拒绝（`isEchoDemoClosing()` / `assertDemoWriteAllowed`）。
  3. 排空并关闭运行时：abort 旧式会话 `activeTurns`、对 demo `IngestEngine` 调 `cancelAll({ keepMaterials: true })`（不清空磁盘 materials 数组，随后整个沙盒物理删除）并等 `waitForIdle`（上限 3s）、从缓存移除实例、`closeTeamEngine(demoLibRoot)`（`close()` 先把未落盘 `roomItemsCache` 同步 flush 到**沙盒**再 `stopAllForReset` 关闭 Codex 子进程与 MCP bridge）。demo 引擎实例构造时的 `libraryPath` 是 `sandboxLibRoot`，即便恢复 `activeDemo=null` 后仍有极晚回调，其路径也只会找沙盒而非真实根。
  4. 将 `activeDemo` 置为 `null`（`getEchoDir`/`profilePathFor` 立即恢复真实根），随后对沙盒目录做硬校验后 `fs.promises.rm`。
- **本地存储恢复**：demo 开始前快照 Echo 存储 key 原值，退出清空后恢复快照（保留老板原来的 `studyparlor.echo.onboarding.v1` 已读标记与侧栏偏好）；结束后从 `getState()` 重新同步内存 `profile` 到根 store。
- **双保险**：
  - 封面正式「点亮灯火」按钮改走 `enterFormalEchoFromCover`：若在 demo 则先 `exitEchoDemoFlow`；否则若 `window.api.echoStopDemo` 可用则先调用一次（主进程无活跃 demo 时立即返回 `{stopped:false}` 不动盘），清掉任何异常残留沙盒再 `goto('echo')`。
  - `before-quit` 调 `cleanupActiveDemoOnQuitSync` 同步 best-effort 删除当前活跃沙盒；`did-finish-load` 后 `setImmediate` 异步跑一次 janitor，仅清理 `os.tmpdir()` 顶层严格匹配 `studyparlor-echo-demo-[A-Za-z0-9_-]+` 且非当前活跃沙盒的目录。

## 安全删除边界

`deleteDemoSandboxDir` 必须先通过 `assertSafeDemoDirForDelete`：`path.resolve` 后必须是 `tmpDir` 的**直接子目录**（Windows 大小写不敏感比较）、位于 `tmpDir` 内、且 basename 匹配 `/^studyparlor-echo-demo-[A-Za-z0-9_-]+$/`。任何一项不满足直接 throw，一个字节都不删；删沙盒遇极端 EBUSY 也只 warn 并交由下次启动 janitor，绝不 fallback 删其他路径。

## 后续合并并行分支时的核对清单

- `codex/echo-onboarding`：`onboarding.json` 若放 `<有效学习库>/点亮灯火/onboarding.json` 且读写走 `getEchoDir` 即自动沙盒化；`.profile.json` 若统一走 `library-data.ts` 的 `loadProfile/saveProfile`（内部 `profilePathFor`）即自动沙盒化；若它新增了绕过 `getEchoDir`/`profilePathFor` 直接 `path.join(libraryPath, '点亮灯火')` 或自建存储目录的路径，需改走这两个收口函数。它废弃 localStorage 旧 key 后，沙盒表现只取决于沙盒内 `onboarding.json` 不存在与沙盒 `.profile.json` 空，天然从头开始。
- 未来新增 Echo zustand store 时，在 `src/lib/echo-demo-session.ts` 的 `resetEchoSessionState()` 中登记其业务字段重置；新增的会话态 localStorage key 建议沿用 `studyparlor.echo.` 或 `sp.echo.` 前缀（自动清理并随快照恢复）。
