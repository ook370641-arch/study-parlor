# AGENTS.md

本文件是 Codex、Claude Code 等 AI 编码 agent 的行为契约与仓库地图；功能细节按指针读源码或模块 README。

## 项目概述

学者夜话（Study Parlor）是本地 Electron 学习助手，用 Kimi API 做苏格拉底式辅导，管理用户本地学习库里的 `.md` 笔记与多来源阅读资料。

- **技术栈**：Electron 30 + React 18 + TypeScript + Tailwind CSS + Zustand + Milkdown；electron-vite 构建；Vitest + Playwright 测试；electron-builder（Windows nsis）打包。
- **事实源优先级**：主人明确指令 > 代码类型/schema 与可执行测试 > 模块现行 README（含「本模块已锁定决策」）> 根 `AGENTS.md` 与 `docs/README.md` > `docs/superpowers/` 历史快照（仅按需参考）。
- **路径别名**（`tsconfig.json`）：`@/*` → `src/*`，`@shared/*` → `src/types/*`，`@electron/*` → `electron/*`。

## 开发隔离与进程安全红线

主人的主工作区通常正在跑 `npm run dev`，属于**受保护区域**。以下红线优先于任何“顺手清理”习惯：

1. **worktree 与分支**：代码修改默认建 `codex/<任务名>` 分支与仓库外兄弟目录 worktree（如 `../study-parlor-worktrees/<任务名>`），禁止放主仓内触发 Vite 监听；编辑、装依赖、测试与构建只在自有 worktree 做（纯阅读或用户明确要求在当前目录改时除外）。
2. **不动主工作区**：不直接编辑主人主工作区文件，不在其中合并、rebase、切分支或重启 dev；合并前核对主工作区状态，有未提交改动先说明并保护。
3. **不杀进程、不占端口**：不杀运行中的 Electron/node 进程，不跑批量 taskkill 或会杀进程的 `npm run dev:clean`，不占端口。未经明确确认不开第二个应用实例、不跑会启动 Electron 或清理进程的 E2E。
4. **worktree 清理红线**：清理 worktree 前若 `node_modules` 是指向主仓的 junction/软链接，必须先 `rmdir` 链接本身（或事先独立安装依赖），严禁带链接直接 `git worktree remove --force` 或递归删除穿透删空主仓依赖。合并验证通过且无未提交改动后再清理。
5. **合并与推送授权**：合并须主人明确授权；“提交并推远程”视为同时授权合并与推送（不能只推分支不合并），仅说“合并/ok”时不自动推送。合并可能触发刷新，先提醒主人保存工作。
6. **Git 代理绕过**：本机代理失效时用单次参数 `git -c http.proxy= -c https.proxy= ...` 绕过，不改 git 配置。
7. **双机协作**：Windows 与 Mac 靠 GitHub `origin/main` 汇合，开工与合并前核对远端最新提交。跨机共享约定写进根 `AGENTS.md` 或模块 `README.md` 决策表；`~/.studyparlor/` 下文件（如认领记录 notepad-claims.json）仅本机有效、不能防跨机撞车，双机并行须先分工。

## 常用命令

以下命令对照 `package.json` scripts 核实（无独立 typecheck/lint script）：

```bash
npm run dev                         # 开发模式（scripts/dev.js，需要保持终端运行）
npm run build                       # 前端与 tsconfig.node.json 类型检查 + electron-vite 构建（含类型检查）
npm run package                     # electron-vite build + electron-builder 打包 Windows nsis 到 release/

npx vitest run tests/prompts.test.ts
npm test                            # 全量 Vitest（按需；日常改哪个测哪个，不默认跑全量）

npm run docs:check                  # 文档完整性检查（node scripts/docs-status.cjs）
```

- **测试纪律**：改哪个文件就跑哪个测试（3 个以内手动指定路径），为行为改动写或更新定向测试；bug 先写复现测试定位根因。
- 桌面开发启动器：需要桌面「学者夜话（开发）」图标时按 `.agents/skills/desktop-dev-launcher/SKILL.md` 执行。

### E2E 定向测试

- 定向 E2E：`node scripts/e2e-changed.js --run`（按 git diff 匹配 `e2e/source-map.json`，自动先构建到 out 目录；加 `--no-retries` 加速，不带 `--run` 仅列出）。`npm run test:e2e:changed` 等价于它。
- **全量 E2E 不作为合并门禁**，`npm run test:e2e` 仅用户明确要求时跑。手动 `npx playwright test --config e2e/playwright.config.ts` 跑构建产物，须先 `npx electron-vite build` 且不违反进程/端口红线。
- **source-map 维护**：新建 E2E spec 或新增页面/组件/IPC 模块时必须同步 `e2e/source-map.json`（加入对应 group 的 specs 或新建 group），避免 `scripts/e2e-changed.js` 报孤儿 WARNING。
- macOS Echo E2E 统一用 `node scripts/e2e-echo-run.cjs`；无系统 ffmpeg 时用环境变量 `FFMPEG_PATH` 指向独立 ffmpeg-static。

## 架构总览

进程三层：**主进程** `electron/main.ts` → **Preload** `electron/preload.ts` → **渲染进程** `src/`。每条只列一句话职责，细节读源码。

- **IPC**：严格 `contextIsolation: true`、`nodeIntegration: false`；类型在 `src/types/index.ts`（`IpcApi`），处理器按域在 `electron/ipc/`。
- **状态**：Zustand store `src/store/index.ts`；持久化 `~/.studyparlor/state.json` 与内容置顶 `<学习库>/.pins.json` 走 `electron/ipc/state.ts` 和 `state:patch`；运行中改状态禁止直接改磁盘 JSON（会被旧内存覆盖）。
- **配置**：`electron/env.ts` 校验 `.env`（开发读根目录、打包版读 `~/.studyparlor/.env`、E2E 用 `E2E_CONFIG_DIR` 隔离）；需 `KIMI_API_KEY`、`KIMI_BASE_URL`、`KIMI_MODEL`、`STUDY_LIBRARY_PATH`，缺失时进配置向导。
- **LLM**：`electron/lib/kimi.ts` 封装 Kimi API（必须带 `User-Agent: claude-code/0.1.0` 否则 403）；`electron/lib/prompts.ts` 装配 prompt，`electron/lib/profile-prompt.ts` 注入卷宗，`electron/lib/llm-tasks.ts` 管非流式任务。
- **会话生命周期**：`src/lib/session-runtime.ts` 管 SSE、打断重发与历史截断；`src/lib/finalize.ts` 在 progress 模式写新 `.md`、review 模式追加复习记录。
- **页面入口**：`src/pages/Cover.tsx` 封面 → `src/pages/Briefing.tsx` 夜航简报（学习/写作/博客/书籍）与 `src/pages/Study.tsx` 学习页；设置中心 `src/pages/Settings.tsx` 为纯设置内容区（目录由简报第二栏或 Echo 设置侧导的共享 `src/components/settings/SettingsNav.tsx` 承载）；点亮灯火 `src/pages/Echo.tsx`。
- **简报外层与主题**：统一 40px 雾面薄拖拽栏 `AppTitleBar`（`App.tsx` 全页渲染，学术 `bg-[#241a13]/90` / 报纸浅暖底 + `backdrop-blur`，左侧 `#app-titlebar-left-slot` portal 槽 + 页名「夜航简报」/「点亮灯火」，右侧 `pr-[138px]` 避让 WCO 三键（右栏开关不再进顶栏），`window:sync-titlebar-theme` 同步三键符号色）；简报外层 = 顶栏左格 64px `briefing-dir-toggle-slot`（portal 进顶栏共享 40px 高度带，◧ 槽内 `left:18px;top:6px` 即全局 `(18,6)` 不卸载，dock 下不再空出第二个 40px 槽）+ `BriefingIconDock`（64px 常驻纯图标坞）+ `briefing-dir-col`（256px / 0px 零残留原位收起，悬停预展防回弹，`Ctrl+B`/`[` + `briefing-dir-collapsed` 记忆）+ `flex-1 min-w-0` 主区；简报各来源外观工具条 `BriefingReaderControls` 固定中间主区顶部文档流工具行右端（不 absolute 压卡片），含换画 `SwapPaintingButton`、按需 `CopyFullTextButton`、沉浸按钮与「字体」（`briefingFontSize`）/「界面」（`writingUIFontSize`）两组胶囊，沉浸态工具条 `opacity-0` hover/focus 浮现、Esc 可退出。`BriefingSourceSidebar` 默认分支仅供 Study 复用；简报侧进设置（`settings` 且非 Echo 来源）保留 `<Briefing />` 与图标坞高亮外壳，第二栏 `briefing-dir-col` 改挂共享 `SettingsNav`（`variant="briefing"`）、主区渲染纯 `Settings` 内容（选中态存 `useStore.settingsSection`）。阅读字号 `briefingFontSize` 与界面字号 `writingUIFontSize`（同步 `studyFontSize`）；UI 按 `briefingTheme` 分支颜色、禁硬编码浅字；学术选中胶囊 `bg-ember/20`+`text-[#f2a487]`、主操作 `bg-ember`+`text-ink`、下拉 `bg-[#2b2018]`+`border-parchment/15`，对比度契约在 `src/lib/briefing-ui-contract.ts`（`tests/briefing-p1p2-contract.test.tsx`、`tests/briefing-scheme-a.test.tsx` 校验）。
- **写作功能**：Milkdown WYSIWYG + 目录树 + AI 助手；核心 `electron/lib/writing-tree.ts`、`electron/lib/writing-catalog.ts`、`electron/lib/writing-assistant/`、`electron/ipc/writing.ts` 与 `src/components/writing/`；对照展开时冻结主文，以代码与测试为准。
- **博客旁读**：默认直接回答、按需调工具，博客不进自身对照槽；A 社抓取与 24h 轮询共用 `electron/lib/anthropic-refresh.ts`。
- **书籍**：PDF/Markdown 序列导入 `<学习库>/books/<书名>/`，书 = 来源、章 = 文章；核心在 `electron/lib/books.ts`、`electron/lib/book-parse.ts`、`electron/ipc/books.ts` 与 `src/components/books/`。
- **浏览器与笔记资产**：内置浏览器 `electron/lib/browser-view.ts`、`electron/ipc/browser.ts`（仅 HTTP(S)）；笔记封面在 `electron/lib/note-covers.ts`，视觉评审记录在 `docs/impeccable/briefing-ui-rounds.md`。

## 点亮灯火（Echo）

- **进度指针**：实时进度只看 `docs/点亮灯火计划/项目总控.md`，模块地图见 `docs/点亮灯火计划/README.md`，根文件不维护阶段目标。
- **存储红线**：绝不回写学习库原笔记正文/元数据（notes、writing、Anthropic博客 等目录）；库内只写 `<学习库>/点亮灯火/`，以及用户授权共享的 `<学习库>/.catalog.json`、`<学习库>/.briefing-changes/`（详见 `docs/点亮灯火计划/architecture/README.md`）。ASR Key 加密存 `~/.studyparlor/asr-key.enc`；Agent 配置/记忆/会话、Team 原生 CODEX_HOME 与技能物化均在库内点亮灯火目录。
- **代码入口**：`src/pages/Echo.tsx`，状态 `src/store/echo.ts`；主进程 `electron/lib/echo/` 与 `electron/ipc/echo.ts`，对话走 Codex app-server（`electron/lib/echo/team/`），技能按原生 SKILL.md 按需加载；ASR 仅本地 SenseVoice 与阿里云百炼。
- **话题卡路由、提案审批与聆听陪伴**：`get_transcript` 默认不截断（`max_chars` 可选，仅显式正数截断并在尾注给续读 `start_sec`/`next_start_sec` 与原文总字数；`query_hint` 大小写不敏感；`structured.segments` 全量、`structured.coverage` 给 `returnedCount/totalMatched/lastEndSec/recordingDurationSec`）。`save_event_card`（MCP 与旧 schema 均已声明 `todos`/`ignoredSummary`/`draftMarkdown` 和结构化 `topics`）`topics` 支持 `status`（`needs_user`/`in_progress`/`done`/`daily_echo`）、`startSec`/`endSec`、`ownerAgentId`/`ownerName`、`collaboratorIds`/`collaboratorNames` 与话题级 `todos`（中文标签映射在 `src/lib/echo-topic-labels.ts`）。`tag_recording_areas` 保留原名，`primary_area` 改可选自由标签（不限四分区），支持 `owner_agent_id`/`collaborator_ids` 经 `listAgents` 按 id/名字校验写素材 `ownerAgentId`/`ownerAgentName`/`collaboratorIds`（话题负责人权威数据仍在卡片 `topics` JSON）；素材详情的话题卡与关联待办视图 `MaterialTopicSection({ materialId, isAcademic })` 在 `src/components/echo/team/TopicCardsView.tsx`。`ingest-recording` skill 与 `buildAgentEventPrompt` 录音分支统一按「完整读稿→语义切话题→四态分流+按实时成员专长名单路由负责人→`save_event_card` 必传 `recording_id`、`save_todos` 传 `source_recording_id`」执行，`daily_echo` 不当紧急事项催办。`propose_agent`（仅主助理，非交互轮可用但 `create_agent` 仍禁；`create_agent` 未传 `skillNames` 默认 `parlor-notes`、头像 8 款含 `jolly`/`nailong`）落 `<学习库>/点亮灯火/agent-proposals.json`（`dismissedKeys` 忽略记忆 + 同名/同 `sourceMaterialId` pending 去重）并发 `kind: 'agent'` 挂 `agentProposal` 的群聊项（不 push `eventQueue`）；审批 `approveAgentProposal`/`rejectAgentProposal`（IPC `echoTeamApproveAgentProposal`/`echoTeamRejectAgentProposal`）幂等建人补私聊后异步 `runApprovedProposalKickoff`（非交互主助理轮 `invoke_agent` 委派接手），前端卡 `src/components/echo/team/AgentProposalCard.tsx`（优先于普通 `kind === 'agent'` 渲染）。陪伴标签「正在聆听你」由 `src/lib/echo-companion-stage.ts` `resolveCompanionStage` 决定：素材 `queued/transcoding/transcribing/summarizing` 或录音事件 `queued/running` 时覆盖原标签（玩偶态保留 working/thinking/warming/celebrating，否则事件取 `thinking`、仅解析取 `working`）；`recording.ready` 事件卡 summary 内副行 `echo-recording-event-stage-${item.id}` 展示解析/排队/整理中与听感后台生成提示。
- **消息时间显示**：消息旁小时间默认 `opacity-0`、hover/focus-within 淡入（保留占位不跳动）；相邻消息间隔 ≥30min 或跨本地日历日插居中纯小灰字分割线 `echo-time-divider`（规则在 `src/lib/echo-time-divider.ts`）。
- **重置与首次进入引导**：「重置灯火数据」清空群/私聊会话、录音与 Codex 会话记录（含 legacy 回填补源），整棵清空 `agents/` 后由 `ensureTeamSeed` 仅重建纯默认主助理（清空全部子 Agent 与主助理记忆）；保留模型/语音/ASR 配置、Codex 登录态（`auth.json`/`config.toml`）、夜航简报与学习库数据、技能及封面 `.profile.json`。重置期间用 `reset-state.ts` epoch 防晚到写盘、拦截新 ingest/turn 并抑制简报事件注入；引导弹窗 `EchoOnboardingModal` 已看标记为 localStorage `studyparlor.echo.onboarding.v1`（不预置子 Agent）。
- **点亮灯火主界面细节**：Echo 左栏开关 `leftSidebarToggleBtn` portal 进 `AppTitleBar` 左槽（`app-no-drag`），<aside> 宽 264px（`w-[264px]`）+ 顶内边距 8px，左栏无旧 40px 品牌行且顶部不再有「点亮灯火」小字品牌行（直接进入菜单）；左栏为 Codex 风格轻菜单（「导入录音」「主对话」「配置」与专属 Agent 成员行为 18px 线性图标 + 固定 15px 无衬线字 `font-sans`（显式 `fontFamily` 思源黑体/雅黑兜底，不随 `--echo-font-scale` 缩放；普通行 400、选中与导入录音 500）、36px（`h-9`）行高、左右内边距 10px、图标间距 10px、浅暖透明底选中，侧导不放玩偶头像，行 testid 保留 `echo-team-room-btn` / `echo-tab-config`），分组标签 12px normal（右侧「＋」14px）、底部「设置/封面/版式」11.5px normal，不再放「录音 / 配置」色块 tab（无 `echo-tab-materials` / `echo-tab-chat`）；「录音」标签页（`materials` 页面挂载）暂时撤下，`EchoMaterialsPanel` 组件文件保留未挂；导入录音走左栏 `importAudioFromSidebar`（不切页，进度与「去聊聊」在左栏导入项下方 `recentImportIds` 临时区显示，收起左栏时工具条不再放紧凑导入钮（`echo-sidebar-import-audio-collapsed` 已删）），聊天输入框为 C 单加号 48px 胶囊（左仅 28px `+` 中自适应 textarea 右仅发送/停止 SVG，栏上无模型/强度/独立 @ 钮；+ 菜单内子页点名多选、挂载录音与上传复用 `importAudioFromSidebar`，正文敲 @ 走过滤单选，无会话级模型/强度覆盖，chips 为 24px 轻胶囊且菜单自动避让 chips 行；外部点击判断用 `e.composedPath()`）；成员浮层统一「设置」直接开 M1 五组设置弹窗（新增也开弹窗；右栏已删 `agent-edit` 编辑标签并自动过滤旧内存 kind；左栏点成员名仍进私聊，行 `⋯` 仅悬停本行显示并开弹窗，专属 Agent 标题 `+` 仅悬停/聚焦标题行 `group/agent-header` 显示）；成员配置新增 `disabledTools`（null 跟随团队全局，数组为额外停用，服务端与全局取并集且非 main 禁调 `invoke_agent` 不变；弹窗与整页配置页共用 `src/components/echo/team/agent-form/` 共享表单与草稿 hook，整页配置页五标签共用一份 draft 一次保存）；`＋`（`echo-team-add-agent`）小号浮现于分组标题右侧；专属 Agent 会话状态仅运行/已完成两态（运行中只显示 `title="运行中"` 的旋转圆环图标，无状态文字短语）。主聊天顶段工具行为 48px 全透明**绝对定位浮层**（`absolute top-0 inset-x-0 h-[48px]` 用 `style.height:48` 维持 48px，`bg-transparent` 无边框，`z-30`，不挤占消息流高度；左仅 `leadingControl`，右侧为悬停外观工具条 + 36px 成员叠放簇并带 `mr-10` 给最右开关让位；外观工具条外层 `group/appear` 热区只包菜单自身盒子，仅 hover 该盒子或键盘 focus-within 才 `opacity-100` 显示，hover 顶栏其他位置不显示）；消息流容器因此从主聊天列顶部（紧贴 `AppTitleBar` 下沿）开始展示（`pt-[140px]` 让首条消息初始落在玩偶下方），并加 `mask-image`/`-webkit-mask-image` 线性渐变（相对滚动容器可视框 `0–104px alpha 0` 全透明盖住玩偶与两行标签区 → `120px alpha 0.38` → `138px alpha 1` 全显），常驻动态陪伴块为可点击入口 button `echo-doll-open-config`（内层保留 `echo-doll-companion-resident`、玩偶、`echo-doll-companion-label` 与 `echo-doll-companion-name`）居中悬浮（button 上带 `absolute left-1/2 -translate-x-1/2 z-40` 与 `top:10` 相对主聊天列，点击按 isRoom 分流打开主助理或当前成员整页配置页且不改 activeTarget，返回回原会话，脏草稿行内确认后才离开；整页概览可在右侧打开 `special:workspace` 并按 meta.agentId 定位该成员工作区，状态字深色版式 `text-[#f2a487]` / 浅色版式 `text-[#c2522f]`），玩偶标签区背后无文字透出、消息向上延伸并柔和稀释。右栏宽 260–760px（默认 312）；右栏固定首页标签即「任务与事项」（`key: 'home', kind: 'home', pinned: true`，旧 localStorage 标题也统一显示「任务与事项」，minWidth 78），内容与会话 `activeTarget` 严格绑定（`collectSessionTasks`：主会话取 `scope='room'` 线程 `plan.items` 并额外纳入 `roomItems` 的 `delegation` 委派事项（id `dlg-` 前缀、被委派人头像、`done→completed` 其余 `in_progress`、排在 plan 前），私聊只取该 `agentId` 的 `scope='private'` 任务不混委派，行右带负责人玩偶头像 22px 与完成计数），已撤旧 SideGroup 分组堆叠与底部「空间与工具」三卡；不做用户手动新增/编辑待办（无输入框与新存储字段）；`+` 新标签页只列「任务与事项 / 录音与事件 / Agent 工作区」三个工具选项（分别激活 `home`、去重打开 `special:events` / `special:workspace`），其中「录音与事件」（`kind: 'events'`）上段列 `materials` 录音导入解析状态（行内 `button.echo-events-material-${id}` 点击开 `material` 详情标签；failed 行直接显示 `errorMessage` 原因短句并带「重试」`echo-events-retry-${id}`、canceled 带重试、活跃中显示「取消」`echo-events-cancel-${id}`，动作按钮为外层 div 内平级兄弟节点不嵌套）、下段列简报轮询与录音就绪两个主动触发源开关（走 `echoSettingsSave`）；「Agent 工作区」（`kind: 'workspace'`）树展示根固定为当前选中 Agent 空间 `agents/<id>/`（`getAgentPaths(...).dir`，根标题为 Agent 名，只展示磁盘真实文件，`SOUL.md`/`MEMORY.md` 在根目录文件里排最前两位的优先规则，其余目录在前文件在后、跳过隐藏与 `node_modules`，不伪造 `skills/` 目录、不加身份摘要）；顶部仅 Agent 选择下拉 + `echo-side-open-workspace-dir`（走 `echoTeamOpenDir({ agentId, subdir: 'root' })` 打开 `p.dir`）；`echoTeamListWorkspace`（channel `echo:team-list-workspace`）入参 `{ agentId }` 只列 `p.dir`；文件只读读取边界为整个 `点亮灯火/` 目录（`echoTeamReadFile` 的 `subdir: 'workspace'` 分支收相对于 `getEchoDir` 的 `agents/<id>/...` 路径，经 `resolveReadableFilePath` 校验 `getEchoDir` 前缀防 `../` 越出到学习库 notes/ 且 ≤256KB），标签内只读预览，旧主进程无该 IPC 时提示重启不白屏；`artifact`/`memory`/`search`/`browser` 等历史标签渲染分支保留不删，右栏开关 `echo-side-panel-toggle` 全页唯一（录音/配置页亦共用同一开关，`echo-secondary-toolbar` 内不再另放且工具行用 `pl-4 pr-14` 避让）：portal 到 `document.body` 脱离 `echo-page` 的 `z-[5]` 层叠上下文，`position: fixed; top: 48px; right: 14px; z-index: 70` 固定在第二行工具行最右端（原生三键下方、关闭右栏时位于头像簇右侧不重叠——头部右簇有 `mr-10`、右栏 `tabsHeader` 有 `paddingRight:56`、配置页工具行 `pr-14` 均避让），无边框无底色（`border-none bg-transparent`），右栏开合前后同一 DOM 节点屏幕坐标完全不变；弹窗头像选择为 8 列紧凑小卡、所有标签/控件 `font-sans` 固定 12–12.5px（不乘 `--echo-font-scale`）；`--echo-font-scale`（`writingUIFontSize`）驱动资产区/输入框等界面文字（左栏侧导与共享 `SettingsNav` 固定 15px 无衬线、行高 36px（`h-9`）、不随其缩放，`SettingsNav` 组标题 12px、「卷宗」独立项同为 15px/36px），`--echo-body-scale`（`briefingFontSize`）驱动聊天气泡正文。进 Echo 设置（`isSettingsOpen`）时左栏切为「‹ 返回灯火」（`settings-back-button` → `goto('echo')`）+ 共享 `SettingsNav variant="echo"` 全量目录（分类与简报侧完全相同，不再阉割，菜单固定 15px/36px `font-sans`、「‹ 返回灯火」15px/34px）、右侧渲染纯 `<Settings />`（表单区整体 `font-sans` 思源黑体/雅黑栈强制无衬线、Echo 设置页不挂载 `echo-side-panel-toggle` 右栏浮动开关；无面包屑/重复字号条/重置卡，重置灯火数据仍只在记事板底部临时区一处）。
- **录音底座、扫描目录与自救**（`electron/lib/echo/ingest.ts`、`scan-directory.ts`、`ingest-error.ts`、`asr-dashscope.ts`）：入队持久化 `RecordingMaterial.ingestJob`（`materials.json`），`getEngine()` 首次创建时调 `recoverInterruptedJobs()` 按 `createdAt` 升序恢复重启前停留在 queued/transcoding/transcribing/summarizing 的任务（audio 优先用 `recordings/<id>/original.<ext>` 内部副本续跑不重复复制，彻底丢失则 failed「原音频文件已不存在，请重新导入」，text/fixture 用持久化 `presetText`/`fixtureKind`）；阶段 `step()` 用子 AbortController 联动父控制器并对 fn/超时/父取消做 `Promise.race`，父取消才记 `canceled`、子超时记 `failed`（`classifyIngestFailure` timeout 标记 → 「处理超时，可点击重试」）；transcribe 阶段对 429（非余额欠费）/5xx/ECONNRESET/fetch failed 等瞬时网络错误按 `retryDelaysMs`（默认 3s、10s）自动重试最多 2 次，401/403、余额欠费、ffmpeg 转码失败与百炼 15 分钟长轮询整体超时不自动重试；百炼下载 transcriptionUrl 独立 60s 超时、未知 task_status 连续 >10 次报错，`transcribeDashScopeFile` 透传 `extraParameters` 与 `asrSpeakerCount`（2–20）；`convertAudioToMp3` 码率 128k（16kHz 单声道），`defaultFindFfmpeg` 补查 `resources/asr-bin` 内置候选；摘要 ≤80,000 字全文单次送 `summarize`，超长按句界切 ≤60,000 多块逐块摘要后合并；`ready` 后先立即执行 `onMaterialReady` 通知主助理，`afterTranscript` 听感报告后台独立运行（`insightsJobs` Map + 默认 600s 总超时 `insightsTimeoutMs`，失败/超时仅写 `audioInsightsStatus: 'failed'` 与 `audioInsightsError` 不覆盖 ready），`cancelAll`/`deleteMaterial` 同步中止后台听感。扫描目录：`EchoSettings.recordingScanDir`/`recordingScanAutoEnabled`（默认空/false）+ `electron/lib/echo/scan-directory.ts` 只扫顶层 `ALLOWED_AUDIO_EXTS` 音频（忽略隐藏/.tmp/.crdownload/.part 与子目录），≥5s 稳定窗口拦截写入中文件，sha256 持久化去重落 `点亮灯火/recording-scan-state.json`（上限 5000），拒绝学习库根/notes/点亮灯火及其子目录或包含学习库的上级目录；统一规则「凡源文件在扫描目录内复制校验成功（大小一致）后一律 unlink 移走（unlink 失败仅记 warning 不删记录），外部手动 pick/drop 只复制不删原文件」，源删失败保留已入库素材；主进程 15s `setInterval` 仅 auto 开启且目录非空时启动（single-flight `scanRunning` 互斥），`echoSettingsSave` 改扫描字段后重评估、重置时停止，IPC `echoScanRecordingsNow`（`echo:scan-recordings-now` 手动立即扫不受 auto 限制）与 `echoOpenScanDir`（`echo:open-scan-dir`），目录选择复用 `setupSelectDirectory`；设置页 `EchoSettings` 语音识别卡底部 `echo-scan-settings` 子区（`echo-scan-auto-switch`/`echo-scan-now-btn`/`echo-asr-speaker-count`）独立走 `echoSettingsSave` 不改原 `saveAsr` 调用参数。素材详情 `MaterialDetailView` 标题下有状态摘要卡 `echo-material-status-card`（解析状态/通道模型/时长、听感报告四态、主助理事件态、failed 暖色错误框 + details 折叠 `errorDetail`）与操作栏（重试解析 `echo-material-retry-btn` + 通道下拉 `echo-material-retry-asr`、取消任务 `echo-material-cancel-btn`、ready 态「让主助理分析这段录音」`echo-material-notify-agent-btn` 走 `echoTeamRetryMaterialEvent`、挂载提示、删除行内二次确认 `echo-material-delete-btn/confirm/cancel` 调 store `deleteMaterial` 成功后回 events 列表，内联消息 `echo-material-action-msg`）。 长录音链路补充：百炼轮询不设总时长硬上限（`stepTimeoutMs: 0`，仅连续 10 次轮询网络失败才判断网失联，显式 `maxPollMs` 仅供测试注入）；`taskId` 提交即持久化到 `materials.json` 的 `asrTask`，重启恢复续查同一云端任务、手动 `retry` 清掉重提，转写完成清除；大文件 OSS 上传用 `openAsBlob` 流式磁盘 Blob 且默认超时按 150KB/s 慢上行估算（最低 20 分钟），结果 JSON 下载 300s 内部重试 3 次；若百炼返回单文件时长/大小超限（`isCloudFileLimitError`）自动降级 `splitAudioForAsr`（40 分钟/段，每段结果缓存 `asr-chunks/result-*.json` 断点复用、按分片真实时长累加偏移）合并；概览默认全文直送不限制输出字数与标签数（`summaryTimeoutMs` 默认 120s，`>8 万字` 或合并失败时走分块兜底保留完整文本）；百炼 Key 读取经 `getAsrApiKeyDetailed` 区分 `not_configured`/`decrypt_failed`（本机解不开旧 `v10` 密钥文件时明确提示到设置页重新保存，不再静默吞成未配置），Key 类错误禁止自动重试；转码阶段即写入 128kbps 估算真实 `durationSec`（不再显示 `0:00`）；主动事件与简报事件 Prompt 不再写死回复字数上限。
- **助理玩偶头像**：8 款角色玩偶与贴纸动图 WebP 衣柜（含 3D 玩偶与透明贴纸，部分圆框徽章）在 `src/assets/echo-dolls/`（8 款兼容旧 6 个 `avatarId` + `jolly`/`nailong`，显式静态 import 映射见 `src/lib/echo-doll-assets.ts`）；6 状态纯状态机（`src/lib/echo-doll-state.ts`）与 `useEchoDollLiveState` 绑定 `runningByKey` 及回合生命周期，历史消息用 `animated={false}` 静态定妆图、运行位与预览播放循环动画。
- **锁定决策入口**：不在本文件复制决策表。改动前读归属模块 README 的「本模块已锁定决策」（模块清单见 `docs/点亮灯火计划/README.md` 第 4 节，如 `docs/点亮灯火计划/modules/skills/README.md`）；跨模块存储治理见 `docs/点亮灯火计划/architecture/README.md`。
- **Echo 加载与订阅生命周期**：`useEchoStore` / `useEchoTeamStore` 的流订阅与已加载会话在切页离开时保持常驻（不在 `Echo.tsx` unmount 调 `dispose`；`dispose` 仅用于重置/测试清理，`resetEchoClientStores` 会先置 `initialized:false` 再幂等 `init`）。团队 snapshot 未返回且 `roomItems` 为空时渲染 `echo-room-loading-skeleton`，`echo-room-empty-hint` 仅在 `initialized` 后显示；重进仍在挂载 effect 触发 `echoBriefingEntrySync` 与后台 `refreshOrganized`。`codexStatus` 自动检测延后 200ms 并经 store TTL 缓存（正结果 60s、负结果 15s，手动「重新检测」传 `force=true`）；Codex 命令与 PATH 解析在运行时使用 `resolveCodexCommandAsync` / `getHydratedPathEnvAsync`（`execFile` 异步子进程 + 缓存），回合 spawn、`listModels`、`codexStatus` 均显式传异步 `PATH`，不在主进程做同步 `PowerShell/reg` 定位。群聊 `MentionMarkdown`/`MentionText` 已 `memo`，`EchoTeamRoomMain` 按当前 `activeTarget` 精确订阅切片。

## 迭代记事板（notepad）

- **数据与分类**：开发版读写根目录 `notepad.json`（进 Git），打包版在 `~/.studyparlor/notepad.json`。待办 `notepadItems` 分 bug/feature/improvement，档案为 `notepadLog`；「追 issue/看评论」只处理评论里无 resolvedAt 的项。详见 `.agents/skills/notepad-triage/SKILL.md`。
- **读取与认领**：app 运行时除磁盘文件外，经 CDP 9222 调 `window.api.getState()` 核对运行态待办，并读 `~/.studyparlor/notepad-claims.json` 标认领者。接单先跑 `scripts/notepad-claim.cjs`（claim `<id> <branch>`，取消 release；他人已认领默认跳过，仅明确要求接管才加 `--force`）。
- **图片与 Git**：磁盘 `images` 只存 `"notepad-images/<hash>.<ext>"` 相对引用，文件在 `notepad.json` 旁 `notepad-images/`；开发版 JSON 与图片必须同次提交进 Git。手动维护绝不改动或手造 images 引用，看图直接开对应图片。
- **归档与运行态写回**：完成须自行移入 `notepadLog`（写 `resolvedAt`、`source: 'agent'`），处理完评论写 `resolvedAt`/`resolution`。app 运行中禁止直接改磁盘 state.json 或 `notepad.json`，须经 `state:patch`（开发实例走 CDP 9222）；关闭后才可落盘并释放认领。

## 画作策展

- 画库策展脚本链：唯一图源获取入口 `scripts/curation-fetch.cjs` → 批次下载/组装脚本 → `scripts/curation-gallery.cjs` 生成预览画廊 → 用户导出选画清单（selection.json）→ `scripts/curation-merge.cjs` 合入；策展 staging 产物本地生成且已 gitignore，不进库。
- 运行时画库与裁剪/换画/删画见 `electron/ipc/paintings.ts`、`electron/lib/painting-focus.ts`；批次史参考 `docs/superpowers/plans/paintings-collection-draft-2026-09-28.md`（执行前核对脚本现状）。

## 轻规格开发协议（SDD）

本仓库覆盖插件 skill 的重型默认流程：

- **L0（bug、小优化、可逆改动）**：不写 spec/plan/审批文档、不新建设计稿 `.md`、不更新 `docs/README.md`；直接 TDD（复现/行为测试 → 最小实现 → 定向测试）。
- **L1（跨模块或新交互）**：确有歧义才在对话给 ≤8 行方案（出口、边界、验收），不落文件。用户授权自主推进（如「几个一起修」「去做吧」）即视为批准 L0/L1，做完汇报不停等审批。
- **L2（存储迁移、权限安全、运行时选型等不可逆决策）**：只在归属模块 README 写 ≤1 页短决策块（结论、理由、非目标、回退代价），不建 spec+plan 对。
- **Skill 覆盖**：L0/L1 与已授权批次不调用 `superpowers:brainstorming`、`superpowers:writing-plans` 等重型 skill，除非用户点名或要求先写 spec/plan。保留测试先行，不强制 plan 文件。
- **冻结与止损**：`docs/superpowers/` 历史快照默认冻结，不强制补墓碑/索引。`npm run docs:check` 只查 status、指针与 `AGENTS.md` 文档引用有效性；非用户要求的文档治理两轮无进展即停。

## 视觉约束与启动排查

- **视觉**：暖暗色基调，Tailwind 色板在 `tailwind.config.ts`，全局样式 `src/styles/globals.css`；`font-serif` 栈为 `"Noto Serif SC"` → `"Source Han Serif SC"` → `Georgia`（本机单装 Source Han Serif Heavy 时避免 400 被映射成 Heavy 900）；UI 约束以 `src/components/` 现状和 `tests/briefing-p1p2-contract.test.tsx` 为准。页面级 `React.lazy` 的 `Suspense` 兜底用 `src/components/PageLoadSkeleton.tsx` 的 `BriefingLoadSkeleton`/`EchoLoadSkeleton` 布局骨架，不用 `null`；Milkdown `WritingEditor`/`WritingToolbar` 与分割线插件经 `LazyWritingEditor.tsx`/动态 `import` 拆出首屏静态图。启动后空闲预取 Study/Briefing/Echo 页面 chunk（`src/lib/page-preload.ts`），Cover 按钮悬停/聚焦预取目标页。
- **启动排查**：窗口 `backgroundColor: '#1a1410'` 且 `show:false`，`ready-to-show`（首帧 splash 就绪）才最大化并 show。`runBootSequence`（核心 `electron/lib/boot-sequence.ts`）注册 IPC 后约 2s 分阶段多 tick 推进 progress 至 100 再发 `boot:complete`（让原版 LoadingScreen 各视觉层完整展开），不阻塞等待模型网络探活、不跑宪法报告同步（模型探活在揭示后单次后台 `ipc.llmProbe()`，报告同步在 deferred 任务）。App 只由 `<LoadingScreen onComplete>` 切出（`boot:complete` 与首个 progress 仅触发 `init()`+Cover 预载并行 prework），预载极端未完成时用 `CoverLoadSkeleton` 过渡不露裸棕底；LoadingScreen 首帧绘制后后台预热 Echo 模块与玩偶 anchor 图。启动慢、棕色闪屏或端口占用先看 `npm run dev` 输出的 `[startup-watchdog]` 摘要（自带病因与指引）；不要批量杀进程，历次根因档案见 `docs/superpowers/plans/2026-07-10-fix-dev-hang-and-orphan-processes.md`。
