---
status: planned
verified: 2026-12-24
---

# 点亮灯火 E2E 深化与产品缺口收口计划（2026-12-25 执行计划 / 1225 计划）

> **执行进度回写（2026-12-24，T27 / D25，`codex/echo-material-value`，代码提交 `9bbfccea`）**：本计划经用户按「应用侧/引用侧价值」筛选拍板后**部分落地，故按 W5 规则保留 `status: planned`**。
> - ✅ **已落地**：W1（test-only 对话框与打开目录接缝 + 5 条 E2E 含取消与目录标记）、W2a（执行层 `disabledTools` 拦截 + TDD 单测/E2E）、W2b（`loop.ts` 首次落盘进 `try` + 二次落盘保底 + 单测）、W2c-1（已拍板：「素材」页底部 `EchoOrganizedSection` 轻量卡片/待办列表）、W2c-2（已拍板：卷宗行「去 设置 → 卷宗 修改」按钮 `echo-profile-goto-btn`）；另额外完成「挂载/取消挂载引用一致性修复」与「T17 `get_audio_insights` / `listen_audio_segment` 工具挂载」两项高价值收口。
> - ⏭️ **按用户拍板 D25 明确不做（非遗漏项）**：**W3**（共享 Electron 实例提速试点：对产品零直接价值且引入跨用例串扰风险）与 **W4**（真人声样本 WAV 二进制入 git：本机无已验证 ASR Key 无法在线验证识别率，且 T17 后推荐通道已切百炼异步文件转写，待用户在设置页填百炼 Key 后用真实录音做在线冒烟更有价值）。说话人真名主动询问亦继续按 D22 延后。
> - ✅ **门禁与交付**：Echo 定向 vitest 35 文件 / 157 用例全绿（0 跳过）；`node scripts/e2e-echo-run.cjs` 隔离构建 **55 passed + 1 skipped、0 retry、6.0 分钟**；`docs:check` 通过；`项目总控.md` 已同步 T27 / D25 与 §8 详细日志。已获用户授权合并本地 main；未推远程（推送需用户明确指令）。

> 编写日期：2026-12-24 深夜。定位：**明天（2026-12-25）的直接执行计划**，写给明日接单的 Agent 或人机协同会话；看完本文件即可直接开工，不需要重新做需求访谈。
> 配套基准：`docs/点亮灯火计划/项目总控.md`（宏观进度唯一事实源）；PRD `prd-product-and-compat.md`；会话流契约 `session-flow-design.md`；语音侧在途方案见 D22/T17。

## 0. 今天已完成的基线（明天不要重做）

截至本地 `main`（E2E 合并点 `ee4ba20`，后续 main 已有语音侧文档/代码推进，明天开工先 `git log -5` 对齐最新 HEAD）：

- **7 个 Echo E2E spec、46 条用例**：常规 **45 条全跑** + **1 条 `@real-asr` 默认跳过**。
  - `echo-lamp.spec.ts`（3）、`echo-session-flow.spec.ts`（3）、`echo-chat-composer.spec.ts`（10）、`echo-materials-engine.spec.ts`（9，含 1 条 `@real-asr`）、`echo-tools-context.spec.ts`（8）、`echo-config-skills.spec.ts`（7）、`echo-settings-shell.spec.ts`（6）。
- 已验证单轮 **0 retry `45 passed + 1 skipped`**（约 4.3 分钟）；相关组件/模型/存储定向 vitest 全绿。
- 一键脚本：`node scripts/e2e-echo-run.cjs`（自动隔离构建 `.e2e-out` 并跑 7 个 Echo spec，默认 `--retries=0 --workers=2`；`--no-build` 复用已有产物；`--real-asr` 单独跑真 ASR 用例）。不依赖缺失的 `node_modules/.bin`，直接 `node` 调用 CLI。
- `e2e/source-map.json` 的 `echo` 分组已包含全部 7 个 Echo spec，`node scripts/e2e-changed.js` 无孤儿警告。
- 模型菜单新契约已适配：全量 `/models` 列表 `echo-model-item-<configId>-<modelId>`、`data-model-id`、`echo-model-refresh`、思考档 `echo-effort-option-low/high/max`、非调档 `echo-effort-unsupported`；菜单内已无 `echo-model-follow-global`（恢复全局跟随走设置页 `echo-follow-global`）。
- 原子写 `writeJsonAtomic` 已在 `e0e11ab` 落地「唯一临时文件名 + EPERM/EBUSY 退避重试」并经受 45 例全量验证。
- **目录隔离硬纪律**：所有 E2E 用隔离 `.e2e-out` + `E2E_APP_ENTRY` + fixture 随机 `--remote-debugging-port=0` + 独立临时 `E2E_CONFIG_DIR`/学习库/临时 `USERPROFILE`；绝不覆盖主工作区 `out/`，绝不读写真实 `~/.studyparlor/asr-key.enc`（测试中断言真实 Key 哈希不变），不在主工作区跑广泛 `taskkill`，不碰 5173/9222。

## 1. 明日执行原则与默认拍板项

1. **实现优先、测试不改业务语义**：断言以真实代码行为为准；本计划中「默认推荐修改」的产品行为（W2a/W2b）属已在本计划列明的加固项，其余产品形态项（W2c 卡片/待办 UI）需用户确认后才动。
2. **隔离流程**：明天若主工作区仍有其他并行会话，按 AGENTS 默认建 `codex/echo-e2e-1225` 分支 + 兄弟目录 worktree（`node_modules` 用 junction 指向主仓库或独立安装）；若用户明确说直接在 main 改，则精准 `git add` 指定文件，绝不 `git add -A`，绝不碰用户未提交的 4 个文件（`Pictures/index.json`、PRD、`notepad.json`、`painting-manifest.json`，以开工时 `git status` 实际为准）。
3. **WBS / 决策编号防撞号**：`项目总控.md` 目前已到 **D22 / T17**（语音侧），明日登记 WBS 与 D 决策时**必须读取当时总控最大编号顺延**，禁止直接写死 T18 导致与语音侧撞号。
4. **验收门禁（全量 E2E 不作合并门禁，仅本计划要求自身全量回归一次）**：
   - 受影响定向 vitest（改哪个文件跑哪个测试）+ Echo 相关组件/工具测试。
   - `node scripts/e2e-echo-run.cjs`（Echo 7 spec 全绿；默认 0 retry 测一次真实时序，如有外部负载偶发必须记录原因，不许拿 retry 掩盖真 bug）。
   - `node scripts/docs-status.cjs`（docs:check）。
   - 合并进本地 main 需用户授权；推送远程只在用户明确说「推远程」时执行。

## 2. 明日工作包拆解（按执行顺序）

### W1（P0，第一个做）｜test-only 原生对话框与「打开目录」接缝 + 真实上传按钮 E2E

> **状态（2026-12-24 T27）**：✅ 已按上述方案落地（E2E 门控含 `E2E_OPEN_DIALOG_CANCEL` 与打开目录标记文件断言），详见 `echo-materials-engine.spec.ts` 末尾 W1 describe（5 条用例）。

- **目标**：把现在因怕弹系统窗口而绕开的 4 个真实按钮变成「真实 UI 点击 → IPC → 引擎/路径 → 页面可见」端到端链路，同时绝不弹窗打扰用户桌面。
- **产品侧最小改动（约 10 行，全部包在既有 E2E 门控内）**：文件 `electron/ipc/echo.ts`。
  - 参考仓库既有 `isE2EMock()` 写法，局部定义 `const isE2E = () => process.env.NODE_ENV === 'test' && Boolean(process.env.E2E_CONFIG_DIR)`（先检查 `echo.ts` 是否已有同名 helper，有则复用）。
  - `echoPickAndIngestAudio`：`if (isE2E() && process.env.E2E_OPEN_DIALOG_PATHS)` 时解析 JSON 数组或按平台分隔符拆分的绝对路径数组，直接走 `getEngine().enqueuePaths(paths, 'pick')` 返回 `{ materialIds }`；无该环境变量时保持原 `dialog.showOpenDialog` 逻辑不变。可设 `E2E_OPEN_DIALOG_CANCEL='1'` 返回 `{ materialIds: [], canceled: true }` 测取消分支。
  - `echoOpenFolder`：`if (isE2E())` 时只做 `ensureEchoWorkspace(cfg.libraryPath)` 并返回（不调 `shell.openPath`），或写入一个临时标记文件供测试断言调用参数；**绝不调用 `shell.openPath`**。
- **E2E 用例（补在 `e2e/specs/echo-materials-engine.spec.ts`，注意 `test.use({ extraEnv: { ...tempHome.env, E2E_OPEN_DIALOG_PATHS: JSON.stringify([wavPath]) } })` 按 describe 或文件注入）**：
  1. **Composer `+` → `echo-menu-upload` 上传**：先填未发送草稿 → 点击上传（不点原生框）→ 断言当前对话页不跳走、草稿保留、`echo-composer-hint` 显示已加入队列提示 → poll 素材库新素材 `status === 'ready'`（走真 ffmpeg + 本地 mock ASR）→ 无 `stream:true` 自动整理请求（2A 决策）。
  2. **素材页 `echo-materials-pick-audio`「选择音频文件」**：点击后素材出现在列表并 `ready`；另跑 1 次 `E2E_OPEN_DIALOG_CANCEL='1'`（可在文件内拆一个小 describe 设置不同 `extraEnv`）断言返回 `canceled` 且列表数量不变。
  3. **空态 `echo-idea-0` → 整理弹窗 `echo-organize-upload`「上传新录音」**：点击上传后 `echo-organize-notice` 出现（「录音已加入转写队列…」）、弹窗不崩、素材入队并转好。
  4. **存储页 `echo-open-folder-btn` 真实点击**：点击后按钮不报错、`settings-echo-storage` 仍可见、`echo:open-folder` 调用安全返回且不弹 Explorer。
- **验收**：上述 ≥5 个新断言场景所在 spec 单跑通过，且全套 Echo E2E 新增后仍 0 retry 全绿。

### W2（P1，安全/健壮性收口 + 产品缺口拍板项）

#### W2a（默认推荐改产品）工具执行层二次拦截「已停用工具/技能」

> **状态（2026-12-24 T27）**：✅ 已落地（`ctx.disabledTools` 优先、否则读 settings；`loop.ts` 传入当前 settings 避免重复读盘；E2E 断言用子串「停用」匹配实际文案「已被用户在配置页停用」）。

- **现状缺口**：配置页 `disabledTools` 目前只在 `loop.ts` 的 `buildLlmToolDefs` 里过滤下发给 LLM 的 `tools` 数组；若模型幻觉强行发出已停用工具调用，主进程 `tools.ts` 的 `execTool` 不检查禁用表仍会执行写盘（如 `save_todos` 会写 `todos.json`）。`load_skill` 自身已有停用技能报错，但通用工具没有执行层防线。
- **改法（`electron/lib/echo/tools.ts`）**：在 `execTool` 的 `switch` 之前检查 `readEchoSettings(libraryPath).disabledTools`（若 `ctx` 已传入 `disabledTools` 优先用 `ctx.disabledTools` 以免每次读盘，查 `tools.ts` 的 `ctx` 形状对齐实现）：命中禁用工具时返回 `{ modelText: \`工具 ${call.name} 已被用户在配置页停用，已拒绝执行。请改用其他工具或直接回答。\`, humanSummary: '工具已停用，已拦截执行', isError: true }`。
- **配套 E2E（补在 `echo-tools-context.spec.ts`）**：配置页停用 `save_todos` → 回到对话，mock 第一轮无视下发工具列表**故意强发** `save_todos`（items: `['不该写入的待办']`）→ 第二轮读 tool 返回后给文字回复 → 断言 tool 消息内容含「已停用」/「拒绝执行」、`window.api.echoListTodos()` 为空或不含该文本、磁盘 `todos.json` 无新增、下一轮正常对话。先在旧代码上跑出红灯验证确实复现缺口，再改绿（TDD）。

#### W2b（默认推荐改产品，测试放单测不放 E2E）`loop.ts` turn 前首次落盘纳入 `try` 收口

> **状态（2026-12-24 T27）**：✅ 已落地（首次落盘进 `try`；`catch` 内与 `turn_done` 前落盘均加 `try/catch` 保底确保结束事件必达；单测用同名目录占位触发真实 `renameSync` 失败，断言 0 `unhandledRejection` 且不发 LLM）。

- **现状缺口**：`loop.ts` `runEchoTurn` 在 `try {` 之前执行首次 `saveSession(args.libraryPath, working)` 与 `args.onEvent({ type: 'turn_start', ... })`；虽然 `e0e11ab` 已给 rename 加了重试，但若遇持续性写盘异常（如磁盘满/权限损坏），此处抛错会被 `echoSendTurn` 的 `void runEchoTurn(...).finally(...)` 吞成 `unhandledRejection`（主进程只 `console.error`，不发 `turn_error`），前端乐观气泡永远停在「正在工作中」。
- **改法**：将这两行移进紧随其后的 `try` 块首行（保留注释说明先落盘再推 `turn_start`）；确认 `catch` 块内的 `saveSession` 若二次失败也有保护（可将 `catch` 内 `saveSession` 包 try/catch 保底，确保 `turn_error` 事件一定发出）。
- **测试放 vitest（`tests/echo-loop.test.ts` 或 `tests/echo-loop-session.test.ts`），明确不进 E2E**：用注入/mock 方式让 `saveSession` 写盘持续失败，断言 `runEchoTurn` Promise 正常 resolve（不 reject）、事件回调收到 `type: 'turn_error'` 且携带 `session`（或 turn 标记为 `error`）、不产生未处理拒绝。原因：模拟磁盘满在 E2E 里成本高且脆，纯逻辑收口单测毫秒级验证最准。

#### W2c（需用户拍板后才动产品代码；不拍板就只更新文档清单）

> **状态（2026-12-24 T27 / D25）**：✅ 用户已明确拍板 1、2 两项均做——1 采用本文件默认建议「素材页底部独立轻量分组」（`EchoOrganizedSection`）；2 恢复行内链接按钮 testid `echo-profile-goto-btn`（跳转 `ProfileSettings` 并可经 `settings-back-button` 返回 Echo 配置页）。均已配单测与 E2E。

1. **整理卡与录音待办缺 UI 出口**
   - **事实**：`save_event_card` / `save_todos` 落盘正常（卡片同时存 `.json` 与 `.md`），IPC `echoListCards`/`echoListTodos`/`echoToggleTodo` 已通且已被 E2E 覆盖，但 `src/components/` 无任何组件调用它们，用户在界面看不到卡片列表也勾不了录音待办。
   - **设计红线**：`EchoPlanPanel` 是 Agent 本轮工作计划（`update_plan`），**绝不能混用**为 `todos.json` 用户行动待办（`session-flow-design.md` §4.2-3 明确两者语义不同）。若做 UI，默认建议放「素材」页底部独立轻量分组或素材行展开区内的「卡片 / 待办」轻量行列表（无框列表行风格对齐 Muse，禁止胶囊卡片墙）。
   - **若拍板做**：补 E2E（`echo-materials-engine.spec.ts`）：素材详情或对应分组展开看到刚保存的卡片标题与待办文本 → 勾选待办 → `todos.json` 对应项 `done: true` 且刷新界面后勾选态保持。
2. **配置页卷宗行缺「去 设置 → 卷宗」跳转按钮**
   - **事实**：PRD §8.1 写了底部放链接 `去 设置 → 卷宗 修改`，当前 `EchoConfigPanel.tsx` profile 行展开只是纯文本 `l.content`。store 的 `gotoSettingsSection('profile')` 跳转逻辑已现成可用。
   - **改法**：在 profile 行展开内容下加文字按钮「去 设置 → 卷宗 修改」，onClick 调 `gotoSettingsSection('profile')`（给纯 testid `echo-profile-goto-btn`）。
   - **配套 E2E（`echo-settings-shell.spec.ts` 或 `echo-config-skills.spec.ts`）**：展开 `echo-prompt-row-profile` → 点击跳转按钮 → `settings-page` 可见且卷宗内容区（姓名/侧写输入框）可见。

### W3（P2，纯测试侧提速）共享 Electron 实例 fixture 试点

> **状态（2026-12-24 D25）**：⏭️ **用户按价值筛选拍板不做**。原因：对产品使用零直接价值，且当前正处于产品/工具/UI 改动期，共享实例引入的跨用例状态串扰风险大于测试提速收益。未来若要评估可另开独立批次，不在本收口计划遗留阻塞。

- **现状瓶颈**：46 条用例每条都独立 spawn 一个 Electron 实例，启动 + Windows `killProcessTree`/WMI 清理占去大半时间（全套约 4.3 分钟，断言本身只跑约几十秒）。
- **安全边界（重要）**：共享实例不能全量一刀切。重启恢复、后台多会话并发、引擎队列/取消、跨会话流式污染这类强隔离用例**保留每用例独立 Electron 实例**。
- **试点方案**：在 `e2e/helpers/`（或 `echo-common.ts` 旁新增 `echo-shared-fixture.ts`）增加可选的 `sharedEchoWindow`（test/worker scope 的 Electron 单实例，独立 `E2E_CONFIG_DIR` 与独立临时学习库与临时 `USERPROFILE`）。在每个测试开始前跑统一的 `resetEchoSharedState(window)`：
  - 若有正在流式的 turn 先调 `echoStopTurn` 并等 `streaming === false`（上一个用例必须在 finally 里等流结束或主动 stop，绝不带着运行中 turn 交给下一条）。
  - 通过 IPC 恢复默认 Echo 设置（`echoSettingsSave({ disabledTools: [], disabledDomains: [], disabledSkills: [], followGlobalModel: true, model: null, llmConfigId: null, reasoningEffort: null })`）、`echoPromptResetBase()`、重置/恢复本用例会覆盖的内置技能（仅本用例改过的）、删除非主会话或每条测试只使用自己新建的会话 ID 定位气泡（点击 `echo-new-session` 新开独立空会话，避免清空磁盘引发引擎缓存问题）。
  - 素材库是累积型的：本试点只选**不依赖「素材库为空」前提**的配置页用例！`echo-config-skills.spec.ts` 中涉及「新建技能数=8 内置」或「提示词索引不包含」的用例注意用相对差值断言（前后数量差 `+1` 而不是绝对总数，或者每条用例自建唯一命名技能查自己的 `skill-card-${name}`），避免共享实例导致绝对计数脆挂。
- **验收**：`echo-config-skills.spec.ts` 切到共享实例后**连续跑 3 次 0 retry 全绿且无串扰**；跑全套 Echo 记录耗时，目标从 ~4.3 分钟降到 **≤ 2.5 分钟**（若达不到则保留独立实例并在总控记录实测瓶颈，不为速度牺牲稳定性）。试点成功后可评估把 `echo-config-skills` 的开关类断言方式推广到 `echo-tools-context` 中的纯开关 UI 测试。

### W4（P2，真 ASR 识别质量冒烟基准样本）

> **状态（2026-12-24 D25）**：⏭️ **用户按价值筛选拍板本轮不做**。原因：真识别率断言需真实 Key 才能验证（不能写未跑过的断言挂门禁），且 T17 已把推荐语音通道切到百炼 `qwen-audio` 异步文件转写（非本用例原 openai-compatible 同步接口），与其合成二进制样本入 git，不如用户填百炼 Key 后直接以真实录音做在线冒烟。后续若补做，须先确认百炼 ASR provider 参数与 mock/真链路一致。

- **现状**：`@real-asr` 默认用程序合成的正弦波 `makeWavBuffer(3)`——只验证接口鉴权、上传管道与落盘链路通断，真 ASR 对纯音调大概率返回空文本，检验不了识别准确度。
- **改法**：
  - 准备一段 **10–15 秒中文人声 WAV（16kHz 单声道 16bit，约 300–500KB）**，台词固定包含 3 个清晰词：`「体验会」「预算五万元」「下周验收」`（可用本机 TTS 一次性合成后落盘为静态资产，例如放 `e2e/fixtures/echo-real-asr-sample.wav`；若不希望二进制进 git，则存本地非追踪路径并在文档写明路径，优先入 git 便于跨机一致）。提交前用 `ffmpeg` 核格式并确认文件大小合理。
  - 更新 `echo-materials-engine.spec.ts` 的 `@real-asr` 用例：默认音频改指该样本（仍允许 `ECHO_E2E_REAL_AUDIO_PATH` 覆盖）；断言 `status === 'ready'`、`tr.provider` 非空、`tr.segments.length > 0`，以及 3 个关键词中**至少宽松命中 1 个**（容错同音字/分词差异，避免 ASR 正常输出被判误报）。
  - 保持默认 `test.skip(process.env.ECHO_E2E_REAL_ASR !== '1')`，只通过 `node scripts/e2e-echo-run.cjs --real-asr` 手动跑，不进合并门禁。
- **与语音侧在途方案（D22/T17 百炼说话人转写）对齐**：明天动手前先读 `项目总控.md` T17 状态与 `electron/lib/echo/asr.ts` / `ingest.ts` 最新实现——若百炼适配器已合入且与 openai-compatible 并行，检查 mock ASR server 路由/字段是否需要同步支持百炼请求格式（或在 `@real-asr` 里明确指定 provider 参数），避免 E2E 的 mock ASR 与真 ASR 测错适配器。如果语音侧尚未合并到 main，则在计划中记录并在合并时做一次冲突核对。

### W5（收尾）总控同步、回归与合并交付

1. 把本计划实际完成项勾入 `项目总控.md` 对应 WBS 行（编号顺延），在 §4 登记新增拍板决策（若有），在 §8 进展日志顶部追加明日完成日志与精确测试数字、commit hash。
2. 将本文件 `status` 从 `planned` 改为 `current`（全部落地）或保留 `planned`（部分因外部 Key/未拍板项未完成，并逐项标注剩余原因），同步更新 `docs/README.md` §5 标签。
3. 跑最终门禁：受影响定向 vitest + `node scripts/e2e-echo-run.cjs`（全套 0 retry）+ `node scripts/docs-status.cjs`。
4. 精准提交、清理临时 worktree/junction（先解链接再删目录），汇报用户并询问是否合并/推送。

## 3. 推荐执行时间盒与顺序速查

| 顺序 | 工作包 | 是否改产品代码 | 预计用时（含验证） | 前置条件 |
| --- | --- | --- | --- | --- |
| 1 | W1 原生对话框 test-only 接缝 + 4 类按钮 E2E | 是（仅 E2E 门控内，不改正常行为） | 45–60 分钟 | 无，直接开工 |
| 2 | W3 配置页共享实例提速试点 | 否（只改 E2E） | 45 分钟 | W1 后跑基线对比；若 3 连跑有串扰立即回退共享试点并记录 |
| 3 | W2a 工具执行层二次拦截 + TDD E2E | 是（安全防线，默认推荐） | 30–40 分钟 | 默认按推荐执行；先写红测再改绿 |
| 4 | W2b `loop.ts` 首次落盘进 `try` + 单测 | 是（4–8 行防御收口） | 20 分钟 | 默认推荐，单测覆盖即可 |
| 5 | W4 真人声样本与 `@real-asr` 关键词断言 | 否（只加测试资产/断言） | 20–30 分钟 | 真 ASR 实跑需用户 `ASR_API_KEY` 或已存 Key；无 Key 完成静态逻辑与样本即可 |
| 6 | W2c 卡片/待办 UI 或卷宗跳转按钮 | 是（UI 形态变化） | 按拍板另估 | **需用户明确拍板才做**；未拍板就保留在文档偏差清单里 |
| 7 | W5 总控同步、全量 0 retry 门禁、汇报 | 文档 | 20–30 分钟 | 前序已完成项 |

## 4. 明日接单注意事项（给下一位 Agent 的防坑提醒）

- **macOS 跑 Echo E2E 的强制安全纪律（2026-12-24 踩坑后固化进代码，勿回退）**：
  - **必须用 `node scripts/e2e-echo-run.cjs` 跑**：它已在 macOS 自动加 `caffeinate -dims`（防 Idle Sleep 把测试冻结出假超时/空白屏，跑完自动释放断言）、默认 `--workers=1 --retries=0 --timeout=90000` 串行跑（同刻最多一套 Electron 树），并设 `PLAYWRIGHT_HTML_OPEN: 'never'`（防失败后 HTML reporter 驻留 9323 端口不退出）。
  - **绝不移除 `--use-mock-keychain`**（集中在 `e2e/helpers/electron-launch.ts`）：否则 Electron `safeStorage` 访问 macOS Keychain 会反复弹系统密码/授权框并导致 `safeStorage 不可用`。同处还禁了遮挡/后台节流、POSIX `detached` 进程组清理（fixture 负责整树回收；手动重启 Electron 的用例必须先等旧进程退出再启动新实例）。
  - **防外网与 Key 隔离已内建**：`enterEchoWithMock` 会把 `.env` 预置的 `llmConfigs` 全部重定向到本地 mock（新增任何 Echo E2E 都必须走它进入，禁止跳过它自点模型列表）；每条测试 `HOME` 固定为 `testConfigDir/e2e-home`（不要用文件级共享 `tempHome` 跨用例存取 Key 文件；需要断言加密落盘路径时读 `path.join(testConfigDir, 'e2e-home', '.studyparlor', ...)`）；`ASR_API_KEY` 不注入测试 Electron。
  - **本机无系统 ffmpeg 时**：在 worktree 用独立目录 prefix 装 `ffmpeg-static`（不要 `npm install` 进根 `node_modules` 以免改变 lock 依赖树），运行时传 `FFMPEG_PATH=<...>/node_modules/ffmpeg-static/ffmpeg`；不要把二进制只放 `/tmp`（系统清理会删掉）。
  - **协议细节**：mock LLM 收到的 `role:'tool'` 消息通常只有 `tool_call_id` 不带 `name`，按工具调用顺序/内容匹配结果，勿用 `tools.find(t => t.name === ...)`；`chatRequestsOf(mock)` 含非流式摘要请求（`stream:false`），统计对话轮次请过滤 `r.stream === true` 或先等素材 `ready`。
  - **wire/文案细节**：工具拦截文案为「已被用户在配置页停用，已拒绝执行」（断言子串用「停用」而非「已停用」）。

- **mock LLM server 必须实现 `GET /models`**：最新模型目录 IPC 会对每个已配置 `llmConfig.baseUrl` 拉 `/models`；测试环境里 `.env` 预置的默认 Kimi 配置也要在测试内改指到本地 mock（参考 `echo-chat-composer.spec.ts` 里跨配置模型目录用例的做法），否则测试会向真实外网发请求且模型列表多出不可控条目。
- **素材标题可被概览标题覆盖**：`ingest.ts` 在 `ready` 时会用 `summarize` 返回的 `title` 覆盖素材显示标题，`fileName` 不变；按稳定 ID 或 `fileName` 定位素材行。
- **`cards/` 每张卡有 `.json` 和 `.md` 两个文件**：统计卡片文件数务必 `filter(f => f.endsWith('.json'))`。
- **`window.api` 被 contextBridge 深冻结**：不能 `Object.defineProperty` 或赋值覆盖 `window.api.getPathForFile`；用 W1 的主进程 E2E 门控模拟文件选择路径。
- **设置页与 Echo 内部配置页别搞混**：域开关 `echo-domain-switch-*` 和工具开关 `echo-tool-switch-*` 在 Echo 工作台「配置」标签页里，不在全局 `Settings → 点亮灯火` 卡片里；全局设置里只有模型、ASR 与存储统计。
- **不要碰全局 `activeLlmConfigId` 与 5173/9222**：Echo 模型切换只写 Echo 专属 `settings.json`；断言全局 `activeId` 不变是每次模型测试的必查项。
