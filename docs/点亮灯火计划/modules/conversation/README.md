---
status: current
verified: 2026-12-30
---

# Conversation 模块 · 对话页、消息流与事件卡

## 1. 模块边界与入口

- 页面入口：`src/pages/Echo.tsx`（`对话 / 素材 / 配置` 三标签），主对话团队视图在 `src/components/echo/team/EchoTeamRoomMain.tsx`，左栏 `EchoTeamSidebar.tsx`、右侧统一容器 `EchoSidePanel.tsx`；渲染侧状态在 `src/store/echo-team.ts` 与 `src/store/echo.ts`。
- 本模块只决定**消息、委派、轨迹、审批卡和主动事件在界面上怎么出现**；如何执行 Codex turn 见 Runtime 模块，主动事件何时产生与排队见 Skills 模块。

## 2. 现行视觉与交互基准

- D26 现行界面基线与第一期对话页原始规格已逐字搬入 [`prd-conversation.md`](./prd-conversation.md)：学术版与夜航简报共享 `AcademicStageBackdrop` 透画层、对话主区透明不叠黑罩；40px 全局 AppTitleBar 与 48px 主区工具行（D36/D37）与成员头像簇；助手暖暗磨砂气泡、用户右对齐暖陶气泡；委派收成一行胶囊点开右侧工作记录；右侧标签页集合按聊天目标隔离；学术/报纸双版式结构一致。
- 会话流生命周期、6 层 28 组件盘点与状态契约完整保留在 [`session-flow-design.md`](./session-flow-design.md)。
- **消息时间显示**：群聊每条消息旁的 `echo-room-item-time` 小时间默认 `opacity-0`（保留占位不跳动），在消息行 `group` 内 hover 或 focus-within 时 `transition-opacity` 淡入；私聊 turn 原本无常驻小时间，不额外添加。相邻消息间隔 `>= 30min`（30m 整触发）或跨本地日历日时（非递减时间戳、列表第一项前不插），在两条消息之间插入居中的纯小灰字分割线 `data-testid="echo-time-divider"`（`text-[11px]`、无边框无胶囊底色，学术 `text-[#8e7f6d]` / 报纸 `text-[#8a7f73]`），群聊按 `createdAt` 与前一项比较、私聊按 `startedAt` 与前一 turn 比较（规则纯函数在 `src/lib/echo-time-divider.ts`）。文案：今天 `HH:mm`（补零）/ 昨天 `昨天 HH:mm` / 昨天以前且同年 `M月D日 HH:mm` / 跨年 `YYYY年M月D日 HH:mm`。
- **右侧资产区宽度与挂载范围（D38/D39）**：宽度 260–760px（默认 312），统一走 `clampEchoSidePanelWidth`；除群聊外，录音页与配置页右上角 `echo-secondary-toolbar` 最右也提供同一 `echo-side-panel-toggle` 展开按钮，展开后右栏挂在右列并自带「收起侧栏」，全页共享 `sidePanelOpen` 与 localStorage `studyparlor.echo.sidePanelOpen`（内嵌设置页不加）。「新标签页」按 D39 改为简单纵向列表的 3 个核心工具选项（任务与事项 / 录音与事件 / Agent 工作区），旧「文件/浏览器/历史检索」三卡与首页底部「空间与工具」已撤。

## 3. 主动 Agent 事件卡（本轮 D31 新增）

- 主群流中 `TeamRoomItem.kind === 'event'` 走专门的 `renderEventItem` 分支，测试标识 `data-testid="echo-room-event-card"`。
- 卡片内容：
  - 类型徽标：`↻ 简报轮询事件` 或 `◉ 录音文件事件`。
  - 右上角状态（`echo-room-event-status`）：`排队待处理` / `主助理处理中…` / `已回应` / `处理出错`（映射 `eventStatus`）。
  - 标题、摘要与变更 chips（新增 `+`、修改 `~`、移除 `−`，最多平铺 6 个标题）。
  - 简报类事件提供「查看修改前后 diff ›」按钮（`echo-event-diff-toggle`），点击调用 `ipc.echoBriefingDiff` 拉取前后 diff 并显示在 `<pre data-testid="echo-event-diff-box">`，再次点击收起。
- **不是伪造用户发言**：事件前后不会插入 `kind:'user'` 气泡；主助理的思考、工具调用和最终回复沿用正常助手气泡与轨迹卡呈现，用户可像普通对话一样停止或继续追问。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D26（已锁定） | 12-25 | **对话页方案 A 收敛定稿（气泡 + 成员簇 + 右侧浏览器式标签侧栏统合杂项 + 简报同源透画）**：学术版主区透明，画作与简报共用唯一暗化层；助手气泡、委派单行提示点开进侧栏；右上头像簇浮层、Hover 换画/字号；移除顶部返回封面条、画框开关、群聊/私聊子页签；右侧「概览」+ 标签承接任务清单/工作记录/产物/记忆/录音/目录/成员设置/本机检索/运行状态/展品；侧栏开关展开时在标签栏最右、`＋` 紧跟标签 | 用户先确认高保真原型，又针对「右上角无资产二字、群聊气泡、右侧不是资产工具而是统合杂项」及 Codex 顶栏开关/`＋` 位置逐项拍板「同意，就这么着」。防回退靠共享 `AcademicStageBackdrop`、专项结构回归测试与本 PRD §0 | `Echo.tsx`、`EchoTeamRoomMain.tsx`、`EchoSidePanel.tsx`、`echo-side-tabs.ts`、`echo-team.ts`、`Briefing.tsx` |
| D36（部分被 D37/D38 替代） | 12-29 | **对话页外壳方案 A「三段延伸 · 40px 顶栏」**：左栏/中栏/右栏三个顶段统一 40px 同高对齐；取消 Echo 页独立异色 `AppTitleBar` 横条（非 Echo 页改 40px 透明拖拽条 + 透明 WCO overlay 随主题切三键符号色）；左栏贴边方形 `rgba(18,13,10,0.48)+blur(16px)` + 1px 右发丝线；右栏独立圆角浮板 `rounded-xl` + `rgba(20,14,11,0.92)`、左右下 8px 露画缝与宽度上限 400px（上限已由 D38 放宽至 760px；下限 260、默认 312）；左栏开关全 Echo 唯一固定在页面左上（left=10px, top=6px）；会话区透传 0.72 不变 | **为什么**：用户从 A/B/C 视觉稿中选定 A，解决顶栏亮棕刺眼、三区不分、左栏开关随开合跳位、1280 窄窗被 560–600px 右栏挤压。**非目标**：不改会话区画作参数（`AcademicStageBackdrop` 72% 暗化与 `SurfaceBackground` 不动），不改消息流与工具轨迹内部组件。**回退代价**：仅外壳布局与样式回退，无数据迁移；替代 D26/旧 PRD 中 52px 与开关随开合迁移的约定 | `Echo.tsx`、`EchoTeamRoomMain.tsx`、`EchoSidePanel.tsx`、`App.tsx`、`AppTitleBar.tsx`、`window-chrome.ts`、`electron/main.ts` |
| D37（已锁定） | 12-29 | **全 A 顶栏与 Muse 陪伴细节修订（替代 D36 取消 `AppTitleBar` 与三段 40px 顶段约定）**：简报/Echo/全页统一 40px 雾面 `AppTitleBar`（`pr-[138px]` 避让 WCO），Echo 左栏开关 portal 进顶栏左槽（`app-no-drag`）、左栏去 40px 品牌行；左栏只保留「录音/配置」两个图标标识按钮（去 `echo-tab-chat`），主对话行为 32px 主助理头像+「主对话」（去成员数/掌管副标题），`＋ 新增` 仅 hover/focus `group/side` 浮现，专属 Agent 行状态收敛为运行（圆环图标 `title="运行中"`）/已完成（无状态文字）两态；主聊天 header 为 48px 无标题单行工具行（右侧 `EchoHoverControls` 简报同款换画圆钮+「字体/界面」胶囊 + 成员簇 + 侧栏开关，`paddingRight:16`），顶部不再放大陪伴块或横胶囊；陪伴改为贴在助理消息气泡左上角的 Muse 竖排徽章（40px 圆白底托玩偶；运行消息显示 `companionDollLabel` 状态字段+角色名，历史消息仅静态玩偶+角色名；用户消息无徽章）；右栏 `+` 紧跟标签序列、收起钮 `ml-auto` 靠右且 `paddingRight:12`；成员编辑头像选择器 38px 四列网格；`--echo-font-scale` 管左栏/资产区/界面文字，`--echo-body-scale`（`briefingFontSize`）管气泡正文 | **为什么**：主人看 A2 原型后逐项拍板（40px 统一拖拽顶栏回归、简报现有 `BriefingReaderControls` 按钮造型、Muse 图 2 气泡左上徽章、会话只有已完成/运行两态、终端/Codex 标签栏 `+` 紧跟标签、主聊天顶栏左侧会话标题是废话删掉）。**非目标**：不改存储协议与消息流数据。**回退代价**：纯 UI 外壳与样式回退 | `AppTitleBar.tsx`、`App.tsx`、`Echo.tsx`、`EchoTeamSidebar.tsx`、`EchoTeamRoomMain.tsx`、`EchoSidePanel.tsx`、`EchoHoverControls.tsx`、`BriefingReaderControls.tsx`、`FontStepperPair.tsx` |
| D38（部分被 D39 替代） | 12-29 | **右侧资产区宽度放宽、新标签页居中三卡与录音/配置页挂载**：宽度上限由 400px 放宽至 760px（最小 260、默认 312 不变，`clampEchoSidePanelWidth` 统一收敛）；「新标签页」去掉顶部「工具与文件/点选后在当前标签页打开」块、「侧栏工具」标签与工具右侧 `目录/网页/检索` meta 及 chevron，改为居中的纵向一列 3 张放大图标卡（`echo-side-newtab-tool-list` 直接 3 个 button：文件/浏览器/历史检索，非宫格，仍走 `openToolOption` 原位打开），下方「常用文件与记忆」原样保留；概览页 `ToolOptionList`（`echo-side-home-tool-list`）不动；录音页（`materials`）与配置页（`config`）非内嵌设置时改为左主区+右资产区横排，顶部 `echo-secondary-toolbar` 最右（`EchoHoverControls` 后）在收起态显示右栏 panel 图标展开钮（`echo-side-panel-toggle` / `aria-label="展开侧栏"`），展开态由右栏内「收起侧栏」收起，与群聊共享 `useEchoTeamStore.sidePanelOpen` | **为什么**：主人批注「极限宽度太窄」「顶部提示不要、工具太小做大气居中、meta 不要」「录音配置页里也需要有展开/折叠，参考点亮灯火里的资产区展开按钮位置」。**非目标**：不改导入录音逻辑、不改 `EchoMaterialsPanel`/`EchoConfigPanel` 内部、不改概览页工具列表、不给内嵌设置页加右栏。**回退代价**：纯 UI 布局与文案回退，无数据迁移 | `Echo.tsx`、`EchoSidePanel.tsx` |
| D39（已锁定） | 12-30 | **右栏工具第一期重构：三工具分离、首页绑定会话任务**：固定首页标签改「任务与事项」（`kind: 'home'`），内容严格按 `activeTarget` 过滤线程（room 取 `scope='room'` 并额外纳入 `roomItems` 的 `delegation` 委派事项列在最前、负责人为被委派人；私聊只取该 `agentId` 的 `scope='private'` 且不混委派）并显示任务负责人玩偶头像与完成计数；撤掉首页 SideGroup 堆叠、「产物：当前群聊」范围行与底部「空间与工具」三卡；`+` 新标签页只列「任务与事项 / 录音与事件 / Agent 工作区」三项（分别激活 `home`、去重打开 `special:events` / `special:workspace`）；新增 `kind: 'events'` 录音与事件标签（录音导入解析记录 + 简报轮询/录音就绪两个事件源开关），`workspace` 树展示根固定为 Agent 空间 `agents/<id>/`（根标题为 Agent 名，根目录 `SOUL.md`、`MEMORY.md` 排前两位，只展示磁盘真实文件目录、不伪造 `skills/`，不加身份摘要），顶部仅 Agent 选择下拉 + 打开空间目录按钮（`echoTeamOpenDir` 支持 `subdir: 'root'` 映射 `p.dir`）；新 IPC `echoTeamListWorkspace`（channel `echo:team-list-workspace`）入参 `{ agentId }` 只列 `p.dir`，而文件只读读取边界为整个 `点亮灯火/` 目录（`echoTeamReadFile` 的 `subdir: 'workspace'` 分支按相对于 `getEchoDir` 的路径经 `resolveReadableFilePath` 防越界且 ≤256KB，不越出到 `notes/`）；不做用户手动待办（不新增待办输入框/表单/存储字段）；`artifact`/`memory`/`search`/`browser` 旧标签渲染分支保留兼容 | **为什么**：主人批注原首页分组太乱、底部「空间与工具」三卡「不要」，要求第一期只做三个简单独立工具。**非目标**：不做跨会话任务聚合、不改 `Echo.tsx` 左栏 tab 结构、不做 workspace 文件编辑。**回退代价**：UI 与新只读 IPC 回退，无存储迁移（前端对未重启旧主进程降级提示重启） | `EchoSidePanel.tsx`、`echo-side-tabs.ts`、`workspace-tree.ts`、`electron/ipc/echo.ts`、`electron/preload.ts` |
| D40（部分被 D41 替代） | 12-30 | **Echo 左栏侧导字体与缩放收敛（覆盖 D37 中「`--echo-font-scale` 管左栏文字」与旧 15px 图标比例）**：侧导强制无衬线（`font-sans` + 显式 `fontFamily` 思源黑体 / Microsoft YaHei / system-ui 兜底，避免继承 `<body>` 的 `font-serif` 宋体）；「导入录音 / 主对话 / 配置」与专属 Agent 行固定真实 UI 字号 `13px`、行高 `30px`、16px 线性图标（普通行 400、选中与导入录音 500），品牌行 12px normal、分组标签与底部「设置/封面/版式」11px normal、底部图标 14px；`--echo-font-scale` 仅继续驱动资产区/配置页等界面文字，`--echo-body-scale` 聊天气泡正文不变 | **为什么**：原菜单未设无衬线导致继承全局宋体衬线，且 `calc(13px * var(--echo-font-scale))` 在高界面字号档放大到 ~18px 与 15px 图标失调（主人截图反馈）。**非目标**：不改聊天气泡与资产区字号缩放。**回退代价**：纯样式回退 | `Echo.tsx`、`EchoTeamSidebar.tsx`、`SettingsNav.tsx`、`tailwind.config.ts` |
| D41（已锁定） | 12-30 | **Echo 左栏适度放大至 15px 档并去掉左上角小字品牌行（部分替代 D40 尺寸与品牌行约定）**：全屏实测 13px 偏小，主人在全屏 HTML 预览对比 13/14/15px 后拍板选定 15px：`<aside>` 宽 264px、顶部 8px 内边距且无「点亮灯火」小字品牌行，「导入录音 / 主对话 / 配置」与成员行 15px 固定无衬线字（`font-sans` + 思源黑体/雅黑兜底，不随 `--echo-font-scale` 缩放）/ 36px（`h-9`）行高 / 18px 线性图标 / 左右 10px 内边距，分组标签 12px（「＋」14px）、底部「设置/封面/版式」11.5px normal，导入临时进度文字 12px；共享 `SettingsNav` 子项同步 15px/36px（组标题 12px、独立项「卷宗」15px/36px），Echo 设置态「‹ 返回灯火」15px/34px | **为什么**：主人批注「全屏状态下太小了」「左上角这个不要」。**非目标**：不动输入框 composer 与 Agent 编辑器、不动右栏三工具/开关与聊天气泡/资产区缩放。**回退代价**：纯样式回退 | `Echo.tsx`、`EchoTeamSidebar.tsx`、`SettingsNav.tsx` |
| D16 | 12-23 | **会话流按 Codex 完整组件攻坚，不止修单点气泡 bug**：先盘点 Codex/Claude Code/Hermes/OpenClaw 组件并写 docs，再实现乐观消息同 turnId 对账、按会话后台运行缓存、排队消息、`update_plan` 悬挂 Todo、手动/自动压缩、结论出现自动折叠过程为 `已工作` 行；过程压缩只影响模型上下文，不删用户可见 turns；Echo 白名单只读/自有目录写工具不引入逐次审批弹窗 | 详见 `session-flow-design.md`（6 层 28 件清单与交互契约） | 对话页 store / loop / compaction / composer / trace / E2E |
| D6 | 12-22 | **会话形态**：同意推荐多会话方案 | 多会话外壳 + 全局共享画像/事件/待办数据 + 默认钉住主会话「Echo 伙伴」 | 会话存储与左栏 |
| D18 | 12-23 | **记事板 A 交互跳转修正（覆盖旧 PRD 模型标签只读跳设置）**：输入框模型名改为 Echo 内模型切换菜单；「整理一段今天的录音」原地弹素材选择浮层，不直接跳素材页；`+` 从素材库选只挂载到当前输入框、上传音频留在当前页；草稿保留（合并 C 后采用 C 的按会话草稿 `draftsBySession`）；素材专题会话复用 | 用户记事板 A 明确要求并授权 computer use 全按钮检查；设置专属页改造归 D 分支，对话流式状态归 C 分支 | Echo 对话页 composer、素材选择与导航 |
