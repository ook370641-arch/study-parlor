---
status: current
verified: 2026-12-30
---

# Settings 模块 · Echo 配置页、全局模型与产品兼容基准

## 1. Echo 配置页现行结构

`src/components/echo/EchoConfigPanel.tsx` 当前有 **3 个子 Tab**：`上下文与提示词`（`context`）、`技能`（`skills`）、`团队`（`team`，后加）。原 PRD §8 只写了前两个 Tab，原文已完整搬至 [`../skills/prd-skills-and-context-ui.md`](../skills/prd-skills-and-context-ui.md) 作基础规格参考。

### 「上下文与提示词」子 Tab（`ContextTab`）

- 保留系统提示词分层预览与 base 编辑、卷宗同源只读、夜航简报 5 域检索开关（`disabledDomains`）和工具开关（`disabledTools`）。
- 新增「夜航简报摘要与主动事件」卡片（详见 [`../skills/README.md`](../skills/README.md) 与 [`../skills/triggers-and-agent-events.md`](../skills/triggers-and-agent-events.md)）：
  - `echo-briefing-sync-switch`：每日自动轮询开关；
  - `echo-briefing-sync-time`：本地每日执行时间（`HH:mm`，失焦保存）；
  - `echo-briefing-event-trigger-switch`：轮询有变更是否发主群 Agent 事件；
  - `echo-recording-event-trigger-switch`：录音就绪是否发主群 Agent 事件；
  - `echo-briefing-sync-now`：立即执行一次共享远端轮询 + 本地摘要同步；
  - `echo-briefing-diff-toggle-<eventId>` / `echo-briefing-diff-view-<eventId>`：展开最近变更的前后 diff。

### 全局设置与密钥红线

- 模型与推理档沿用 Echo 独立设置，固定跟随夜航简报全局模型（`followGlobalModel: true`；12-31 起设置页不再提供 Echo 专属模型卡，独立模型选择仅保留历史数据读取与运行时 `resolveEchoCreds` 兼容），全局 `activeLlmConfigId` 不被 Echo 私自篡改。LLM 调用元数据 `listModelsWithCredentials` 与模型能力解析见 `electron/lib/echo/model-catalog.ts`。
- ASR Key 用 `safeStorage` 加密存库外 `~/.studyparlor/asr-key.enc`，设置页只回显掩码/状态，完整 Key 不进 `settings.json`。

### 设置中心现行双外壳结构（2026-12-30）

- **纯内容组件 `src/pages/Settings.tsx`**：只渲染 `settings-page` 内容区（`settingsSection` 驱动 `GeneralSettings` / `ProfileSettings` / `ExtensionSettings` / `EchoSettings` 与 `settings-error-display`），不再自带侧导、列表列、画作背景、「设置 · 仪器调校」标题或顶部面包屑/字号工具条，也不提供重置按钮（重置灯火数据仅在记事板底部临时测试区一处）。
- **共享目录 `src/components/settings/SettingsNav.tsx`**：导出 `SETTINGS_NAV_GROUPS` 与 `SettingsNav`（`variant="briefing" | "echo"`，菜单统一 `font-sans` + 思源黑体/雅黑显式字体栈、固定 15px、行高 36px（`h-9`）、字重 400/500，组标题 12px（独立项「卷宗」同为 15px/36px，尺寸由 D25 起跟随 Echo 侧导同步放大，早期 13px/30px 记录见 D23），不随 `--echo-font-scale` 缩放），全量分类两边一致：常规（`ai`/`appearance`/`library`）、卷宗（`profile`）、扩展（`terminology`/`paintings`/`agent`）、点亮灯火（`service`/`storage`）；选中态统一存于 `useStore.settingsSection`（`settingsTarget` 由 store 折算消费后清空）。
- **夜航简报侧外壳**：`App` 在 `page === 'settings' && settingsReturnTo !== 'echo'` 时继续挂载 `<Briefing />`，64px `BriefingIconDock` 与顶栏「夜航简报」、◧ `(18,6)` 位置保持不变，设置按钮高亮；`briefing-dir-col`（256px↔0px 收起/预展均生效）通过 portal 注入 `SettingsNav variant="briefing"`，右侧 `briefing-content-shell` 渲染 `<Settings />`；点击图标坞来源图标切源并 `goto('briefing')`。
- **Echo 侧外壳（侧导方案 A）**：`App` 继续挂载 `<Echo />`；左栏 `<aside>` 在 `isSettingsOpen` 时切换为顶部「‹ 返回灯火」（`settings-back-button` → `goto('echo')`）+ `SettingsNav variant="echo"`，底部 `echo-rail-controls` 保留高亮；右侧主区渲染 `<Settings />` 且不挂右侧资产区。

## 2. 产品原则、代码兼容与全局 IA（原 PRD 原样搬移）

产品定位、五条原则、代码级兼容契约（画作/换画/版式/语录/卷宗/设置）、分期路线、参考截图借鉴表与全局信息架构完整保留在 [`prd-product-and-compat.md`](./prd-product-and-compat.md)（含原 PRD 的 H1 引言与 §1–§5 原文；其中提及的存储旧路径以 `architecture/README.md` 为准）。视觉 Token 与原存储类型草案原样在 [`../../architecture/storage-and-types.md`](../../architecture/storage-and-types.md)（历史快照）。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D1 | 12-22 | **交付形态**：做成现有应用内的可运行功能，不另起独立软件；**做好后自己长期用** | 自用量级质量，少做一次性表演假流程 | 全局架构与排期 |
| D3 | 12-22 | **模型挑选（Q3）**：用户自己在设置页挑选模型 | 新增 Settings 一级项「点亮灯火」，复用 `llmConfigs` 下拉 + 模型 combobox，独立存储不动全局激活项 | Settings、LLM 客户端 |
| D7 | 12-22 | **UI 风格与流程**：同意推荐方案 C（外壳跟随主题、卡片区高对比克制层级），先看视觉稿再写 UI | 已产出暗色羊皮纸与浅色对比设计稿及 HTML 原型，待用户确认后动工 | UI 开发门禁 |
| D10 | 12-22 | **视觉方向修订（用户反馈旧版太乱，参考 Muse 清爽界面）**：改用 **Muse 式暖白极简对话 + 三层状态展示** | 顶部居中伙伴形象、助手纯文字流无气泡；第1层默认一行灰字状态，第2层点击展开无框人话步骤，第3层独立「运行详情」页看完整参数/JSON；去掉常驻右抽屉与胶囊标签堆叠；新原型 `mockups/muse-prototype.html` | Echo 全部页面视觉与交互 |
| D11 | 12-22 | **结构与兼容第 3 轮收敛（用户反馈）**：① 复用现有画作/版式切换/换画/字号/设置按钮与 `Quote` 语录；② 卷宗（画像、领域、侧写）通过 `withProfilePrompt` 与全局同源注入；③ 侧导改为 3 标签 `对话`/`素材`/`配置` + 常驻会话列表（主对话固定置顶，对话列表在下）；④ 「配置」标签合并「技能」与「上下文与提示词」两个子 Tab；⑤ **砍掉独立运行详情页**，只保留对话内两级展开轨迹；⑥ 录音交给**独立处理引擎**（后台队列、与对话解耦）并有专门「素材」页与**全局拖入即丢录音入口**，默认只入库不自动跑整理 | 参考代码核查：`SurfaceBackground` 在 newspaper 版式自动隐藏画作且 `StudyControlsGroup` 自动隐藏换画；原型 `mockups/integrated-v3-prototype.html` | Echo 信息架构、存储与视觉 |
| D12 | 12-23 | **V3 三细节拍板 + 第一期放权**：默认采用推荐 A——① 3 标签 `对话/素材/配置` + 主对话置顶会话列表；② 录音默认只入引擎转写与入库、不自动跑整理；③ 引擎收尾跑 1 次轻量摘要（失败降级为文件名+前两句）。**用户放权第一期实施** | 配置里保留可选自动整理开关（默认关）；轻量摘要超时 10s 不阻塞入库 | 录音引擎与交互默认行为 |
| D16 | 12-23 | **点亮灯火专属设置外壳与唯一入口（bugD）**：只保留 Echo 左下角「设置模型与语音识别」一个设置入口（移除右上齿轮与配置页卷宗跳转链接）；从 Echo 进设置不跳夜航简报来源栏、Echo 左侧侧导保持不变，右侧设置内容复用现有表单保持不变 | 恢复 `settingsReturnTo` 来源记录；App 在 Echo 来源设置期间保持 `<Echo>` 挂载，右侧嵌入 `<Settings embedded />`；侧导标签/会话与「‹ 返回」回到对应 Echo 视图 | Echo 设置入口、导航与全局设置外壳 |
| D19 | 12-23 | **Codex 式精简模型列表 + 思考强度三档调节（覆盖 D18 初版全型号展开菜单）**：模型列表只放 Kimi 主力 `K3.2 Flash` / `K3.1 Pro`、其他服务默认模型与「跟随全局」，不展开全部型号/别名/下线型号；思考强度滑杆用官方 `low / high / max` 三档（K3 系默认 high，`kimi-for-coding` 默认 max，K3.1/K3.2 禁止关闭思考，K2.7 Highspeed 与非 Kimi 模型禁用调档） | 用户对照 Codex 截图要求；官方依据 https://www.kimi.com/code/docs/kimi-code/models.html （`reasoning_effort` 规则、`effort-mapping` 映射表）；模型 ID 用官方裸 ID 避免错误别名兜底到无思考模型 | `src/lib/echo-model.ts`、模型菜单、`echo-llm.ts` 请求体 |
| D20 | 12-24 | **全量 API 可调用模型 + `/models` 元数据自动解析各模型思考档位（用户明确修正 D19 的精简列表与禁用非 Kimi 档位）**：用户填 Kimi API 后程序自动拉 `/models` 全量模型进列表，并直接解析 API 自带 `think_efforts` / `reasoning.effort` 与 DeepSeek `effort.supported_levels` 元数据得出每模型档位和默认档（映射规则预置 `medium→high`、`xhigh→max`、过滤 `off`；无元数据时用静态表兜底）；菜单删除「跟随全局模型」，设置页勾选文案改为「使用夜航简报的全局模型」 | 实测两个已配置 API 的 `/models` 均直接返回每模型档位元数据，无需 Agent；用户在 main 上直接改授权 | `src/lib/echo-model-capabilities.ts`、`electron/lib/echo/model-catalog.ts`、`EchoModelMenu.tsx`、`echo-llm.ts` |
| D21 | 12-29 | **撤下「录音」顶 tab、左栏改 Codex 轻菜单（覆盖 D11 ③ 的素材标签入口，D16 入口不变）**：主人 12-29 拍板撤掉 Echo 侧导顶部「录音」色块 tab（`echo-tab-materials`），原 D11 的素材标签页入口暂由左栏主菜单「导入录音」（直接导入音频并在导入项下方临时进度区显示「去聊聊 ›」，不跳页）与菜单行「配置」（保留 `echo-tab-config` 测试标识）取代；D16 左下角模型/语音设置入口（`echo-bottom-settings-btn` → 服务设置）与内嵌设置外壳保持不变 | 主人 12-29 界面精简拍板；`EchoMaterialsPanel` 组件与存储保留未删，`materials` tab 值保留兼容兜底 | `src/pages/Echo.tsx`、`EchoTeamSidebar.tsx`、`src/store/echo.ts` |
| D22 | 12-30 | **两侧设置共用全量内容 + 各自原生外壳（替代 D16 中 Echo 设置时保留普通侧导与阉割分类的做法；D16 左下「模型与语音」设置入口 `echo-bottom-settings-btn` 保留）**：① 主人拍板 Echo 设置侧导用方案 A——设置时左栏切为「‹ 返回灯火」（`settings-back-button`）+ 全量设置目录（顶部保留 `settings-back-button` 返回原 Echo 视图），底部设置入口继续高亮；② 夜航简报侧进设置不再由 `App` 用 `<Settings />` 整页替换 `<Briefing />`，而是保留 64px `BriefingIconDock` 与 ◧ `(18,6)` 顶栏外壳、设置按钮高亮，第二栏目录列（256px↔0px `◧` 开关与悬停预展继续生效）放共享 `SettingsNav`，右侧渲染 `<Settings />`；③ 两侧共用同一份全量 `Settings` 纯内容组件（去掉 `embedded` 旧壳、旧 `BriefingSourceSidebar`/`BriefingListColumn` 设置壳与「设置 · 仪器调校」标题）与同一个 `SettingsNav` 目录组件，选中项统一存 `useStore.settingsSection`，分类不再阉割（常规三项 + 卷宗 + 扩展三项 + 点亮灯火两项）；④ 设置主区不放面包屑与重复字号条，不放重置测试卡（重置灯火数据仍只在记事板底部临时区一处） | 主人 12-30 点选原型后明确拍板；修复 EchoSettings 在非 embedded 学术外壳下误出白卡（`isDark` 由 `Settings` 内容容器 `.echo-embedded-settings` 承载，外层宽度统一 `max-w-none` 交给 `Settings` 1040px 容器约束）；`BriefingSourceSidebar.tsx` 与 `BriefingListColumn.tsx` 文件保留供 Study/简报自身使用 | `src/App.tsx`、`src/pages/Briefing.tsx`、`src/pages/Echo.tsx`、`src/pages/Settings.tsx`、`src/components/BriefingIconDock.tsx`、`src/components/settings/SettingsNav.tsx`、`src/components/settings/EchoSettings.tsx`、`src/store/index.ts`、`src/store/echo.ts` |
| D23 | 12-30 | **侧导与共享设置目录统一无衬线固定 13px（修字体崩坏）**：`EchoTeamSidebar` 菜单/成员按钮与 `SettingsNav` 全部按钮显式 `font-sans` + `"Source Han Sans SC", "Microsoft YaHei", system-ui` 字体栈（`tailwind` `fontFamily.sans` 同步补雅黑），菜单固定 13px（去掉 `calc(13px * var(--echo-font-scale))`），图标 16px，组标题 11px，普通行 400、选中/导入录音 500；表单卡片内部排版不动 | 全局 `<body class="... font-serif">` 继承导致宋体菜单，且字号乘 scale 后与 15px 图标失调；已用无头 Chromium 真实组件截图核对深浅两版与两侧设置 | `tailwind.config.ts`、`Echo.tsx`、`EchoTeamSidebar.tsx`、`SettingsNav.tsx` |
| D24 | 12-30 | **设置表单内容区整体强制无衬线 + Echo 设置页不挂右栏浮动开关（续 D23 返修）**：`Settings` 根 `settings-page` 加 `font-sans` 与思源黑体/雅黑显式 `fontFamily`，`ProfileSettings` 残留 3 处 `font-serif` 改 `font-sans`，`--settings-ui-scale` 不变；`Echo.tsx` 固定坐标右栏开关 `echo-side-panel-toggle` 仅在 `!isSettingsOpen` 挂载，返回 chat/config 恢复 | 上一轮只给侧导加 font-sans 导致表单标题/标签/select/input 继承 `<body>` 宋体粗体，与无衬线原型反差刺眼；Echo 设置页无右栏资产区，浮动开关压模型卡片边角且点击无效 | `src/pages/Settings.tsx`、`ProfileSettings.tsx`、`Echo.tsx` |
| D25（已锁定） | 12-30 | **SettingsNav 跟随 Echo 侧导同步放大至 15px/36px**：子项与独立项「卷宗」固定 15px `font-sans` + 无衬线字体栈、`h-9`（36px）行高，组标题按钮 12px `font-normal`；Echo 设置态「‹ 返回灯火」同步 15px（34px 行高） | 承接侧导 D41 全屏 15px 拍板，两侧设置目录字号与主菜单一致（部分更新 D23 中 13px/30px 尺寸约定，D23 无衬线结论保留） | `SettingsNav.tsx`、`Echo.tsx` |
| D26（部分覆盖 D3、D16 标签文案） | 12-31 | **「模型与语音识别」改名「语音识别」并删除「点亮灯火模型」卡**：`SettingsNav` service 项 label 改「语音识别」（key `'service'`、testid 不变），Echo 左下按钮 `title="设置（语音识别）"`、401 错误文案改「设置 → 语音识别」；`EchoSettings` 删 `echo-model-card`（含 `echo-model-save-btn`/`echo-follow-global`），模型固定跟随全局，旧配置 `followGlobalModel !== true` 在加载时自动 `echoSettingsSave({ followGlobalModel: true, llmConfigId: null, model: null })` 归一；「语音识别」卡百炼说明压缩为一行计费/能力提示（详情并入高级说明），`echo-asr-vocabulary-id` 与 `echo-asr-context-text` 移入 `echo-dashscope-advanced` 折叠区，底部按钮组（`测试连接`/`保存`，`shrink-0 whitespace-nowrap`）与 `echo-asr-status` 分行不重叠、删「保存语音识别设置（不影响模型选择）」冗余行；百炼 API Key 申请弹窗头部改 `items-start justify-between gap-4` + `min-w-0 flex-1` 块级 h3/p 与 `关闭` 单行按钮 | 记事板 `nmyadldoml2mh` 老板反馈「忒乱了……语音识别就好，这个模型块不要也罢」并附截图指出标题/副标题重叠、关闭按钮竖排与底部文案挤压；`EchoSettings` 不再调用 `echoLlmOptions` | `SettingsNav.tsx`、`EchoSettings.tsx`、`Echo.tsx`、`ingest-error.ts` |
