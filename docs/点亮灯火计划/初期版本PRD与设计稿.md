---
status: current
verified: 2026-12-25
---

## 0. 对话页现行界面基线（2026-12-25 · D26，覆盖下文第一期旧冲突描述）

> 本节是 Agent Team 对话页（主群聊与成员私聊）的**现行设计基准**。下文第一期基线中与本节冲突的描述（顶部 `‹ 封面` 工具行、固定画框悬挂、助手纯平铺无气泡、白底大卡委派、对话流底部 Todo 面板、群聊/私聊多行子页签、大弹窗预览产物/记忆）一律以本节为准，不得回退。

1. **画作透出与防覆盖**：学术版必须复用共享组件 `AcademicStageBackdrop`（与夜航简报同一层 `SurfaceBackground` + 唯一暗化层 `bg-[#0c0806]/[0.72]`）。对话主区 `echo-main-sheet` 背景透明、`backdrop-filter: none`，禁止再加 `.55` 全屏黑罩、80% 主底板或 `blur(16px)`。切报纸版隐藏画作并走纯暖纸底。
2. **无白线、无多余行**：移除 Echo 顶部 `‹ 封面` 与工具横条、左栏右边线、聊天标题/子页签/输入框上方白色横线。顶部返回封面只允许左下角轻量「封面」图标。Echo 左下不常驻「画框」开关，画作框改入右侧「今日展品」标签按需查看。换画与 A−/A+ 收进顶栏 Hover 胶囊（平时隐藏、不占行高、不与头像簇重叠）。
3. **单行 52px 顶栏与成员簇**：群聊标题 + 成员数；右上角为 Hover 工具、叠放成员头像簇（点击开浮层看状态/专长，私聊、编辑/设置成员、新增成员）以及**仅在侧栏收起时显示**的侧栏图标开关。去掉「主助理掌管」重复胶囊、长串 `不 @ …` 说明、`设置主助理` 白胶囊按钮。主助理小标签用「掌管」，不得与名字「主助理」重复。
4. **群聊消息用气泡分隔**：助手回复用暖暗半透明磨砂气泡（报纸版为暖白气泡）配小头像与名字，正文支持 Markdown 与 `@` 高亮，工具轨迹/审批卡按时间顺序排在对应气泡间；用户消息用右对齐暖陶小气泡。委派在对话流里只显示一行轻量胶囊（含 `@成员名` 与状态），点击在右侧打开「工作记录」标签展示任务、`childTurn` 工具轨迹、完整结果和相关产物。空群聊只显示极简两行文字引导，不放白底欢迎卡。
5. **右侧侧栏不是“资产工具”，而是页面杂项的统一容器**：不叫「资产」，没有带「资产」文字的文字按钮。固定首页标签为「概览」（不可关），另有浏览器式标签：打开已开项去重激活、当前在「新标签页」时在原标签内替换打开、`＋` 紧跟最后一个标签打开新标签页（搜索产物/记忆/工作记录/工具页）、`×` 关闭回相邻标签；标签页集合按聊天目标（主群聊/各成员）独立隔离。
6. **标签栏与侧栏开关位置（Codex 参考）**：左侧聊天顶栏与右侧标签栏同为 **52px 同高、中心线齐平**。侧栏展开时，唯一的侧栏图标开关位于**标签栏最右端**；「＋」紧跟标签，不在最右端。侧栏收起后，该图标开关回到聊天顶栏头像簇右侧。
7. **收进侧栏的现有杂项（全部走真实能力，不画假按钮）**：任务清单（读取 `privateThreads` 中的 `plan`）、协作与工作记录/委派详情与 `ToolTraceSummary`、产物（`echoTeamReadFile` 标签内渲染 Markdown）、记忆（`MEMORY.md` 与主题文件）、录音与引用（查看逐字稿、一键挂载）、工作区/产物/记忆目录打开（`echoTeamOpenDir`）、成员与主助理设置（侧栏内联表单 `upsertAgent`，保存不切走当前聊天目标；高级配置仍可进原弹窗）、本机 Codex/Claude/DSH/Pi 历史检索与只读预览、引用到输入框（`echoLocalSearch`/`Preview`/`insertQuotedReference`）、今日展品、Codex harness 运行状态与重新检测、模型与语音配置入口。左栏原「本机历史会话搜索」大按钮与常驻 harness 状态行移除。
8. **双版式同步**：结构在学术版与报纸版一致，仅配色与画作层不同。回归门禁由 `tests/echo-side-tabs.test.ts` 与 `tests/echo-room-redesign.test.tsx` 锁死透画主区透明、无顶部返回/画框开关、开关位置切换、标签去重/替换/隔离与真实 IPC 调用。

---


# 点亮灯火 · 第一期 PRD（基础闭环）与界面基准规范

> 文档状态：`current`（第一期已实现并合并 main，经单测、Electron E2E、真机 computer-use 17 项点测与真实 Kimi API 探针验证；代码提交 `1239841`）。
> 决策定稿：1A（3 标签 对话/素材/配置 + 主对话置顶）、2A（默认只入引擎转写不自动跑整理）、3A（收尾 1 次轻量摘要可降级）；另按用户补充加入火山双模式 ASR、`.catalog.json` 现成摘要复用、问题澄清卡、会话管理与原生工具折叠轨迹。
> 进度与后续单页精修跟踪见 `docs/点亮灯火计划/项目总控.md`。

---

## 1. 定位与五条不可妥协原则

在封面页激活「点亮灯火」按钮，进入一个有「学者夜话」画风底蕴、交互节奏接近成熟个人 Agent 产品的独立工作台。

1. **不乱涂抹（本轮最高视觉纪律）**：所有组件形态必须能映射到 §4 真实截图里的成熟模式（Codex 的工具行/Composer/Add 菜单、Muse 的状态伴随/Ideas 列表/Connectors 分组列表）；禁止自创胶囊标签墙、卡片套卡片、默认摊开 JSON。
2. **目录硬隔离**：只在 `<学习库>/点亮灯火/` 内写文件，绝不回写 `notes/`、`writing/`、`books/`、`苏格拉底对话/` 等原有目录。
3. **卷宗同源**：全局「设置 → 卷宗」里的姓名、侧写（`profile_text`）、领域（`preferred_topics`）通过现有 `withProfilePrompt` 自动注入 Echo，只维护一份。
4. **画作/版式/语录/控制按钮原位兼容**：复用现有组件与 `briefingTheme` 显隐规则。
5. **录音是独立素材，后台引擎异步处理**：转写与对话生命周期解耦；默认只入库，用户主动点选才触发对话。

---

## 2. 代码级兼容契约（已核查源码）

| 资产 | 现有实现位置 | 第一期复用方式 |
| --- | --- | --- |
| 画作背景与换画 | `SurfaceBackground.tsx`（`surface` 支持 `'study'`）、`SwapPaintingButton`（`surface: 'home'\|'study'`） | 直接挂 `<SurfaceBackground surface="study" />`（共享学习画作槽位，0 类型扩展）；学术版式下内容区铺 `rgba(250,248,244,0.90)` 暖白磨砂层让画作柔和透出，文字清晰 |
| 版式切换、字号与右上控制钮 | `StudyControlsGroup.tsx`（`surface="study" fontMode="writing"` 渲染换画+字号 `−/+`）、`BriefingThemeToggle.tsx` | 右上角原样并排组合 `<StudyControlsGroup surface="study" fontMode="writing" />` + `<BriefingThemeToggle />` + 同尺寸设置按钮（`goto('settings')`）。**报纸版式下 `SurfaceBackground` 与换画按钮按现有代码自动隐藏**，界面自动变纯暖白纸面 |
| 文学语录 | `<Quote surface="briefing" />`（`quote-band` 居中上下细线样式） | 复用在「主对话空状态」下方和「素材库空列表」底部；对话开始后自动收起不占位 |
| 设置模型与卷宗 | `Settings.tsx` B 布局（`常规` / `卷宗` / `扩展`）、`ProfileSettings.tsx`、`.profile.json` | 全局设置左列新增一级项「点亮灯火」（子项 `模型与语音识别`、`存储与目录`）；卷宗不重复造表单，只放跳转链接 |
| 卷宗提示词注入 | `electron/lib/profile-prompt.ts` `withProfilePrompt` + `library-data.ts` `loadProfile` | Echo 的 `echo-llm.ts` 在组装 system 消息时**直接复用同一纯函数逻辑**（把对 `Message[]` 的依赖解耦为只含 `role/content` 的通用结构），自动拼入 `# 学习者卷宗`。教学专用的 `difficulty` / `lastUsed.temperature` 不强套给整理任务 |

---

## 3. 分期迭代路线（第一期打通，之后逐页精修）

> 原则：每一期只聚焦一个面，改完给用户在运行中的主工作区看实机效果并过截图对照单，确认后再进下一期；绝不一次把所有页面搅在一起大改。

| 期次 | 聚焦目标 | 包含范围 | 交付与验收 |
| --- | --- | --- | --- |
| **第一期（本期）** | **把基础交互闭环跑通**，三页达到「成熟基准版」 | 点亮灯火入口与 3 标签骨架；画作/版式/语录/控制钮/卷宗兼容；独立录音引擎与基础素材页；原生工具 loop 与 Codex 式折叠展开轨迹对话页；配置页技能与上下文两个子 Tab 基础管理；全局设置页模型与 ASR 入口 | 在 `codex/echo-poc` worktree 用 TDD 开发；定向 vitest + `electron-vite build` + `docs:check` 全绿；合并需用户同意并在运行实例中验证。视觉严格按 §6–§8 基准规范实现 |
| **第二期** | **单攻对话页精修** | 对照 §4 Muse/Codex 原图精修消息流节奏、顶部伴随头像与实时状态文案、工具行自动分组折叠与展开动效、composer 内嵌底栏与 `+` 菜单细节、引用浮层、画作透底与字号版式微调 | 逐项过 §11.2 对话页视觉核对表 + 实机截图对比 |
| **第三期** | **单攻素材页精修** | 对照成熟 Dropzone 与列表模式打磨多文件拖拽悬停态、队列并发与批量取消/重试、逐句转写阅读搜索定位、材料卡摘要与标签交互 | 逐项过 §11.2 素材页核对表 + 真实音频实测 |
| **第四期** | **单攻配置页精修** | 对照 Connectors 分组列表精修技能编辑/预览/试运行体验、卷宗与上下文分组展示、工具 Schema 与启用状态细节 | 逐项过 §11.2 配置页核对表 |
| **第五期（交付前）** | 自用品验与笔试包装 | 评测集、稳定性收尾、架构与 Agent 设计说明文档 | 截止 2027-01-04 前完成 |

---

## 4. 真实参考截图库与逐项借鉴结论（本轮实机/官方采集）

所有参考原图归档在 `docs/点亮灯火计划/ref-screenshots/`。来源说明：
- **Muse（Meta 个人 AI Agent）**：苹果 App Store 官方应用页（`Muse from Meta`，`id6760173601`）官方 8 张宣传原图（高清 1200px 下载）。官网 `muse.ai` 在当前网络环境直连超时，App Store 官方图来自 Meta 官方团队提交，界面真实可信。
- **Codex 桌面端（OpenAI）**：2026-12-23 凌晨通过 Windows `PrintWindow` 在本机无损截取（并在用户授权下只读点击 `+` 菜单按 Esc 关闭观察）。截图里出现的会话内容为本项目自身会话。

### 4.1 一个重要的认知修正（诚实记录）
- 我上一版按文字描述画成「助手纯文本无气泡」，但**真实 Muse App 里助手消息也是浅灰圆角大气泡**（左灰右淡蓝气泡），它靠的是**顶部居中的 IP 形象 + 下方一行实时状态文字 + 极简输入条**来营造 IM 感（见下图 ①③）。
- 而 **Codex 桌面端**才是「用户右浅灰气泡 + 助手无框纯文字流 + 工具行单行折叠」。
- **结论**：我们是 **桌面宽屏 Electron**，第一期采用 **Codex 桌面端的无框正文流与工具行形态**（更适合宽屏阅读和画作磨砂底），融合 **Muse 的顶部居中伙伴形象与伴随状态行**。这不是自创混搭，而是两个已验证产品各自最适配桌面宽屏的部分。

### 4.2 Muse 官方原图与借鉴点

#### ① Muse 对话主界面（`muse-01-chat-bubbles.jpg`）
![Muse 官方对话](ref-screenshots/muse-01-chat-bubbles.jpg)
- 借鉴：顶部居中 IP 形象（放在白色圆角小底座里）+ 粗体名字；底部极简输入条（左 `+`、中 placeholder `Message`、右麦克风小图标，**白底大胶囊圆角、无外框杂件**）；右侧用户气泡浅淡彩、圆角 ~24px。

#### ③ Muse 伴随状态与工具卡（`muse-03-status-tool-card.jpg`）——**状态透出核心参考**
![Muse 状态与工具卡](ref-screenshots/muse-03-status-tool-card.jpg)
- 借鉴（三层状态的第 1/2 层原型）：名字下方一行灰字 **`Booking reservation...`** 就是实时活动状态，**不放转圈大图标、不放进度框**；下方 `Browser` 卡片是**一个单一圆角灰底容器**：小图标 + 粗体标题 + 灰字状态行（`Selecting seats...`）+ 内容预览 + 底部整宽浅灰按钮 `Open browser`——**一个容器搞定所有信息，绝不套三层框**。

#### ⑤ Muse Ideas 列表（`muse-05-ideas-list.jpg`）——**素材列表与空状态建议的核心参考**
![Muse Ideas 列表](ref-screenshots/muse-05-ideas-list.jpg)
- 借鉴：**完全没有卡片框和边框**！每组就是一行行「左侧小图标 + 粗体标题 + 2~3 行浅灰说明」，**行间只用 1px 极细分割线**。我们的素材列表和主对话空状态的建议问题直接照抄这个结构（比一排排白框卡片干净得多）。

#### ⑦ Muse Goals 分组与折叠（`muse-07-goals-groups.jpg`）
![Muse Goals 分组](ref-screenshots/muse-07-goals-groups.jpg)
- 借鉴：分组小标题用「小圆点 + 文字」（如 `● 正在处理` / `● 已就绪`）；条目左侧方框/图标 + 主行 + 副行 + 右侧 chevron `>`；底部 **`⠿ Show 2 more`** 的轻量文字展开行——用于素材列表/对话列表过长时的折叠。

#### ④ Muse Connectors 分组列表（`muse-04-connectors-list.jpg`）——**配置页开关列表的核心参考**
![Muse Connectors 分组列表](ref-screenshots/muse-04-connectors-list.jpg)
- 借鉴：**一个分组外面一个白色圆角大容器**，容器内部每行是「小图标 + 名称 + 右侧操作（开关或 `>`）」，行间用内缩细线分隔；组与组之间留 24px 空白并配一个浅灰小标题（`允许检索的夜航简报` / `工具开关` / `系统提示词`）。彻底替代之前零散排列的大卡片。

#### ②⑥⑧ 其他参考（备用，不进第一期主干）
- `muse-02-approval-card.jpg`（Deny/Allow 确认卡）：留作未来写操作人工确认参考。
- `muse-06-business-report.jpg` / `muse-08-finance-card.jpg`（生成文档卡与富媒体卡）：留作后期 `drafts/` 草稿卡片展示参考。

### 4.3 Codex 桌面端实机截图与借鉴点

#### ⑨ Codex 多工具对话流（`codex-01-chat-trace-lines.png`）——**工具调用行与 Composer 核心参考**
![Codex 实机工具行](ref-screenshots/codex-01-chat-trace-lines.png)
- 实机观察到的形态：
  - 每个工具调用只是一行 **`22×22px` 浅灰圆角小方块图标（终端/工具小图标）+ 一行浅灰文字**（如 `Ran command in 6s` / 运行中 `Running command for 2s`），**没有外框、没有底色卡、没有彩色状态胶囊**。
  - 连续多个工具会自动**合并成一行汇总行**：`Ran 2 commands, searched the web`（点击可展开查看明细）。
  - 工具行之间自然穿插助手正文的解释段落；内联代码/文件路径用淡灰圆角小字块。
  - 底部 Composer 是一个**大圆角白框（约 14–16px 圆角、1px 浅边框、轻阴影）**，上方是输入区（placeholder `Work with Codex`），**控制按钮全部收进白框底部的一行内**：左侧 `+` 小图标，旁边是浅灰文字项（如 `Full access` 带一个小圆点），右侧是模型名称文字（如 `K3.2 Flash High`）+ 黑色圆发送钮（运行中变黑圆停止方块 `■`）。

#### ⑩ Codex Composer 的 `+` 菜单（`codex-02-composer-plus-menu.png`）——**我们的 `+` 菜单直接照这个画**
![Codex Add 菜单](ref-screenshots/codex-02-composer-plus-menu.png)
- 实机观察到的形态：从 `+` 上方弹出的**白底圆角大浮层（宽度≈输入框宽、细边框、柔阴影）**：
  - 顶部左对齐 12px 浅灰小标题（如 `Add` / `添加`）。
  - 列表行：左侧小线性图标（约 16px，部分可有淡色小方块底）+ **动作名称** + 后面紧跟浅灰小字说明（同一行，如 `Plan mode  Turn plan mode on`）；右侧可放快捷键提示小灰块（如 `Ctrl+U`）。
  - 当前高亮行整行浅灰圆角背景（无蓝底白字）；分组用顶部浅灰小标题分隔；支持键盘上下选择、Esc 关闭。

#### ⑪ Codex 整体摘要折叠（`codex-03-worked-summary.png`）
![Codex Worked 折叠行](ref-screenshots/codex-03-worked-summary.png)
- 实机观察：一轮完成后所有工具过程可整体收敛成一行 **`Worked for 16秒 ›`** 浅灰文字，右侧小箭头表示可展开。这就是「对话内只支持展开轨迹、不需要独立详情页」的成熟范本。

---
## 5. 第一期信息架构与全局设置集成

### 5.1 Echo 工作台骨架
- 入口：`src/pages/Cover.tsx:49` 按钮激活 `onClick={() => goto('echo')}`；`Page` 联合类型（`src/store/index.ts:65`）新增 `'echo'`；挂载懒加载页面 `src/pages/Echo.tsx`（遵循项目懒加载与 `optimizeDeps` 现有约定，避免冷启动闪屏）。
- 布局：`SurfaceBackground surface="study"` 铺底 → 上方覆盖 Echo 容器（`relative z-[5] flex h-full`）。学术版式内容层用暖白半透明磨砂（`bg-[#faf8f4]/90 backdrop-blur-[3px]` 或等效 tailwind 类，确保与项目 tailwind 配置兼容）；报纸版式纯 `#f7f4ee`。
- **左栏（固定 232px）**：
  - 品牌行：7px 赤陶小圆点 + `点亮灯火`（15px 粗体）。
  - 上方 **3 个文字标签页**：`对话` / `素材` / `配置`（激活项白底半透明圆角块，无彩色边框、无数字角标）。
  - 下方**常驻会话区**（三个标签下都显示）：
    - 浅灰小标题 `主对话` → 固定一项 `● 和 Echo 聊聊`（当前主会话高亮白底圆角；任何标签页下点击都切回对话视图并选中主会话）。
    - 浅灰小标题 `对话列表` → 历史与专题会话行（纯文字、超出省略，hover 显示 `···` 小菜单重命名/删除，激活项白底圆角；列表超过 6 条在底部显示轻量文字 `显示更多 (N)`，照抄 Muse `Show N more` 模式）。
  - 底部一行浅灰小字：`模型与语音识别` | `去设置`（均 `goto('settings')`，其中「模型与语音识别」通过一次性 store 字段让 Settings 打开后直接选中「点亮灯火 → 模型与语音识别」）。
- **顶栏（56px）**：左 `‹ 封面` 浅灰小字；右侧**原样摆放** `<StudyControlsGroup surface="study" fontMode="writing" />` + `<BriefingThemeToggle />` + 设置圆钮（不额外加模型 pill、工具数量徽章）。
- 全局设置集成（完全贴合 `src/pages/Settings.tsx` B 布局）：
  - `Primary` 加 `'echo'`，`PRIMARY_SECTIONS` 末尾加 `{ id: 'echo', label: '点亮灯火' }`，子项 `模型与语音识别`、`存储与目录`；新建独立 `src/components/settings/EchoSettings.tsx` 渲染，现有 settings 测试 testid 全部不变。
  - `模型与语音识别` 两张卡：
    - 模型卡：下拉复用 `llmConfigs`（显示 `llmConfigLabel`）+ 手搓 combobox 选模型（**禁 `<datalist>`**）+「跟随全局激活配置」勾选（默认勾选，当前为 `kimi-k3.1-pro`）；存到 `点亮灯火/settings.json`（`llmConfigId`、`model`），运行时按该配置查 `apiKey/baseUrl`，**绝不调 `llmConfig:setActive`**。卡片上提供「测试当前模型工具调用」小按钮（调用 `echo:health-check` 的模型探针部分，显示真实结果或 402/401 错误原因）。
    - ASR 卡：供应商下拉（`OpenAI 兼容接口` 默认，预设快捷填入「硅基流动」「Groq」；`火山引擎` 选项标注预留）+ `baseUrl`、`model`、`apiKey`（密码框+显示/隐藏、placeholder「已配置，输入新 key 可覆盖」）+「测试连接」按钮（发送一段 ~2 秒预置 wav 样本或真实接口探测，如实显示成功/错误信息）。Key 用 `safeStorage` 加密存 `~/.studyparlor/asr-key.enc`（参考 `electron/lib/credentials.ts`），IPC 只回传 `configured` 与非敏感参数，不回传明文 Key。
  - `存储与目录` 卡：展示 `<学习库>/点亮灯火/` 完整路径、「在文件夹中打开」（`shell.openPath`）、「创建/修复目录」、文件计数与占用统计、红线提示（只写本目录，不改学习库其他目录）。

---

## 6. 第一期「对话页」规格（照抄 Codex + Muse 顶部伴随）

### 6.1 顶栏下方伴随区（参考 Muse `muse-03`）
- 居中放 **40px 圆形伙伴形象**（柔和赤陶/暖橘色小圆脸或简单几何圆润造型，克制干净，后期可换插画）放在**白色圆角胶囊小底座**里，下面 13px 粗体 `Echo`。
- 名字下方一行 **12px 浅灰实时状态文字**（参照 `Booking reservation...`）：
  - 空闲时：极淡小字（如 `准备好了` 或不显示）；
  - 调用工具时：实时显示当前阶段人话（如 `正在读取咖啡馆录音…` / `正在检索你的学习笔记…`）；
  - 完成后：回到静态，不做常驻绿色「在线」胶囊。
- 来源原文浮层：**不设常驻右栏**。点击回答下方的浅灰文字来源链接（如 `录音 04:12 原话`）时，从右侧滑出宽 320px 的白色临时浮层展示高亮原句与文件来源，点遮罩或 Esc 关闭。

### 6.2 空状态（主对话未开始或新会话时）
- 居中一句简短问候（如 `有什么想一起整理的？`）。
- 下方用 **Muse `Ideas` 列表结构**（`muse-05`：无外框、左侧小图标 + 粗体短标题 + 1–2 行浅灰说明、行间 1px 细线）给 3 个可直接点击发送的建议条目：
  1. 「整理一段今天的录音」— 帮你分清结论、待办和灵感（点击触发素材选择提示）
  2. 「找找我提过的某本书或观点」— 跨录音原文和你的学习库一起找（点击预填示例问题或直接发送演示提问）
  3. 「把这周的碎片串成一页回顾」— 汇总本周聊到的事（点击预填/发送周报模板指令）
- 建议列表下方放 `<Quote surface="briefing" />`（开始对话后这两块自动收起消失）。

### 6.3 消息流与工具轨迹（严格照 Codex `muse-v2` 取消、改按 `codex-01` 形态）
- 容器：居中 `max-width: 680px`（宽屏两侧留白），正文字号随全局字号（基准 14px，行高 1.75）。
- 用户消息：靠右浅暖灰 `#efede8` 圆角气泡（18px 圆角、padding 10×16、max-width 78%、无边框）。
- 助手回复：**无框纯文字流**（不带头像圆圈、不套大气泡），Markdown 正文；**文字段与工具行自然交错**（模型前言 → 工具行 → 阶段说明 → 后续工具行 → 最终回答）。
- **工具行（Codex 同款单行模式）**：
  - 每行高度约 28px，左侧 **`20×20px` 浅灰圆角方块里放一个极简小图标**（如文档/放大镜/存储图标，统一浅灰单色），右侧一行 **12.5px 浅灰文字**：
    - 运行中：`正在读取录音转写…`（文字前不放彩色旋转圈，可放一个柔和呼吸点）
    - 成功：`读取了录音转写 · 找到 2 段原话` 或汇总行 `查阅了 2 处资料` + 右侧浅灰小 `›`/`⌄`
    - 失败：`读取录音失败`（酒红浅字 `#b04a3a`，不带红底徽章）
  - **自动合并汇总（Codex `Ran 2 commands, searched the web` 模式）**：同一轮连续 ≥2 个已完成的工具调用默认折叠成**一行汇总**（如 `查阅了录音和学习库，共 2 步`）。模型前言文字或最终回答可插入在组之间，不强行把文字挤到最后。
- **展开轨迹（点击汇总行/状态行原地展开，支持两级）**：
  - 点第 1 行 → 展开步骤列表：缩进 24px、左侧 1px 极淡竖线，每行 `✓ 工具中文名 · 一句人话结果`（12.5px），右侧一个极淡小字 `参数`（或点击整行展开第 2 层）。
  - 点某一步「参数/详情」→ 在该步下方就地出现一个浅灰底（`#f3f1ec`）圆角 8px 的 mono 文本块（12px，max-height 180px 内部滚动），显示格式化入参 JSON 与返回文本（截断后文本，附字符数说明）；再点收起。**全程无独立运行详情页、默认原始 JSON 不可见**。
- 流式控制：运行中底部发送钮变成黑色圆停止方块 `■`，点击调 `echo:stop-turn`；中止后为未应答 tool_call_id 补齐「已中止」tool 消息落盘，保证下轮正常对话。

### 6.4 Composer 与 `+` 菜单（严格照 Codex `codex-01` / `codex-02`）
- **外层容器**：居中宽 `640px`（与对话列对齐）、白底 `rgba(255,255,255,0.96)`、`16px` 圆角、1px `rgba(0,0,0,0.1)` 边框、轻阴影；内部上方是输入框（Enter 发送、Shift+Enter 换行、placeholder `和 Echo 聊聊…`），**底部内嵌一行控制栏**：
  - 左侧：`+` 图标按钮（打开下方菜单）+ 若已挂载素材，显示一个浅灰文字挂载标签（如 `📎 咖啡馆录音 ×` 纯文字无边框，点击 × 移除）或一行极淡的「已挂素材：xxx」。
  - 右侧：当前模型文字标签（如 `kimi-k3.1-pro`，只读浅灰小字，点击跳全局设置「点亮灯火」换模型，不做第二套模型下拉）+ 黑色圆发送钮 `↑`（运行中变 `■`）。
- **`+` 菜单（照 Codex `Add` 弹层）**：从 `+` 上方弹出的白底圆角浮层（宽与输入框内宽相近 ~580px，细边框、柔阴影，带 `role="menu"`）：
  - 顶部 12px 浅灰标题：`添加`。
  - 行式菜单项（图标 + 名称 + 浅灰同行小字说明）：
    1. `从素材库选` — `挂载已经转好的录音`（点击展开一个行式二级浮层列出最近素材，或弹出简洁选择列表）
    2. `上传音频文件` — `mp3 / m4a / wav，走录音引擎转写`（快捷键提示 `Ctrl+U` 可选）
    3. `录一段完整的` — `用麦克风录一整段再提交`
    4. `粘贴转写文本` — `没有音频文件时直接贴文字`
    5. `载入示例录音` — `无需 Key 也能体验的示例转写包`
  - 行为：hover/键盘上下选中行显示整行浅灰高亮；Esc 或点击外部关闭；上传新录音时弹出轻提示「已加入素材引擎，可在「素材」页看进度」，**转写完成后提示「挂载到当前对话」按钮**，不擅自把未问内容塞进对话。

---

## 7. 第一期「素材页」与独立录音引擎规格

### 7.1 独立录音引擎（`electron/lib/echo/ingest/`）
- 主进程内**串行任务队列**（`concurrency = 1`，同一时刻只跑一段 ASR，其余标 `queued` 排队），与 Agent Loop 完全独立。支持进程重启后对 `queued`/`transcribing` 中断任务标为可重试状态（不静默丢任务）。
- 处理管线（每步更新状态并广播 `echo:materials-progress`）：
  1. `queued`：音频字节/文件复制到 `<学习库>/点亮灯火/audio/<materialId>.<ext>`，校验扩展名与大小（>60MB 友好拒绝并提示先切分）。
  2. `transcoding`：ffmpeg 转 `16kHz` 单声道 `64kbps mp3`（`ffmpeg` 路径优先 `PATH`，回退常见 WinGet 安装路径；检测不到给清晰安装提示）。
  3. `transcribing`：调用 `AsrProvider`：
     - `openai-compatible`：multipart POST `${baseUrl}/audio/transcriptions`（Bearer 加密读取的 Key，`model`、文件 blob，`response_format: 'verbose_json'`；若 400 或返回无 `segments` 则自动改用普通 `json` 重试一次或降级整段切句并标 `estimatedTimestamps: true`）。支持超时（最长 180s）与取消。
     - `fixture`：读取内置两份示例转写（47 分钟混杂会议 / 22 分钟咖啡馆聊书，带真实时间戳 segments），标明 `provider: 'fixture'`。
  4. 落盘：写 `transcripts/<materialId>.json`（含 `segments` 与未删改 `rawText`）和可读的 `transcripts/<materialId>.md`（`[HH:MM:SS - HH:MM:SS] 文本`）。轻清洗只剔除纯 `[音乐]`/`[掌声]`/连续 3 次以上完全相同的单字幻听重复行。
  5. `summarizing`（D12-3A）：用 Echo 当前选定模型发 **1 次 `chatNonStream`（无 tools）**，输入转写前 6000 字，让它只返回 JSON `{ title, summary, tags }`（标题≤16 字、概览≤80 字、标签 2–4 个）。设 10s 超时与 JSON 解析兜底：**失败不报错卡住**，自动用「文件名去扩展名」作标题、前两句转写（截 80 字）作概览、空标签。
  6. `ready`：写入 `materials.json`（原子写 `.tmp` 再 rename），推送完成事件。
  - 手动导入纯文本（`echo:import-transcript-text`）：跳过 ffmpeg 与 ASR，直接走步骤 4–6（`sourceType: 'text'`）。

### 7.2 「素材」页界面（照 Muse Ideas/Goals 列表 + 单一圆角 Dropzone）
- 页面内边距舒适（`px-8 pt-4`），内容限宽 `820px`。
- 标题区：20px 粗体 `素材` + 一行 13px 灰字 `把完整录音交给引擎转写；转好后你想聊哪段就点哪段。` + 右上浅色次按钮 `导入文字`。
- **投放区（参照单一容器模式）**：一个大的浅灰虚线框（`border-dashed`、`16px` 圆角、内边距 `32px`、极淡白底），中央 15px 粗体 `把录音文件拖到这里`，下方一行灰字 `支持 mp3 / m4a / wav / webm · 多选直接排队 · 拖到窗口任意位置也可以`，底部居中三个按钮（一个墨黑实心圆角 `选择音频`，两个浅灰圆角 `录一段` / `载入示例`）。
- **材料列表（照 Muse Ideas/Goals，不做卡片盒子墙）**：
  - 分组小标题带小圆点：`● 正在处理`（accent 色小点）与 `● 已就绪`（灰/绿小点）。
  - **每一行是无外框列表行**：左侧 28px 浅灰圆角小方块里放音频波形小图标；中间是 14px 粗体标题 + 12.5px 浅灰概览（≤2 行省略）或处理中状态文字（如 `语音识别中 · 队列第 1 位` + 2px 细进度条）或失败原因（浅红字）；最右侧放一行浅灰动作链接（hover 时清晰，如 `聊聊这段` + chevron `>`）。
  - 行间只用 **1px `rgba(0,0,0,0.07)` 分割线**，行高宽松（padding 14px 4px）。
  - 点击行主体展开该素材的逐句转写阅读区（原地向下展开带时间戳段落列表 + 顶部两个轻按钮 `整理成卡` 与 `聊聊这段`），或右侧抽屉；V1 用**原地展开**最轻、无需新路由。
  - 列表底部超过 8 条时显示 Muse 式浅灰行 `⠿ 显示更多 (N)`，点击展开全部。
  - **默认不自动整理（D12-2A）**：转好只到 `ready`；卡片/行操作 `聊聊这段 →` 点击后才创建/复用该素材的专题会话（携带该材料挂载 chip 和 100 字概览），跳回对话页并聚焦输入框；`整理成卡` 点击后才发送预设的整理指令触发 Agent run。

### 7.3 全局拖拽「丢录音」体验
- 在 `Echo` 页面根容器监听 `dragenter/dragover/drop`（检查 `e.dataTransfer.types` 包含 `Files`）：拖入音频文件时显示全窗口柔和半透明遮罩（`bg-[#faf8f4]/85` + 中央一句 `松开鼠标，把录音交给引擎`），不改变页面布局。
- `drop` 时把 `File` 读为 ArrayBuffer 传给 `echo:ingest-audio`，自动切到「素材」标签页展示队列（若用户当前正在输入未发送文字，输入内容保留不丢，并 toast 提示「已加入素材队列，可在素材页看进度」）。

---

## 8. 第一期「配置」页规格（两个子 Tab，照 Muse Connectors 分组容器）

- 顶部纯文字子 Tab：`技能` | `上下文与提示词`（默认打开 `上下文与提示词` 或记住上次，默认 `技能` 也可以——统一默认 `上下文与提示词`，与 V3 图一致）。

### 8.1 `上下文与提示词` 子 Tab（照 `muse-04` Connectors 结构：组外小标题 + 一个分组圆角白容器 + 容器内行与分隔线）
- 左列（或上下通栏两栏网格，桌面宽屏用左右两栏 `grid-cols-2 gap-8`，栏内都用下面这种分组容器）：
  - **组 1「系统提示词」**：外面一个白底 `12px` 圆角容器（`bg-white/85 border border-black/5`），里面 4 个列表行（行间内缩 1px 细线、每行 padding `12px 16px`）：
    1. 行：`基础角色与整理规则`（右侧灰字 `可编辑 ›`）→ 点击原地展开/收起一个 textarea + `保存` / `恢复默认` 按钮（存 `prompts/base.md`）。
    2. 行：`学习者卷宗（画像、侧写与你的要求）`（右侧灰字 `全局同步 · 只读 ›`）→ 点击原地展开显示当前 `profile_text`、`preferred_topics` 原文，底部放链接 `去 设置 → 卷宗 修改`（跳转并定位到卷宗）。
    3. 行：`技能索引层`（右侧灰字 `自动生成 ›`）→ 点击原地展开只读展示自动生成的技能索引文本。
    4. 行：`安全与数据边界`（右侧灰字 `锁定 ›`）→ 点击展开只读说明。
    - 容器下方放一个轻按钮 `预览组装后的完整 messages`：弹出干净白底弹窗展示干跑组装的 system 全文、messages 条数和估算 token（不调用 API）。
  - **组 2「允许检索的夜航简报」**（右侧灰字 `只读，不回写`）：一个分组容器内 5 行，每行左名称 + 下方一行小灰字目录名，右侧一个干净的开关（`role="switch"`）：学习笔记与主题资料 / 苏格拉底学习报告 / 书籍笔记 / 写作草稿 / Anthropic 博客。持久化在 `settings.json` 的 `disabledDomains`，直接影响 `search_parlor_context` 的可搜范围。
  - **组 3「工具开关」**：一个分组容器内 8 行（可排成内部两列或单列紧凑），每行工具中文名 + mono 小字英文名 + 右侧开关。停用的工具不传给 LLM（`disabledTools` 持久化）。
- 全局设置页（`Settings → 点亮灯火`）保持第 5.1 节三张卡规格不变（系统设置面向配置表单，沿用现有 Settings 卡片样式最统一）。

### 8.2 `技能` 子 Tab（沿用 V3 清爽版，收进一个 Tab 内）
- 左侧 2 列白底圆角技能卡（约 6–8 张内置技能：5 上下文 + 3 整理模板），卡片左上小灰字类型、右上 6px 启用小圆点，标题 + 两行灰字简介。
- 右侧详情白底容器：标题 + 类型 id + 按钮 `编辑` / `去对话里试用`；下方轻量三格关系条（触发方式 → SKILL.md → 用到的工具，由 frontmatter `tools` 自动映射中文名）+ `SKILL.md` 的 Markdown 预览。点「编辑」切源码 textarea 保存（`gray-matter` 校验 frontmatter 的 `name` 与 `tools` 合法后写 `点亮灯火/skills/<id>/SKILL.md`），支持「恢复默认」。
- 内置 8 个技能（手写 `SKILL.md`，代码内置）：上下文 `parlor-notes`（学习笔记与资料）、`parlor-study`（苏格拉底报告）、`parlor-books`（书籍）、`parlor-writing`（写作草稿）、`parlor-anthropic`（Anthropic 博客）；整理模板 `ingest-recording`（录音整理成事件卡）、`expand-inspiration`（灵感扩大纲存 `drafts/`）、`weekly-review`（每周回响草稿存 `drafts/`）。

---

## 9. 存储目录、数据模型与视觉 Token

### 9.1 专属独立目录树（`<学习库>/点亮灯火/`）
```text
点亮灯火/
  audio/                  # 原始音频 <materialId>.<ext>
  transcripts/            # <materialId>.json（segments + rawText）与 <materialId>.md
  cards/                  # <cardId>.json + <cardId>.md
  drafts/                 # 扩写与周报草稿 .md（不外写 writing/）
  skills/                 # 用户覆盖/新建技能 <skillId>/SKILL.md
  prompts/                # base.md
  sessions/               # <sessionId>.json（history + traceBlocks 持久化）
  index/                  # context-index.json（夜航简报检索元数据缓存）
  materials.json          # 素材索引与状态
  todos.json              # Echo 待办
  settings.json           # 非敏感配置（llmConfigId、model、disabledTools、disabledDomains、disabledSkills）
```
ASR Key 只存 `~/.studyparlor/asr-key.enc`（`safeStorage` 加密），绝不放学习库。所有写入用 `assertInsideEchoDir` 校验必须落在 `<学习库>/点亮灯火/` 内；JSON 原子写（`.tmp` → rename）。

### 9.2 核心类型
```ts
export type MaterialStatus = 'queued' | 'transcoding' | 'transcribing' | 'summarizing' | 'ready' | 'failed' | 'canceled'
export type RecordingMaterial = {
  id: string; title: string; fileName: string; format: string; sizeBytes: number; durationSec: number
  sourceType: 'drop' | 'pick' | 'mic' | 'fixture' | 'text'
  status: MaterialStatus; progressText?: string; errorMessage?: string
  provider: string; model: string; summary?: string; tags: string[]
  linkedSessionId?: string; cardIds: string[]; createdAt: string
}
export type EchoToolCall = { id: string; name: string; arguments: string }
export type AgentMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: EchoToolCall[] }
  | { role: 'tool'; tool_call_id: string; name: string; content: string }
```

### 9.3 视觉 Token（第一期实现基准）
- 浅色暖白基底 `#fbfaf8` / `#f7f4ee`（报纸版式），学术版式为画作 + `rgba(250,248,244,0.90)` 磨砂；左栏 `rgba(240,236,228,0.7)`（学术）或 `#f0ede6`（报纸）。
- 墨黑文字 `#262421`、次级灰 `#6f6a62`、弱提示灰 `#a49e94`；分隔线 `rgba(0,0,0,0.07)`；工具行图标底 `#f0ede7`（`#f5f3ef` 亦可）。
- 赤陶 `#c96445` 仅用于品牌/主对话小圆点与极少量文字链接；主按钮墨黑圆角；成功小勾 `#7ca98c` 小字；错误文字 `#b04a3a` 无底色。
- **禁止**：彩色胶囊标签、大色块 banner、默认展示 JSON、3 层以上嵌套框、emoji 当功能按钮图标（统一用简洁线性 SVG 图标，参照 Codex/Muse 图标尺寸 15–18px）。

---

## 10. Agent Runtime、工具与 IPC 契约

### 10.1 原生流式工具 Loop（`electron/lib/echo/`）
- `echo-llm.ts` 独立实现（不改 `kimi.ts` 线上行为）：支持原生 `assistant.tool_calls` + `role:'tool'` 消息；`parallel_tool_calls: false`；SSE 按 `delta.tool_calls` 的 `index` 用 Map 聚合全部工具调用（绝不只取 `[0]`）；分离 `reasoning_content` 与 `content`；120s 空闲超时；429/5xx 退避重试 ≤2 次（1s/2s）；401/402 立即抛可读错误。
- 复用 `withProfilePrompt` 注入全局卷宗（改造为支持 `AgentMessage` 类型或传入纯对象映射，单测保证系统提示末尾包含真实 `# 学习者卷宗`）。
- Loop 护栏：`maxRounds=8`、单工具 20s 超时、顺序执行并逐个 push 对应 `tool_call_id` 的 `role:'tool'` 消息、工具参数解析失败/执行异常回传结构化错误文本给模型自纠、同工具同参连续 3 次提示收敛、达 `maxRounds` 禁工具强总结。
- **中止完整性**：`stop-turn` 触发 `AbortController.abort()`，若为未应答 `tool_call_id` 补齐「用户中止」的 `role:'tool'` 消息后落盘 `history` 与 `traceBlocks`（重启可恢复展开轨迹）。

### 10.2 V1 的 8 个工具
| # | 函数名（中文名） | 风险 | 关键参数 | 行为与边界 |
| --- | --- | --- | --- | --- |
| 1 | `get_transcript`（读取录音转写） | 只读 | `recording_id`（素材 id）, `query_hint?`, `start_sec?`, `end_sec?`, `max_chars?=8000` | 读 `transcripts/`；给 `query_hint` 优先返回命中句前后各 2 句带时间戳 |
| 2 | `search_echo`（搜索 Echo 历史事件） | 只读 | `query`, `from_date?`, `to_date?`, `limit?=8` | 搜素材概览、`cards/` 标题与摘要 |
| 3 | `save_event_card`（保存事件整理卡） | 写自有目录 | `recording_id?`, `title`, `summary`, `category: event\|inspiration`, `topics?[]`, `todos?[]`, `quote_refs?[]`, `ignoredSummary?`, `draftMarkdown?` | 写 `cards/`（长草稿写 `drafts/`）；至少 1 条 `quote_refs` 原话引用防编造 |
| 4 | `save_todos`（保存待办） | 写自有目录 | `items: [{ text, remind_at?, source_recording_id? }]` | 追加写 `todos.json`（可在挂载素材或展开卡查看；第一期主对话侧重文本展示卡片） |
| 5 | `search_parlor_context`（检索夜航简报） | 只读 | `query`, `domains?[]`, `tags?[]`, `limit?=6` | 只在已启用的上下文域对应白名单目录（`notes`、`repository`、`writing`、`books`、`苏格拉底对话`、`Anthropic博客`）检索（标题/tags/`progress_summary`/正文关键词评分），**排除 `点亮灯火/`** |
| 6 | `read_parlor_items`（批量读学习库原文） | 只读 | `item_ids: string[]`（≤8）, `max_chars_per_item?=6000` | 白名单二次校验后批量读，超字截断提示 |
| 7 | `load_skill`（按需加载技能） | 只读 | `skill_name` | 读取已启用 `SKILL.md` 全文（用户覆盖优先），展开轨迹里显示「加载了技能：录音整理成事件卡」 |
| 8 | `web_search`（联网搜索） | 只读 | `query` | 复用 Tavily 与 `getSearchApiKey()`；无 Key 返回提示文本不崩 loop |

### 10.3 IPC 清单（四层接入）
| channel | 说明 |
| --- | --- |
| `echo:workspace-info` / `echo:open-folder` | 幂等建目录与统计 / `shell.openPath` 打开专属目录 |
| `echo:ingest-audio` / `echo:ingest-cancel` / `echo:ingest-retry` | 传路径数组或字节进引擎队列 / 取消 / 重试 |
| `echo:materials-progress`（事件） | `{ materialId, status, progressText, material? }` 队列进度推送 |
| `echo:list-materials` / `echo:get-transcript` / `echo:import-transcript-text` / `echo:use-fixture` | 材料列表、转写读取、文本导入、示例包 |
| `echo:list-cards` / `echo:list-todos` / `echo:toggle-todo` | 卡片与待办读取/勾选 |
| `echo:list-sessions` / `echo:create-session` / `echo:get-session` / `echo:rename-session` / `echo:delete-session` | 会话 CRUD（自动确保 `isMain` 主会话存在） |
| `echo:send-turn` / `echo:stop-turn` / `echo:stream-event`（事件） | 发起一轮 / 停止 / 流式推送文本、思考、trace 更新、卡片变更与结束/错误 |
| `echo:prompt-get` / `echo:prompt-save` / `echo:prompt-preview` | 4 层提示词（含卷宗只读）/ 存基础层 / 干跑预览 |
| `echo:tools-list` / `echo:context-domains-get` / `echo:context-domains-set` | 工具与开关、上下文域开关读写 |
| `echo:skills-list` / `echo:skills-get` / `echo:skills-save` / `echo:skills-delete-override` / `echo:skills-toggle` / `echo:skills-create` | 技能 CRUD 与开关 |
| `echo:llm-options` / `echo:settings-get` / `echo:settings-save` | 可挑模型列表（不含明文 Key）/ Echo 非敏感设置 |
| `echo:asr-settings-get` / `echo:asr-settings-save` / `echo:asr-test` / `echo:health-check` | ASR 配置读取（仅 `configured`）/ 加密保存与测试 / 模型与目录自检 |
| `echo:settings-nav-target` | 跳转全局设置并定位一级/二级 section 的一次性 store 辅助（或在 store 里加轻量 state） |

---

## 11. 第一期验收清单（工程门禁 + 防涂抹视觉核对表）

### 11.1 功能与红线验收
- [ ] 封面「点亮灯火」可点入、返回封面正常；右上换画/版式/字号/设置按钮复用生效；学术版式画作柔和透出、切报纸版式画作与换画自动隐藏且界面纯暖白。
- [ ] 主对话空状态展示 Ideas 式建议列表与可换一句的文学语录；对话开始后两者收起。
- [ ] 在全局「设置 → 卷宗」修改 `profile_text` 后，Echo 下一轮实际请求 messages 中包含新文本（单测断言 `withProfilePrompt` 注入结果），Echo 内无第二份画像表单。
- [ ] 拖拽音频文件到 Echo 任意位置出现投放浮层，松手进入串行引擎队列并在「素材」页显示阶段与进度条；无 Key 时用示例包完整落盘并生成概览（或降级概览）；默认**不自动**发 Agent 整理，点「聊聊这段/整理成卡」才触发。
- [ ] 原生 Agent loop 真调 Kimi `k3.1-pro` 连续调用 `get_transcript`、`save_event_card`、`search_parlor_context` 成功；停止按钮中止后补齐 `role:'tool'` 记录，下一轮继续对话无 400。
- [ ] `search_parlor_context` 结果不包含任何 `点亮灯火/` 文件；所有写入路径经 `assertInsideEchoDir` 校验，单测快照证明 `notes/`、`writing/` 等目录零改动。
- [ ] 设置页「点亮灯火」独立挑选模型不改全局 `activeLlmConfigId`；ASR Key 密文存 `~/.studyparlor/asr-key.enc` 且不回传明文；现有 `tests/settings.test.tsx` 回归通过。
- [ ] 所有代码在 `../study-parlor-worktrees/echo-poc`（分支 `codex/echo-poc`）TDD 开发；定向 vitest、`npx electron-vite build`、`npm run docs:check` 全绿；未经用户同意不合并、不启动第二 Electron 实例、不跑全量 E2E。

### 11.2 防涂抹视觉核对表（对照 §4 原图验收，缺一不可）
- [ ] **工具行**像 Codex `codex-01`：单行小图标块 + 一行灰字，连续工具合并成一行汇总；默认画面里**找不到任何带外框的工具卡片、彩色胶囊标签或原始 JSON**。
- [ ] **轨迹展开**就在原行下方：先步骤摘要，再单步参数 mono 块，可收起；左栏只有 3 个标签（`对话/素材/配置`）+ 会话列表，**没有「运行详情」标签或页面**。
- [ ] **Composer**像 Codex 是一个完整大圆角白框、控制按钮收在框内底行；点 `+` 弹出的是 Codex `Add` 那样的**行式浮层菜单**（图标+名称+浅灰说明），而不是一排按钮。
- [ ] **素材列表**像 Muse `Ideas/Goals`：分组小圆点标题 + 无框列表行 + 行间细线（不是白框卡片墙），长列表有「显示更多」折叠行。
- [ ] **配置页列表**像 Muse `Connectors`：每个组外一个小灰标题，组内是一个圆角白容器包着分隔线与行，不排零散卡片堆。
