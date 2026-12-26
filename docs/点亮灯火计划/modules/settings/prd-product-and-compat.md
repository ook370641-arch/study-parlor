---
status: current
verified: 2026-12-26
---

> 拆分来源：原《初期版本PRD与设计稿》。产品定位、兼容契约、分期路线与全局 IA（由原 PRD 同名节原样搬移；§0 对话页现行基线见 modules/conversation/prd-conversation.md）。原始章节正文逐字保留。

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
![Muse 官方对话](../../ref-screenshots/muse-01-chat-bubbles.jpg)
- 借鉴：顶部居中 IP 形象（放在白色圆角小底座里）+ 粗体名字；底部极简输入条（左 `+`、中 placeholder `Message`、右麦克风小图标，**白底大胶囊圆角、无外框杂件**）；右侧用户气泡浅淡彩、圆角 ~24px。

#### ③ Muse 伴随状态与工具卡（`muse-03-status-tool-card.jpg`）——**状态透出核心参考**
![Muse 状态与工具卡](../../ref-screenshots/muse-03-status-tool-card.jpg)
- 借鉴（三层状态的第 1/2 层原型）：名字下方一行灰字 **`Booking reservation...`** 就是实时活动状态，**不放转圈大图标、不放进度框**；下方 `Browser` 卡片是**一个单一圆角灰底容器**：小图标 + 粗体标题 + 灰字状态行（`Selecting seats...`）+ 内容预览 + 底部整宽浅灰按钮 `Open browser`——**一个容器搞定所有信息，绝不套三层框**。

#### ⑤ Muse Ideas 列表（`muse-05-ideas-list.jpg`）——**素材列表与空状态建议的核心参考**
![Muse Ideas 列表](../../ref-screenshots/muse-05-ideas-list.jpg)
- 借鉴：**完全没有卡片框和边框**！每组就是一行行「左侧小图标 + 粗体标题 + 2~3 行浅灰说明」，**行间只用 1px 极细分割线**。我们的素材列表和主对话空状态的建议问题直接照抄这个结构（比一排排白框卡片干净得多）。

#### ⑦ Muse Goals 分组与折叠（`muse-07-goals-groups.jpg`）
![Muse Goals 分组](../../ref-screenshots/muse-07-goals-groups.jpg)
- 借鉴：分组小标题用「小圆点 + 文字」（如 `● 正在处理` / `● 已就绪`）；条目左侧方框/图标 + 主行 + 副行 + 右侧 chevron `>`；底部 **`⠿ Show 2 more`** 的轻量文字展开行——用于素材列表/对话列表过长时的折叠。

#### ④ Muse Connectors 分组列表（`muse-04-connectors-list.jpg`）——**配置页开关列表的核心参考**
![Muse Connectors 分组列表](../../ref-screenshots/muse-04-connectors-list.jpg)
- 借鉴：**一个分组外面一个白色圆角大容器**，容器内部每行是「小图标 + 名称 + 右侧操作（开关或 `>`）」，行间用内缩细线分隔；组与组之间留 24px 空白并配一个浅灰小标题（`允许检索的夜航简报` / `工具开关` / `系统提示词`）。彻底替代之前零散排列的大卡片。

#### ②⑥⑧ 其他参考（备用，不进第一期主干）
- `muse-02-approval-card.jpg`（Deny/Allow 确认卡）：留作未来写操作人工确认参考。
- `muse-06-business-report.jpg` / `muse-08-finance-card.jpg`（生成文档卡与富媒体卡）：留作后期 `drafts/` 草稿卡片展示参考。

### 4.3 Codex 桌面端实机截图与借鉴点

#### ⑨ Codex 多工具对话流（`codex-01-chat-trace-lines.png`）——**工具调用行与 Composer 核心参考**
![Codex 实机工具行](../../ref-screenshots/codex-01-chat-trace-lines.png)
- 实机观察到的形态：
  - 每个工具调用只是一行 **`22×22px` 浅灰圆角小方块图标（终端/工具小图标）+ 一行浅灰文字**（如 `Ran command in 6s` / 运行中 `Running command for 2s`），**没有外框、没有底色卡、没有彩色状态胶囊**。
  - 连续多个工具会自动**合并成一行汇总行**：`Ran 2 commands, searched the web`（点击可展开查看明细）。
  - 工具行之间自然穿插助手正文的解释段落；内联代码/文件路径用淡灰圆角小字块。
  - 底部 Composer 是一个**大圆角白框（约 14–16px 圆角、1px 浅边框、轻阴影）**，上方是输入区（placeholder `Work with Codex`），**控制按钮全部收进白框底部的一行内**：左侧 `+` 小图标，旁边是浅灰文字项（如 `Full access` 带一个小圆点），右侧是模型名称文字（如 `K3.2 Flash High`）+ 黑色圆发送钮（运行中变黑圆停止方块 `■`）。

#### ⑩ Codex Composer 的 `+` 菜单（`codex-02-composer-plus-menu.png`）——**我们的 `+` 菜单直接照这个画**
![Codex Add 菜单](../../ref-screenshots/codex-02-composer-plus-menu.png)
- 实机观察到的形态：从 `+` 上方弹出的**白底圆角大浮层（宽度≈输入框宽、细边框、柔阴影）**：
  - 顶部左对齐 12px 浅灰小标题（如 `Add` / `添加`）。
  - 列表行：左侧小线性图标（约 16px，部分可有淡色小方块底）+ **动作名称** + 后面紧跟浅灰小字说明（同一行，如 `Plan mode  Turn plan mode on`）；右侧可放快捷键提示小灰块（如 `Ctrl+U`）。
  - 当前高亮行整行浅灰圆角背景（无蓝底白字）；分组用顶部浅灰小标题分隔；支持键盘上下选择、Esc 关闭。

#### ⑪ Codex 整体摘要折叠（`codex-03-worked-summary.png`）
![Codex Worked 折叠行](../../ref-screenshots/codex-03-worked-summary.png)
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

