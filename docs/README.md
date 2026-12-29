# docs 文档库索引（阅读与维护协议）

> **默认历史原则**：本库 220+ 份文档是**时间点快照**，记录当时的设计与实施意图，**不保证与当前代码一致**。
> 当前代码库状态与行为契约的入口 = 根 `AGENTS.md` + 各模块现行 README（事实优先级以代码与可执行测试为准，见根 `AGENTS.md`）。
> 找现状的正确姿势：**在本文件按功能域定位 → 只精读 `current` 或域内最新文档 → 需要追溯决策时再进历史链**，不通读。
> frontmatter 带 `status` 的文档按标记解读；**无标记 = historical**。

## 状态标记

| status | 含义 | 伴生字段 | 示例 |
|---|---|---|---|
| `current` | 与当前代码一致，可当事实源读 | `verified`（最近核实日期） | `specs/2026-08-11-writing-paste-and-formatting-design.md` |
| `planned` | 已定稿、**尚未动工** | 可选 `note` | 新设计尚未实现的 spec |
| `removed` | 功能已从代码库移除 | `removal`（移除计划/墓碑路径） | `specs/2026-07-11-job-briefing-design.md` |
| `superseded` | 被后续文档取代 | `superseded-by`（新文档路径） | `specs/2026-06-21-writer-quotes-design.md` |
| `historical` | 已按本文档实施的历史记录（**默认值，可省略**） | — | 其余全部 |

校验：`npm run docs:check`（仅检查显式 status 格式、显式 `superseded-by/removal` 指针目标存在性，以及 `AGENTS.md` 里的文档引用路径不断链；**不再检查索引可达性或历史链覆盖**）。

> **2026-12-26 起本文件冻结为历史索引**：新功能或 bug 交付不再强制更新本文件的功能域现状/历史链；新文档不强制加 frontmatter；未标 `status` 的文档一律按时间点快照理解。点亮灯火的现行模块地图见 `docs/点亮灯火计划/README.md`。

---

## 功能域索引

> 每域给出：**现状**一句话 + 需要显式关注的指针（current / removed / planned / superseded）+ **历史链**（旧→新，日期为文件名前缀，plans/ 与 specs/ 按同名配对）。历史链内未标注的文档一律 historical。

**按当前应用模块导航**：

| 模块 | 对应小节 |
|---|---|
| 学习夜话与学习墙 | 1. 学习夜话会话与归档；2. 学习库与主题管理；3. 学习推荐与灵感；4. 寓言对话 |
| 点亮灯火计划（Echo） | 5. 点亮灯火计划 |
| 夜航简报框架（来源外壳 / 置顶 / 沉浸） | 6. 夜航简报框架、全局置顶与沉浸阅读 |
| 简报来源 — 写作 / 博客 / 书籍 | 7. 写作；8. Anthropic 博客来源；9. 书籍来源 |
| 跨来源阅读与笔记（导读 / 旁读 / 标注 / 浏览器 / 搜索 / 笔记） | 10. 阅读伴生：导读 / 对照 / 旁读 / 旁注 / 内置浏览器；11. 网络搜索与外部资料；12. 笔记系统 |
| 迭代记事板与设置中心 | 13. 迭代记事板；14. 设置中心 / 首次向导 / LLM 配置；15. 扩展页与分组导览 |
| 报告渲染与全局 UI / 画作 / 语录 / 术语 | 16. 学习报告与 Markdown 渲染；17. 全局交互与 UI 打磨；18. 画作策展与封面；19. 语录；20. DIY 术语 |
| 已移除功能墓碑（勿据此复活） | 21. 已移除墓碑：求职 / 前沿 / 拾贝来源；22. 已移除墓碑：健身跟踪来源 |
| 工程基建与历史资料 | 23. E2E 测试与工程基建；24. 项目级历史规划；25. 规则挖掘草稿 |

### 1. 学习夜话会话与归档

**现状**：progress 模式归档写新 `.md` + review 模式追加复习记录在用（AGENTS.md「会话生命周期」）。
**历史链**：05-03 study-parlor（项目起点 spec/plan）→ 05-09 study-parlor-v2-redesign → 05-09 archive-trigger-redesign → 05-10 session-archive-redesign → 06-05 custom-old-topic-session

### 2. 学习库与主题管理

**现状**：学习库扫描、分组树与全量主题专辑墙在用；旧首页和九条分页已移除，目录重构与记忆迁移已落地。主题归档后不进树或墙，仍从设置恢复。
**历史链**：05-10 study-library-grouping → 05-30 study-library-pagination → 08-11 study-library-directory-restructure → 08-16 library-memory-migration

### 3. 学习推荐与灵感

**现状**：续谈推荐 + 分组灵感生成／缓存 + 随机卡在用（`electron/lib/llm-tasks.ts`）；学习墙同时挂载独立 `WildCardRecCard` 与分组内 `GroupRecCard`，分组推荐点击后携带所属分组进入新学习。
**历史链**：05-11 recommend-cards-and-delete-confirm → 05-27 group-inspiration-redesign → 06-03 continue-topic-suggestions → 06-05 continue-topic-recommendations-unification → 06-21 wild-card-recommendation

### 4. 寓言对话

**现状**：fable 风格对话在用（`FableStyleDialog`；本地 `.agents/skills/fable` 与此联动）。
**历史链**：05-31 fable-generation → 05-31 fable-style-dialog

### 5. 点亮灯火计划（模块化文档）

**现状**：Agent Team（Codex `app-server`）已落地；自 2026-12-26 起文档按 runtime / conversation / agents / skills / materials / settings 六模块组织（D27–D31），原跨模块大文件已无损拆分/搬移并删除旧文件路径（不留双份），调研资料完整保留在 `research/`。
- 模块地图与阅读顺序：根索引 [`README.md`](./点亮灯火计划/README.md)（`点亮灯火计划/README.md`）与 `项目总控.md`。
- 玩偶助理方案（8 款 3D 毛绒玩偶衣柜 + 6 状态绑定）：[`我的点亮灯火需要一系列超可爱玩偶…`](<./点亮灯火计划/我的点亮灯火需要一系列超可爱玩偶，能真的让我感觉有个助理在陪伴我，而不是原型一样的奇奇怪怪头像哦！.md>)。
- 模块与决策边界：各模块决策正文写在各自 `modules/*/README.md`（跨模块存储/文档治理在 `architecture/README.md`，交付验收决策在 `delivery/README.md`）；`项目总控.md` 只写进度。技能模块现行契约见 `modules/skills/summary-context-and-diff.md` 与 `triggers-and-agent-events.md`。
- 所有点亮灯火文档路径（含全部 current/planned/historical 文件与 README 索引）：
  - `点亮灯火计划/README.md`
  - `点亮灯火计划/architecture/README.md`
  - `点亮灯火计划/architecture/storage-and-types.md`
  - `点亮灯火计划/delivery/acceptance-checklist.md`
  - `点亮灯火计划/delivery/README.md`
  - `点亮灯火计划/delivery/v1-plan-and-risks.md`
  - `点亮灯火计划/delivery/e2e-plan.md`
  - `点亮灯火计划/delivery/progress-log.md`
  - `点亮灯火计划/modules/agents/README.md`
  - `点亮灯火计划/modules/agents/agent-team-design.md`
  - `点亮灯火计划/modules/conversation/README.md`
  - `点亮灯火计划/modules/conversation/prd-conversation.md`
  - `点亮灯火计划/modules/conversation/session-flow-design.md`
  - `点亮灯火计划/modules/materials/README.md`
  - `点亮灯火计划/modules/materials/audio-pipeline-design.md`
  - `点亮灯火计划/modules/materials/prd-materials.md`
  - `点亮灯火计划/modules/runtime/README.md`
  - `点亮灯火计划/modules/runtime/agent-runtime-ipc.md`
  - `点亮灯火计划/modules/runtime/external-agent-plan.md`
  - `点亮灯火计划/modules/settings/README.md`
  - `点亮灯火计划/modules/settings/prd-product-and-compat.md`
  - `点亮灯火计划/modules/skills/README.md`
  - `点亮灯火计划/modules/skills/prd-skills-and-context-ui.md`
  - `点亮灯火计划/modules/skills/summary-context-and-diff.md`
  - `点亮灯火计划/modules/skills/triggers-and-agent-events.md`
  - `点亮灯火计划/research/README.md`
  - `点亮灯火计划/research/echo-poc-master-plan.md`
  - `点亮灯火计划/research/withecho-research.md`
  - `点亮灯火计划/项目总控.md`

### 6. 夜航简报框架、全局置顶与沉浸阅读

**现状**：四来源 = 学习 + 写作 + Anthropic 博客 + 书籍（`BriefingSourceId = 'study' | 'writing' | 'anthropic' | 'book'`）。**外层锁定方案一（2026-12-29）**：严格三段 = 64px 常驻纯图标坞（`BriefingIconDock.tsx`，`w-16` 满高贴边，不收没）+ 第二栏目录/资产列（`data-testid="briefing-dir-col"`，展开 256px / 收起 `width:0` 且右边线与内边距归零、`overflow:hidden` 零残留，内部 wrapper 固定 256px 承载各来源内嵌列表 portal，不再叠 `BriefingSourceSidebar` 或内部 `w-80`/`w-14` 外壳）+ 右侧弹性主工作区（`flex-1 min-w-0`）。全页唯一目录开关 `briefing-dir-toggle`（PanelLeft 图标）在 64px 宽 `briefing-dir-toggle-slot` 槽内 `left:18px; top:6px`（portal 进 `AppTitleBar` 左格后全局仍 `(18,6)`、28×28；dock 下方紧接图标列，不再空出第二个 40px 槽），跨来源切换/开合/沉浸保持同一 DOM 引用零位移；支持 `Ctrl+B` 或 `[`（输入框/contentEditable 豁免）切换并写 `localStorage` `briefing-dir-collapsed`（默认展开）。目录收起时悬停 ◧ ≥170ms 弹出 `briefing-dir-peek` 预展浮层（`left:68 top:48 bottom:8 width:272 z-40` 浮在主区之上不挤正文），移出共同热区 ≥340ms 收回，点击收起后设 `suppressPeekUntilLeave` 直到鼠标真正离开按钮防回弹，预展点文章打开并收回预展，「钉住」展开常驻列，`Esc` 关闭预展。简报与 Echo 统一在 `App.tsx` 渲染 40px 雾面薄顶栏 `AppTitleBar`（学术 `bg-[#241a13]/90` / 报纸浅暖纸底 + `backdrop-blur` + 细底边，`pr-[138px]` 给原生三键，`window:sync-titlebar-theme` 随 `briefingTheme` 切符号色），左右主内容均从顶栏下方 `y=40` 开始；`BriefingReaderControls` 等外观工具条固定在中间主区顶部文档流工具行右端（博客阅读器在 `blog-reader-toolbar` 行右端、书籍在 `book-reader-toolbar`、写作在 `writing-reader-toolbar`、学习与博客墙各有顶部工具行，不再用 `absolute`/`right:148px` 压正文卡片），保留 `CopyFullTextButton`（`blog-copy-full-text`/`book-copy-full-text`/`note-copy-full-text`）与 `*-immersive-toggle` 沉浸切换，沉浸态工具条在顶部细带内 hover 浮现，`Esc` 退出逻辑不变。`BriefingSourceSidebar` 与 `BriefingListColumn` 默认分支保留给 `Settings.tsx` / `Study.tsx` 及独立面板复用。学术版配色统一暖墨/暖陶橙：选中胶囊 `bg-ember/20` + `text-[#f2a487]`（无米白实色块、无 3px 粗橙左边线），主操作标准色「新学习」同款 `bg-ember` + `text-ink`（`#d97757` / `#2a1f1a`），下拉/排序 `bg-[#2b2018]` + `border-parchment/15` + `text-parchment`（token 集中于 `briefing-ui-contract.ts` `BRIEFING_CONTRAST_TOKENS`）。学习图标为金／橙／玫红渐变「书页烛火」线性 SVG；学习来源由分组主题树、独立意外之径、分组内推荐、主题／session 列表墙、主题产物页签和正式学习双列组成，核心组件 `Briefing.tsx` + `BriefingIconDock.tsx` + 各来源面板外置列表模式（`StudySourcePanel embeddedInDirColumn`、`AnthropicBlogPanel`/`BookPanel` 传 `dirListContainer`、`Briefing` 直接承载 `WritingListColumn`）+ `src/components/study/`。求职/前沿/拾贝 2026-10-12 移除（域 21），健身来源 2026-10-22 移除（域 22），书籍具体实现见域 9。
阅读端正文字号/换画控制由 `BriefingReaderControls` 统一。阅读工具栏含复制与沉浸模式开关（博客/书籍正文为换画/复制/沉浸/字号，复制图标位于换画右侧；报纸版式无换画时复制最左）：进入后图标坞与目录列隐藏（`display:none`，开关 DOM 节点保持挂载不重建）、右栏（导读/旁注聊天/写作助手）自动收起并在退出时恢复，工具栏、旁注 tab、导读分隔条、记事板入口改为原位置 hover 显示，正文保持进入前像素行宽并居中（`use-immersive-width.ts` 用 ResizeObserver 记录，窗口过窄时上限 95%），画作与语录保留；书籍与博客正文滚动条仅在滚动时短暂显示，停止 700ms 后隐藏且版心不变；Esc 或切换来源/文章/章节/写作文件即退出，状态不持久化（store `immersiveMode` + `immersiveRestore`）。
- current：`specs/2026-11-22-study-and-writing-wall-list-design.md` + `plans/2026-11-22-study-and-writing-wall-list.md`（主题／session 粒度、固定五列操作、分组内推荐、学习字号作用域；文章／仓库列表视图见域 7）
- current：`specs/2026-11-24-content-pinning-across-sources-design.md`（全局置顶区先于分组；学习主题、MD／HTML 文件、笔记显示项、博客文章、书籍；双视图同步、菜单／右键与 hover 交互、库内 `.pins.json` 持久化；11-23 初稿已由新 spec 取代）
- current：`specs/2026-11-27-four-ui-optimizations-design.md`（笔记列减负、全来源中性置顶、暖色来源选中态、学习／session／文章／仓库双列布局）
- current：`specs/2026-12-03-reading-companion-skills-design.md`（旁读自动调用苏格拉底／联网／按需相关博客，弱色工具痕迹随会话保存；全量标题 ≤400 篇／批并行粗筛 → 24 篇摘要 → 5 篇精选，卡片仅保存；浮窗与右栏双形态）
- historical：`plans/2026-12-04-reading-companion-skills.md`（实施与真实模型原型验证记录）
- historical：`plans/2026-11-27-four-ui-optimizations.md`
- historical：`plans/2026-11-24-content-pinning-across-sources.md`
**历史链**：06-21 night-briefing → 06-22 night-briefing → 06-27 briefing-entry-and-loading → 06-27 briefing-ui-upgrade → 07-06 night-briefing-optimization → 07-14 briefing-polish → 07-15 renderer-buffer-and-startup-timing → 07-21 briefing-debug-fixes → 07-23 briefing-ui → 07-23 briefing-loop-closure → 07-25 pre-launch-briefing-fixes → 07-26 briefing-polish-batch → 08-01 briefing-background-generation → 11-17 learning-source-restructure → 11-22 study-and-writing-wall-list

### 7. 写作（编辑器 / 目录树 / 写作助手 / 专辑墙）

**现状**：Typora 式 WYSIWYG 编辑 + 目录树 + AI 写作助手全链在用（AGENTS.md「写作功能」）。写作页保存状态行提供「复制全文」，复制当前完整 Markdown 正文。写作右栏提供「助手 / 对照 / 浏览器」，浏览器复用博客与书籍的 `BrowserPanel`。对照面板展开时，文章、仓库和笔记的打开请求统一只切换对照文并冻结主文，折叠后恢复主文切换。文章与仓库主区使用按实际目录分区的列表墙，均保留父子层级，子组嵌套且默认收起，父组计数包含后代文章；顶级分组、子分组与文件列表使用逐级减弱的圆角容器、底色和字号明确层级。根文件归入「未分组」，组内排序与折叠沿用；文件行在有封面时显示缩略图，无封面的 Markdown 不占位且不显示文件路径，保留字数／类型、修改时间与删除，不提供卡片切换或封面生成入口；排序控件下移避开右上阅读工具。编辑器可保存后返回墙。字数使用独立 `wallMtimeMs` 缓存，既有写作封面仍保存在对应 root 的 `.covers/` 并作为列表缩略图，不影响 AI 摘要与笔记封面。
- current：`specs/2026-11-14-writing-album-wall-design.md` + `plans/2026-11-14-writing-album-wall.md`（分区分组墙、共享展示骨架、字数缓存、写作 SVG 封面与删除链路）
- current：`specs/2026-11-22-study-and-writing-wall-list-design.md`（文章／仓库固定列表、文件行与工具区避让；学习部分见域 6）
- current：`specs/2026-08-11-writing-paste-and-formatting-design.md`（编辑器设计参考；当前行为以代码与测试为准，见根 `AGENTS.md`「写作功能」）；列表行首 Backspace 退出契约见 `specs/2026-08-09-writing-list-behavior-design.md` 的 2026-11-22 补充
**历史链**：07-19 writing-feature → 07-26 job-writing-assistant（求职半边已随三来源移除，写作助手 UI 统一半边仍在）→ 08-08 writing-ux-fixes → 08-09 writing-table-ui → 08-09 writing-tree-inline → 08-09 writing-list-behavior → 08-10 writing-assistant-agent-loop → 08-11 writing-paste-and-formatting（=current）→ 08-12 writing-repository-ux → 08-12 non-md-preview → 08-12 writing-format-fixes → 08-17 writing-daily-backup → 08-20 writing-companion-pane → 08-20 writing-html-preview → 08-23 writing-codeblock → 08-24 writing-html-delete-mode → 09-16 writing-html-file-display → 09-16 blog-companion-writing-picker → 11-14 writing-album-wall

### 8. Anthropic 博客来源（含精选集与推荐流）

**现状**：在用。博客面板 `AnthropicBlogPanel` + 发现/抓取链 `electron/lib/anthropic-*`（`ipc/anthropic.ts`）；导读走 guide-v2 管线。正文抓取在 `dom-ready` 后进入选择器等待且每篇只导航一次，60 秒仅作异常兜底。点击导入后文章以临时 `importing` 占位实时进入「已保存」，第二列与专辑墙同步橙色脉冲、shimmer、spinner 和「导入中…」；成功写文件并打开，失败或取消移除未完成占位。第二列与专辑墙分别维护「我的 / 全部 + 来源」筛选；「我的」同屏展示推荐记录、已保存、已读、收藏，两侧独立折叠，文章分组与组内文章共享拖拽顺序并持久化到 `.collection.json`；「全部 → 具体来源」只显示非空三组后再平铺其他文章，全部来源仍平铺，归档从同一来源下拉进入且可恢复。置顶卡保留原分组身份但不重复显示来源组标签；Product 色签使用灰玫色，与 Engineering 橙色区分。推荐记录嵌入「我的」而非独立页面，单篇横卡默认展示导读、推荐理由与对应缺口，批次级画像／缺口／检索词按需展开，本批备注独立保留；旧批次无单篇快照时明确降级。第二列固定运行状态与博客墙吸顶状态条同步展示真实推荐阶段、动画和取消入口，推荐分区内另提供四阶段明细。重新推荐先展示逻辑说明并允许填写方向备注，备注进入画像 prompt 与批次记录；dismissed、缺失文件清理和不同删除确认沿用原逻辑。
- current：`specs/2026-12-07-blog-recommendation-inline-design.md`（推荐记录并入「我的」、双列单篇理由与第二列／博客墙持续运行状态）
- current：`specs/2026-12-07-blog-card-actions-archive-source-groups-design.md`（统一卡片 hover 操作、紧凑可恢复归档、具体来源非空分组与团队页排除）
- 阅读器 GIF 默认静态显示，点击后才播放。
- 对照打开时点击博客不会把该博客放进对照槽，只提示从写作或笔记中选择；主文与已有对照保持不动。
- superseded：`specs/2026-08-07-anthropic-blog-sections-design.md`（栏目配置与发现链路被 08-08 blog-multi-source 取代）
**历史链**：07-10 anthropic-blog-briefing → 07-10 briefing-blog-reader-ui-fixes → 07-11 briefing-blog-reader-ui-fixes → 07-11 briefing-blog-reader-ui-redesign → 07-11 anthropic-blog-ui-redesign → 07-15 briefing-blog-polish → 07-15 briefing-blog-polish-v2 → 08-07 anthropic-blog-sections（plan；spec 已标 superseded）→ 08-08 blog-multi-source → 08-23 blog-recommend-collection → 08-30 blog-recommend-iteration → 08-31 blog-recommend-page → 09-16 source-sidebar-order-and-blog-typography → 09-18 blog-panel-upgrade → 09-23 blog-panel-ui-polish → 11-13 blog-my-groups-and-ordering → 12-07 blog-card-actions-archive-source-groups → 12-07 blog-recommendation-inline

### 9. 书籍来源

**现状**：简报第三来源「书籍」支持 PDF 与同一目录的 Markdown 文档序列导入，写入 `<学习库>/books/`；PDF 按目录拆分章节，Markdown 按文件名自然排序且每个文件一章，章节标题取首个 H1（无则取文件名），无页码时只显示章号（2026-11-05）。书卡取消独立 chevron 列，点击其他书卡选中并展开、点击当前书卡折叠／展开；有无封面同高，标题最多两行，全文复制位于右上常驻工具栏换画右侧。章节阅读、章节导读、全书导读、对照、旁注，以及关联书籍创建笔记均复用同一章节契约。实现入口为 `electron/lib/books.ts` + `electron/ipc/books.ts` + `src/components/books/`。书籍列支持各书独立展开结构化章节目录，展开不切换当前书，切换书籍保留各目录已有的展开/折叠状态；章节直接附属书卡、不显示目录标题行，章节行 hover 显示完整标题；书卡任意区域长按 200ms 即可拖拽、卡内移动不取消计时，顺序由 `booksOrder` 持久化；最近阅读章节以带光晕的圆点标记，非空普通笔记与 AI 笔记在章节行末分别显示 `●` / `✦`，AI 标识优先，不再占用独立章节列。每本书分别记忆最近章节，点击书卡自动恢复并滚动定位，无记录时不默认打开第一章。章节正文取消独立 `760px` 限宽，并复用三来源统一的字号/换画控制；记忆章内滚动位置，正文有段间距，书卡删除为垃圾桶图标 + 确认弹窗。
- **体验打磨（2026-10-27 已落地）**：折叠列即卸载内容（`BriefingListColumn.renderWhenCollapsed` 为博客 rail 保留逃生口）、导读 SVG 三阶段罗盘（`GuideCompass`）、书籍对照「＋ 新建笔记」、截断文本 hover 全展示（`Tooltip`）。
- **解析器 v6（2026-12-09）**：`itemsToRows → rowsToBlocks → blocksToMarkdown` 保留标题层级与页眉页脚过滤，左边距取多数正文行起点，编号或字母列表先合并局部缩进续行；高置信度顶部 Figure 渲染为书籍资产并在阅读器内嵌显示，低置信度版式保留原文字层。重解析拒绝目录变化，原样保留旁读、标注、导读、封面与笔记关联；`BOOK_PARSER_VERSION = 6`。已知边界：表格仍拍平、双栏段落顺序可能不等于阅读顺序，跨页列表接续仍待覆盖。
- **新用户内置书（2026-11-16）**：仓库 `resources/default-books/` 保存《DeepSeek SuperAgent》与《Intercom on Jobs-to-be-Done》的独立分发快照，仅含原件、`book.json` 与解析章节，不含全书导读、章节导读、AI 对话或个人标注。仅在首次配置向导完成时复制到所选学习库；同名目录跳过且失败可重试，后续换库、应用升级或用户删书均不补发。打包通过 `extraResources` 携带，现有学习库不会被清理或改写。
- **PDF 原封面（2026-11-24）**：完整渲染 PDF 首页为 `cover.png`，兼容纯图片、文字与矢量封面；新导入自动生成，旧书在书籍/笔记列表加载时回填，失败仅降级无封面。书籍列显示原封面缩略图，书籍笔记优先复用原封面。
- **章节笔记聚合（2026-11-02）**：新笔记写入 `NoteMeta.chapter`，旧笔记按标题兼容推导；同书在笔记墙、笔记列与对照挑选器按书聚合，章节下拉可定位每章正文笔记与旁注原始文件。
- **阅读位置记忆（2026-12-01）**：最近章节与章内滚动位置均按书恢复；每书只保存当前章节的一个位置槽，换书不互相覆盖，旧全局单槽数据在启动时自动迁移。
- current：`specs/2026-10-27-books-reading-polish-design.md`（设计 + 实现记录；§6 记了三处实现期修正）
- current：`specs/2026-10-31-reading-annotation-polish-design.md`（含最后章节/滚动位置记忆、段间距、备注锚点与垃圾桶删除入口）
- current：`specs/2026-11-23-book-pdf-cover-design.md` + `plans/2026-11-23-book-pdf-cover.md`（PDF 首页渲染、旧书回填与书籍列/笔记复用）
- current：`specs/2026-12-08-book-inline-figures-safe-reparse-design.md` + `plans/2026-12-08-book-inline-figures-safe-reparse.md`（高置信度正文图片、段落修复与保留笔记/旁文件的受控迁移）
- historical：`specs/2026-10-27-books-source-design.md` + `plans/2026-10-27-books-source.md`（设计与实施记录；当前事实以代码和 AGENTS.md 为准）
- 验证：书籍单测 96/96 通过（10 个 `tests/book*.test.ts`，2026-10-28 复核实跑）；E2E 3 用例（books + books-import spec，source-map 已登记 books group，实现者报告通过）；`tsc --noEmit` 双 tsconfig 通过
- **历史链**：10-27 books-source → 10-27 books-reading-polish → 12-08 book-inline-figures-safe-reparse

### 10. 阅读伴生：导读 / 对照 / 旁读 / 旁注 / 内置浏览器

**现状**：导读 v2 管线（`guide-v2.ts` / `guide-v2-pipeline.ts`）+「导读 / 对照 / 旁读 / 浏览器」右栏 + AI 助手 + 旁注在用（`ipc/article-assistant.ts`、`ipc/browser.ts`、`ipc/annotations.ts`、`article-assistant-prompt.ts`），服务博客与书籍阅读。四个页签以竖线分隔，折叠与展开右栏保留选定页签。旁注渲染兼容全角标点后闭合 `**` 紧跟中文的模型输出，不改写持久化原文。博客与书籍正文可通过共享 `CopyFullTextButton` 复制完整 Markdown。博客阅读器只在展示层把本地图片内嵌为 Base64，导读与旁注使用原始 Markdown 正文，不携带图片数据。内置浏览器使用单个 `WebContentsView`，支持 URL/Bing 搜索、页内查找、跨状态页面保持、最后 URL 与持久 Cookie 重启恢复；启动不自动加载网页。地址栏工具行提供当前页收藏与内联书签区，每收藏一个网页就显示一个书签，支持打开、横向滚动与 hover／焦点显示的单条删除；`browserFavorites` 按 URL 去重并持久化到 `state.json`。报纸版式右栏页签、笔记按钮与浏览器工具图标统一使用深褐／酒红色。博客/书籍对照按主文路径保存单篇显式映射，优先恢复显式选择，无映射时打开已有关联笔记，无笔记则清空且不自动创建；切换主文、章节、来源或重进对照均同步，异步读取有代次守卫。文章／仓库通过 `writingCompanionMap` 恢复各自主文的对照文。对照页顶部「笔记」快捷入口仍支持手动新建并打开，按新建／打开已有显示不同 hover 文案；可编辑对照的 gutter「+」仅在编辑器聚焦后显示。博客异步正文回填按 `filePath` 校验，忽略快速切换文章后的过期结果，避免导读与正文串文。划词工具在博客/书籍间共用，支持备注与五色持久高亮；备注外点/Esc 自动保存、始终可删除，高亮可换色/删除；笔记与高亮标记间切换不会被旧卡片的延迟关闭误伤。
- 博客正文不随鼠标悬浮或导读章节联动显示橙色选中态。
- **导读触发与取消（2026-11-22）**：无缓存文章/章节在右栏显示手动「生成导读」入口，打开文章/章节或切换页签不自动调用模型；生成动画可取消并中断规划、搜索与写作，不保存半成品。
- current：`specs/2026-10-31-reading-annotation-polish-design.md`（共享划词高亮、备注自动保存/删除与定位修复；同名 plan 为实施记录）
- current：`specs/2026-11-02-notes-annotations-and-covers-design.md`（标注真实点击回归、亮黄色、书籍章节聚合与 SVG 封面）
- current：`specs/2026-12-01-browser-favorites-and-reading-polish-design.md`（浏览器收藏、报纸右栏配色与沉浸临时滚动条；可视稿见 `prototypes/browser-favorites/`）
**历史链**：07-11 article-assistant → 07-11 article-assistant-guide-improvements → 07-11 briefing-assistant → 07-19 annotation-iteration → 07-22 briefing-ai-chat-enhancement → 08-02 agent-article-pipeline → 09-29 reading-position-companion-and-hr → 11-16 right-rail-browser → 12-01 browser-favorites-and-reading-polish

### 11. 网络搜索与外部资料

**现状**：Tavily 网络搜索在用（`electron/lib/search.ts` + `ipc/search.ts` + `credentials.ts`），供简报/写作助手调用；正式学习保留外部资料资产卡，完整摘要由「对话／外部资料」工作区页签承载。新的小径（PreStudyModal）可上传本地资料（.md/.txt），也可经 `InternalMaterialPickerModal` 从写作资料／仓库／笔记选择内部资料（单份 ≤512KB）；两者都随 prompt `【本地资料】` 段注入对话（`prompts.ts` localMaterials），归档时写 `本地资料.md`（`files:writeLocalMaterials`）。
**历史链**：06-21 web-search → 07-06 external-materials-summary-panel → 07-28 two-round-search → 10-29 local-materials-upload

### 12. 笔记系统（书架 / 专辑墙 / 封面 / AI 笔记）

**现状**：在用——书架（分组/星标/排序/导入）+ 专辑墙 + 阅读室（`ipc/notes.ts`、`src/components/notes/`），笔记来源四类归类；笔记阅读室与写作页共用全文复制入口。同书章节在墙、列表与对照挑选器聚合为一个书组，下拉始终指向原始笔记路径；无原图笔记可由 Kimi 根据正文创造三版独立 SVG 符号，生成时整个封面画幅显示动画且不自动弹窗，完成后通过「待挑选」入口打开候选，选中后才写入 `notes/covers/`，封面优先级为生成封面 → Anthropic 原图 → 来源渐变。笔记墙增加 hover 字数，并与博客、文章/仓库共用 `AlbumWall` 展示骨架和 `CoverGenerator` 候选交互；评分、书籍章节聚合及各领域存储仍独立。博客／章节笔记支持一次性 AI 两轮检索蒸馏：写作后增加独立措辞优化，先交代问题、答案与核心矛盾，再用日常语言解释概念；书籍章节会接收完整目录标题与当前章节标记，在材料足够时用一句话点明本章在全书中的作用，不注入其他章节正文；主笔记与精确匹配的对照页共用 Sparkles 入口，对照恢复时按需加载笔记元数据，头部为笔记快捷入口预留独立空间以避免按钮重叠，多篇笔记可按路径并行生成，主笔记顶部显示阶段，对照页正文区复用导读罗盘展示进度，点击「查看原笔迹」才打开弹窗；生成完成后自动把 AI 正文与原笔迹附录原子写回同一文件，写入失败保留候选供重试或取消（2026-11-10）。
- **整书笔记工作区（2026-11-22）**：书籍笔记页顶部按书籍目录切换整书与全部章节，显示章节序号并提供最右侧横滑按钮；没有主笔记的章节仍可见，点击后按需创建，阅读工具栏下移到章节导航下方。整书元信息默认收为信息按钮，整书与章节正文复用同一编辑器并完整展示原笔迹。右侧复用可拖宽／折叠侧栏，独立选章并切换笔记／导读，不改变中间编辑路径，笔记与导读随笔记页字号变化。整书笔记以 `bookScope: 'whole'` 标识，可重复 AI 整理；与章节笔记复用网络搜索及写作管线，入参仅含章节主笔记、短全书导读、目录和已有全书原笔迹，排除旁注、章节导读／原文与上一版 AI 正文，原笔迹始终保留在文件末尾。
- current：`specs/2026-11-22-whole-book-note-workspace-design.md` + `plans/2026-11-22-whole-book-note-workspace.md`（整书身份、材料边界、统一工作区与独立章节资料栏）
- current：`specs/2026-11-05-ai-note-generation-design.md` + `plans/2026-11-05-ai-note-generation.md`（两轮检索与资料策展、单文件原笔迹附录、双入口与永久防重；含验证记录）
- current：`specs/2026-11-02-notes-annotations-and-covers-design.md`（同书章节聚合与正文驱动的三版 SVG 封面生成；含九符号实验与验证记录）
**历史链**：10-20 notes-bookshelf → 10-20 notes-bookshelf-requirements → 10-22 notes-album-wall → 10-26 blog-notes-album-wall-and-note-creation（博客↔笔记联动）→ 11-02 notes-annotations-and-covers → 11-05 ai-note-generation（current）→ 11-08 ai-note-readability（阅读体验实施计划）

### 13. 迭代记事板

**现状**：条目化双 tab 面板在用（AGENTS.md「迭代记事板」），入口与面板常驻右下角，不随旁注或写作浏览器左移；记事板打开时暂时隐藏原生浏览器、关闭后恢复页面，避免原生视图覆盖面板；待办与档案存于开发根目录 `notepad.json`（Git 追踪，打包版位于 `~/.studyparlor/notepad.json`），首次读取自动从 `state.json` 迁移；待办可显示 Agent 认领者，认领独立存于 `notepad-claims.json`，面板重开或窗口聚焦时刷新；待办支持连续多图、纯图片录入、草稿/编辑态/已保存图片双击预览，编辑可增删图片并支持 Ctrl+V 粘贴，读图保存期间改开其他待办会排队并在保存后切换；已完成时间线按本地日期只高亮今日条目并显示「今日完成 · 待测试」；已完成条目可恢复待办或确认后永久删除，恢复保留评论；可点「评论」按钮展开右侧输入框，局部草稿输入 250ms 防抖自动保存，失焦/收起立即保存、无保存/取消按钮，点评论区域外自动收起；评论支持粘贴图片并随评论持久化、双击预览，同 ID 评论重开等待旧实例读图保存完成并采用其最终快照，等待中收起/改开会使旧请求失效；已有评论（含已处理）可双击继续编辑，清空全部文字与图片即自动删除，无评论删除按钮；评论含待处理/已处理状态与 Agent 处理摘要；接单、评论处理与归档流程见 `.agents/skills/notepad-triage/SKILL.md`。
- **图片附件（2026-11-21）**：待办输入框可选择或粘贴图片，显示可移除的待提交缩略图；图片以 data URL 随条目持久化，在待办、展开档案及恢复待办后保留；待办与档案图片均可双击打开原图预览，通过 ✕ 或 Esc 关闭。
- current：`specs/2026-10-31-reading-annotation-polish-design.md`（含记事板与旁注共存交互；2026-11-30 起记事板常驻右下；同名 plan 为实施记录）
**历史链**：10-19 notepad-upgrade-design（条目化改造，已实施）→ 11-11 settings-center-and-notepad-claims（记事板认领与今日高亮部分）→ 11-11 notepad-agent-claims → 11-14 notepad-log-management

### 14. 设置中心 / 首次向导 / LLM 配置（含卷宗）

**现状**：首次配置向导（`SetupWizard`）+ 双外壳全量设置中心 + 多 LLM 配置切换（`electron/lib/llm-configs.ts`）在用。`src/pages/Settings.tsx` 为纯设置内容区（无旧侧导与顶部字号/换画工具条），简报侧保留 64px 图标坞外壳并在第二栏 `briefing-dir-col` 挂共享 `SettingsNav`，Echo 侧进设置时侧导切为「返回灯火 + 全量 `SettingsNav`」；选中分类统一存 `useStore.settingsSection`，目录固定 13px 无衬线菜单（行高 30px，不随 `--echo-font-scale` 放大），表单内容按 `settingsSection` 由 `GeneralSettings` / `ProfileSettings` / `ExtensionSettings` / `EchoSettings` 承载。卷宗由 `profile-prompt.ts` 在 `kimi.ts` 的 `buildChatBody` 全局注入流式与非流式请求。配置按厂商命名；Model 下拉框可探活 `/models`，并按配置持久化最近成功获取的模型列表。Demo 信息说明默认只读、点击「编辑」才可修改；包括学习分组指南在内的七个信息入口显隐持久化到 `demoNotesHidden`。烛光随行已移除，简报原位置改为设置入口。
**历史链**：06-05 setup-wizard → 06-14 settings → 06-14 settings-page → 09-19 llm-config-switch → 11-11 settings-center（plan）→ 11-11 settings-center-and-notepad-claims（设置中心、全局卷宗注入与烛光移除墓碑）

### 15. 扩展页与分组导览

**现状**：扩展已迁入设置中心 `ExtensionSettings.tsx`，含「我的语言 / 自选配图 / 本地 Agent 打通」；学习库说明并入「常规 → 学习库与归档」。分组导览（`GuidePopover`）在用。
**历史链**：06-05 extension-page → 06-05 group-guide-button → 11-11 settings-center（plan）→ 11-11 settings-center-and-notepad-claims（扩展迁移）

### 16. 学习报告与 Markdown 渲染（个人页/卷宗已迁设置）

**现状**：MD 渲染（`src/components/md/`）、报告 frontmatter 展示、学习报告流程图（`electron/lib/diagram.ts` + `SVGRenderer`）在用；卷宗已迁入设置中心（见第 14 节）。
**历史链**：05-27 md-renderer → 05-27 report-frontmatter-display → 06-03 learning-report-diagram → 06-04 profile-page-redesign

### 17. 全局交互与 UI 打磨

**现状**：设计语言与样式约定以 `tailwind.config.ts`、`src/styles/globals.css` 及 `src/components/` 当前实现为准（约束入口见根 `AGENTS.md`「视觉约束与启动排查」）；主题切换在用。
**历史链**：05-11 interaction-design → 05-11 interaction-design-part1 → 05-11 interaction-design-part2 → 05-11 interaction-deferred（当时推迟项，均已过期）→ 05-31 loading-screen → 07-24 ui-polish-batch → 07-24 ui-polish-fix-batch → 07-24 ui-polish-layout-batch → 07-25 briefing-aesthetic-elevation → 07-25 aesthetic-elevation → 07-26 study-theme-toggle

### 18. 画作策展与封面

**现状**：画作库 + 焦点裁剪（`PaintingCropButton`）+ 换画（`SwapPaintingButton`）+ 删画（`DeletePaintingButton`）在用（`electron/ipc/paintings.ts`、`electron/lib/painting-focus.ts`）；策展脚本链与入口见根 `AGENTS.md`「画作策展」。
- current：`plans/paintings-collection-draft-2026-09-28.md`（**策展事实源**：图源坑/批次史/风格总结）
**历史链**：05-11 art-backgrounds → 09-28 paintings-collection → 09-28 painting-delete-button → 10-07 cover-painting-crop → 10-08 cover-painting-crop

### 19. 语录

**现状**：`Quote` 组件与语录资产在用（组件与素材以 `src/components/` 和资产目录现状为准）。
- superseded：`specs/2026-06-21-writer-quotes-design.md`（Quote 展示决策被 06-25 quote-display-refinement 取代）
- 素材清单：`plans/quotes-collection-draft-2026-06-22.md`（196 条筛选草案）
**历史链**：06-21 writer-quotes → 06-25 quote-display-refinement

### 20. DIY 术语

**现状**：术语面板在用（`TerminologyPanel`）。
**历史链**：06-22 diy-terminology-design → 06-27 diy-terminology

### 21. 已移除墓碑：求职 / 前沿 / 拾贝来源

**现状**：**已移除（2026-10-12 merge，spec 10-08 定稿）**——三来源连同 store 字段、IPC、学习库数据整体删除，写作与博客不受影响。**禁止依据下列 spec 复活已删功能**；如需了解删除了什么、为什么，读墓碑文档。
- 墓碑：`plans/2026-10-08-remove-three-sources.md` + `specs/2026-10-08-remove-three-sources-design.md`
- 已标 removed（plans/specs 各一份，`removal` 指针指向墓碑）：07-11 job-briefing、07-19 job-briefing-upgrade、07-25 job-briefing-optimization、08-02 scout-source + scout-source-fixes、08-04 frontier-collection、08-04 digest-guide-v2、08-06 digest-iteration-fixes

### 22. 已移除墓碑：健身跟踪来源

**现状**：**已移除（2026-10-22 执行，计划 10-20 定稿）**——曾作为简报第三来源上线（计划管理/逐组记录/尺寸/趋势图，merge `4e42f8e`），后整体拆除（组件/IPC/store/测试全删）。原始 spec/plan 已随移除删除，历史在 git；移除决策与拆除范围看墓碑。
- 墓碑：`plans/2026-10-20-remove-fitness-source.md`

### 23. E2E 测试与工程基建

**现状**：定向测试为日常门禁（`e2e-changed.js` + `e2e/source-map.json` 孤儿检测，AGENTS.md「E2E 定向测试」）；全量 E2E 不作为合并门禁，仅在用户明确要求时运行，启动看门狗在用。
- 长期跟踪：`plans/2026-07-10-fix-dev-hang-and-orphan-processes.md`（历次启动问题根因档案，AGENTS.md 指定排查入口）
**历史链**：06-24 e2e-automation → 06-27 e2e-full-coverage → 07-02 e2e-coverage-expansion → 07-10 claude-rules-from-project-history（规则体系起源）→ 07-11 silent-e2e → 07-22 writing-e2e-coverage → 07-25 e2e-targeted-testing

### 24. 项目级历史规划（OKR）

- historical（显式标记）：`docs/6.27 V2 OKR.md` + `docs/6.27 V2 OKR Implementation.md` —— 2026-06-27 项目路线图，已被实际演进超越，仅作历史参考，**不代表任何现状**。

### 25. 规则挖掘草稿

`docs/superpowers/rule-mining-drafts/` —— 2026-07-10 早期规则挖掘的中间产物，**不入任何阅读路径**；现行行为契约以根 `AGENTS.md`、代码与模块现行 README 为准。

---

---

## 维护协议（功能交付的一部分）

功能落地 / 设计推翻 / 功能移除后，按根 `AGENTS.md`「轻规格开发协议」决定是否需要同步本文件与相关 frontmatter（L0 默认不更新本文件，避免文档治理阻塞功能交付）：

| 事件 | 动作 |
|---|---|
| 功能落地 | 本文件对应域更新「现状」与历史链；spec/plan 默认 historical 免标 |
| 设计被后续文档推翻 | 旧 spec 标 `status: superseded` + `superseded-by` 指向新 spec |
| 功能移除 | 保留/补写移除计划作**墓碑**；相关旧 spec/plan 标 `status: removed` + `removal` 指向墓碑；**禁止裸删 spec** |
| 新设计未动工 | spec + plan 标 `status: planned`，防止被当成已实现 |
| 文档被钦定为设计基准 | 标 `status: current` + `verified`（随大版本复核日期） |
| 新建功能域 | 本文件对应模块顺序下新增一节：现状一句话 + 指针 + 历史链，并更新顶部模块导航表 |

**历史链写法约定**（`docs:check` 的 E6 按此校验全量覆盖）：每段为 `MM-DD slug`——slug = 文件名去掉 `YYYY-MM-DD-` 前缀、去掉尾部 `-design`/`-plan`（保留 `-v2` 等）；同日多条各自带日期；无日期前缀的文件（OKR/草稿）在索引中写完整文件名。

提交前跑 `npm run docs:check`，错误清零才算交付完成；`--strict` 时连警告也算失败。
