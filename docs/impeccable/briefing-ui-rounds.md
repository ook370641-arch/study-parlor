---
status: current
verified: 2026-12-27
---

# 夜航简报 UI · Impeccable 逐轮评审记录

## 评分总览（Trend: 21 → 24 → 28 → 30 / 40）

四轮均为 `Method: dual-agent`（独立 A 设计评分代理 + 独立 B 检测器/浏览器证据代理，互不共享报告；桌面窗口依次或跨独立端口隔离运行）。目标文件均为 `src/pages/Briefing.tsx`（slug `src-pages-briefing-tsx`）。

| 轮次 | 评审代码基线 commit | 正式得分 / 满分 | 评级档位 | P0 / P1 / P2 / P3（A 侧口径） | 认知负荷（8 项未过数） | 评审时的严重问题结论 |
|---|---|---:|---|---|---|---|
| 第 1 轮（初审） | main `285e5e2` | **21 / 40** | Acceptable（20–27） | 0 / 8 / 37 / 5（共 50 条 F1–F50） | 7 / 8（High） | 6 个 P1：报纸版文字隐形、发送键/生成封面被遮、键盘打不开文件、6xl 标题倒挂等 |
| 第 2 轮（复查） | `36dd810`（第 1 批修复） | **24 / 40** | Acceptable（20–27） | 0 / 3 / 22 / 2（共 27 条 N1–N27） | 3 / 8（Moderate） | 评审时 3 个新 P1（N1/N2/N3，含补丁副作用）；随后用 `6ee9090`、`576974c` 当场收口 |
| 第 3 轮（P2 清零后） | `9a161f9`（P2 清零与契约测试） | **28 / 40** | **Good（28–35，70%）** | 0 / 0 / 9 / 5（A 侧共 14 条 C1–C14） | 2 / 8（Moderate，近低负荷） | A 侧 P0/P1 清零；B 侧另检出书章标题叠控件标签、确认弹窗 Enter 风险，进入下一轮确定性补修 |
| 第 4 轮（最新代码终评） | `470f335`（第 3 轮确定性小修后） | **30 / 40** | **Good（28–35，75%）** | 0 / 0 / 1 / 6（共 7 条 D1–D7） | 2 / 8（Moderate） | **P0 = 0、P1 = 0，无严重问题**，满足授权合并条件 |

> **分数与合并代码一致性说明**：第 4 轮评审期间源码与 `out/` 构建全程冻结在 `470f335`。随后只在分支上方追加了本目录文档提交（不改 `src/`、`electron/` 或测试代码），并通过 `--ff-only` 快进合并到本地 `main`，因此**合进 main 的界面代码与第 4 轮 30 分所对应的代码逐字节一致**。合并后的分支顶端哈希可由 `git rev-parse HEAD` 查看；验证命令：`git diff 470f335 HEAD -- src/ electron/`（应为空）。

### 本地完整快照索引（`.impeccable/critique/`，不入库）

- 第 1 轮：`2026-12-26T15-36-01Z__src-pages-briefing-tsx.md`（`Method: dual-agent`，21/40）
- 第 2 轮：`2026-12-26T18-43-36Z__src-pages-briefing-tsx.md`（`Method: dual-agent`，24/40）
- 第 3 轮：`2026-12-27T07-25-06Z__src-pages-briefing-tsx.md`（`Method: dual-agent`，28/40）
- 第 4 轮：`2026-12-27T07-49-46Z__src-pages-briefing-tsx.md`（`Method: dual-agent`，30/40）
## 10 项启发式逐轮分数矩阵

| 启发式 | 第 1 轮 | 第 2 轮 | 第 3 轮 | 第 4 轮（最新） |
|---|---:|---:|---:|---:|
| 1. 系统状态可见性 | 2 | 3 | 3 | 3 |
| 2. 贴近真实世界 | 2 | 2 | 3 | 3 |
| 3. 用户控制与自由 | 3 | 3 | 3 | 3 |
| 4. 一致性与标准 | 1 | 2 | 2 | 3 |
| 5. 防错能力 | 2 | 3 | 3 | 3 |
| 6. 识别优于回忆 | 2 | 2 | 3 | 3 |
| 7. 效率与灵活度 | 2 | 2 | 3 | 3 |
| 8. 美学与极简 | 2 | 2 | 2 | 3 |
| 9. 错误识别与恢复 | 2 | 2 | 2 | 3 |
| 10. 帮助与文档 | 3 | 3 | 4 | 3 |
| **总分（/40）** | **21** | **24** | **28** | **30** |

## 每轮之间做了什么、分数为什么这样变

1. **第 1 轮（21/40，提交 `36dd810` 修复 50 条）**：
   - 第一轮把用户真实 6xl 设定（正文 33px）和真实学习库副本放进隔离 Electron 测试，点名 50 项问题。
   - 修复按 4 个互不重叠文件归属并行提交；用户拍板：保留油画舞台/72% 遮罩/余烬左边线/专辑墙圆角/彩色火焰图标（3A），**笔记留在写作内**不单列来源（4A），字号合并为**「阅读字号」（`briefingFontSize`）+「界面字号」（`writingUIFontSize` 同步 `studyFontSize`）**两个旋钮。逐条销号与桌面大白话 HTML 同步产出。
2. **第 2 轮（24/40，快照在 `36dd810`，其后立即补 `6ee9090`、`576974c`）**：
   - 双字号旋钮真正解耦、报纸版对比度大幅恢复（`low-contrast` 主检出从 74 降到 19），但补丁副作用暴露：变宽后的阅读控件透明外框挡住博客返回鼠标点击与复制按钮、部分窄栏直接套 33px 导致标题倒挂。
   - 随后在 `6ee9090`、`576974c` 修掉这些副作用（预览 `<p>` 实测全部 15px、真实鼠标点返回成功），并如实保留 24/40 不篡改分数。
3. **P2 清零与防回退（`9a161f9`，直接准备第 3 轮）**：
   - 清掉剩余 P2 与第一轮尾巴：无封面兜底标签限在顶部 38%、窄屏右栏打开时列表临时自动收起（不写 localStorage、自动恢复、手动优先）、博客「推荐记录」默认收起成 36px 单行（新批次自动展开）、学习辅助字统一 WCAG 安全色 token、写作助手三件套适配报纸版并避让记事本。
   - 新增 `tests/briefing-p1p2-contract.test.tsx`（颜色对比度、字号阶梯、临时收起、遮挡穿透契约）。第 3 轮因此升到 **28/40 Good**。
4. **第 3 → 第 4 轮确定性小修（`470f335`，第 4 轮评分基线）**：
   - 第三轮 A 的 14 条 C 项 + B 补出的书章标题叠标签/分组按钮假半透明/笔记亮封底遮罩/摘要字号一次性确定性修完：
     - `WritingBoard` 保存状态报纸版高对比 + `role="status"` + 保存失败重试按钮；
     - `ConfirmDialog` 内层 `role="dialog"`、`aria-modal`、`aria-labelledby`、打开聚焦取消、去掉全局 Enter 直接确认、Tab 焦点循环、报纸版浅底；
     - 写作树行动按钮 `tabIndex={-1}` 不占 Tab、容器层方向键、`Shift+F10`/`ContextMenu` 开菜单；
     - 笔记标题 `aria-label` + `sr-only h1`；写作助手 `助手/对照/浏览器` 改 `role="tab"` 规范、发送/停止中文按钮；博客搜索与下拉去掉 `outline-none`；书章标题右侧 `pr-[310px]` 避让阅读控件；
     - 封面与笔记卡底部遮罩加深、博客卡 `minWidth` 210 与日期不折行、空分组去冗余「暂无文章」、学习报告源码剥离头部重复标题、搜索占位半透明、策略按钮去 `v2` 前缀、旁读工具与输入分行。

## 第 4 轮验证与门禁记录

- **定向单元测试**：合并前组合 27 个测试文件 **255/255 通过**；B 侧补充修复后新增与相关 6 文件 **42/42 通过**（另在 P2 批 95 文件中 785/787 通过，仅 2 个为 main 基线既有失败 `blog-collection.test.ts`，已在 main 单独复现确认）。
- **构建与文档检查**：`npx electron-vite build` 通过，`npm run docs:check` 通过；`tsc --noEmit` 仅余 main 基线已有的 5 个历史错误（`DemoNotePopover.tsx:60`、`PinnedNoteDnd.tsx:1`、`scroll-memory.ts:25,26`、`writing-wall.ts:1`），本轮 0 新增。全量 E2E 未跑（按 AGENTS 约定不作为合并门禁，E2E spec 选择器已同步并经 TS 语法编译检查）。
- **第 4 轮实机检测与几何关键数字（B4 独立实测，提交 `470f335`）**：
  - `--cdp` 8 状态全量扫描（扫描前后均验证可见且 1440×900）：主检出 `low-contrast` **0**、`text-occlusion` **0**、`undersized-ui-text` **0**（18 条主检出全为钉死左边线与嵌套容器母题误报）。
  - `--element` 10 次：99 组对比度运行 **0 失败**、`missingVisibleFocusCount` **全 0**。
  - 书章 `<h1>` 与右上控件及「阅读」「界面」标签重叠 **0px²**；确认弹窗初始焦点在取消、Tab/Shift+Tab 困焦、正文按 Enter 不触发确认、Escape 可关；旁读输入宽 **202px**（原 166px）；写作保存重试钮对比 6.57–7.9:1。

## 合并后仍保留的轻微余留项（未阻塞合并）

第 4 轮无 P0/P1 严重问题。按用户「没有严重问题就先合并」的决定，以下 1 个轻微 P2 与 6 个 P3 留待后续低成本打磨：

| ID | 级别 | 现象 | 建议的最小修法 |
|---|---|---|---|
| D1 | P2 | 部分书章正文开头自带与章名同名的 H2，又印一遍 | 渲染章节正文前剥离首个与章名完全一致的 H1/H2 行（不改磁盘原文件） |
| D2 | P3 | 固定 `pr-[310px]` 使极窄 1440 下超长书章标题折 3 行（重叠已为 0） | 按实际控件宽动态留白，或窄屏把标题放到控件行下方 |
| D3 | P3 | 写作保存状态与重试文字固定 10px（对比度已达标） | 改 `text-xs`（12px） |
| D4 | P3 | 博客墙右上裸 `−/+` 缺可见「阅读」标签 | 补可见文字标签或复用 `BriefingReaderControls` |
| D5 | P3 | 写作树弹层菜单可补标准 menu 角色与 `aria-expanded` | 补 `role="menu"`/`menuitem` 与触发钮展开态 |
| D6 | P3 | 笔记左栏每行均可 Tab，长列表 Tab 次数偏多 | 参考写作树加笔记行漫游 tabIndex + 方向键 |
| D7 | P3 | 博客左列表列与右侧墙同时展示分组标题且折叠不同步 | 后续定交互：列表列改纯文章索引或同步分组折叠态 |

## 合并与远程同步说明

- **合并授权与方式**：用户明确指示「没有严重问题就先合并」「收尾合并main」。采用 `git merge --ff-only codex/briefing-p1p2-final` 合入本地 `main`（合入前 main 位于 `5f60d1e` 且工作区干净，分支为线性快进，无 merge 冲突）。
- **远程状态**：本次用户只要求合并、未要求推远程，因此**不执行 `git push`**。合并后本地 `main` 会领先 `origin/main`（远程此前在 `5f60d1e`），桌面大白话 HTML 与汇报中均按此事实如实标注。

## 2026-12-29 方案一外层架构与学术配色统一（分支 `codex/briefing-scheme-a`）

- **外层锁定（方案一：图标坞 + 目录列原位完全收起）**：
  - 三段贴边骨架：`64px 常驻纯图标坞`（`src/components/BriefingIconDock.tsx`，学术底 `rgba(19,14,10,0.42)` + `blur(18px)` + `rgba(232,213,183,0.08)` 右边线）+ `briefing-dir-col`（展开 `256px` / 收起 `width:0; border-right-width:0; padding:0; overflow:hidden`，内部 wrapper 固定 `256px`，学术底 `rgba(26,19,14,0.36)` + `blur(16px)`）+ `flex-1 min-w-0` 主工作区。根容器去掉 `gap-2 p-2` 浮岛缝，保留 `pageStyle` `--briefing-*` 变量、0.72 暗纱与画作透出至 `y=0`。
  - `BriefingSourceSidebar` 不再嵌入简报外层（默认分支原样留给 `Settings.tsx` / `Study.tsx`）；底部设置/并置画框/回封面/主题切换全部迁入图标坞底部 `briefing-rail-controls`。
  - 唯一开关 `briefing-dir-toggle`（PanelLeft SVG）固定在 `left:18px; top:6px`（28×28、圆角 8）槽位，切来源/开合/沉浸全程同一 DOM 引用；快捷键 `Ctrl+B` / `[`（输入框与 contentEditable 豁免）+ `localStorage` `briefing-dir-collapsed` 记忆（默认展开）。
  - 悬停预展 Peek：目录 0px 时悬停 ≥170ms 弹出 `briefing-dir-peek`（`left:68px; top:48px; bottom:8px; width:272px; z-index:40` 浮在主区上方，不改主区宽度），移出共同热区 ≥340ms 收回；点击收起设 `suppressPeekUntilLeave` 直到鼠标离开按钮防回弹；预展点文章打开并收回（常驻列保持收起），「钉住」展开常驻列，`Esc` / 关闭按钮关闭。
  - 列表内嵌方式：学习 `StudySourcePanel embeddedInDirColumn` portal 列表、写作由 `Briefing` 直接 portal `WritingListColumn`（无 `w-14`/`briefing-list-collapsed-label` 残留）、博客/书籍以 `dirListContainer` 外置列表 portal（独立渲染时不传该 prop 保留原 `BriefingListColumn` 行为）；`GuidePopover`、DemoInfo、旁读助理、阅读器、导读面板全部保留。
  - 顶栏（2026-12-29 后续批次已更新）：简报与 Echo 统一恢复 40px 雾面 `AppTitleBar` 拖拽栏（`bg-[#241a13]/90` / 报纸浅暖底，`pr-[138px]` 避让原生三键，`window:sync-titlebar-theme` 同步三键色），◧ 开关 portal 进顶栏左格共享 40px 高度带；`BriefingReaderControls` 改为固定在中间主区顶部文档流工具行右端（不再 `right:148px` 浮动压卡片），按钮造型沿用 `SwapPaintingButton` 圆钮与「字体/界面」胶囊。沉浸模式用 `display:none` 隐藏图标坞与目录列（DOM 节点不重建），`Esc` 或切换阅读对象退出逻辑不变。
- **学术配色统一（记事板 `nmy7jetkdban2`）**：
  - 主操作标准色定为「新学习」同款：`bg-ember`（`#d97757`）实心 + `text-ink`（`#2a1f1a`）深字，WCAG 对比度 5.14:1；写作「＋ 新笔记」由半透明棕底改为该标准色。
  - 选中胶囊统一 `bg-ember/20` + `text-[#f2a487]`（暖陶橙软底 + 暖橙字，对深底对比度 ≥7.8:1）：图标坞来源按钮、写作「文章/仓库/笔记」tab、博客「我的/全部」tab、学习「全部」分组条；去掉 `bg-[#f6e3d3]` 米白块、`bg-[#8a3a22]` 暗棕块与 `border-l-[3px]` 粗橙线。
  - 下拉/排序统一深暖墨 `bg-[#2b2018]` + `border-parchment/15` + `text-parchment`（含笔记来源/排序下拉、导入已读按钮、博客来源下拉与搜索框、博客列表分隔线 `border-slate/30` 改暖色 `border-parchment/15`）。报纸版分支全部保持纸白+墨色+暖棕不变。
  - 契约 token 写入 `BRIEFING_CONTRAST_TOKENS`（`activeCapsuleTextAcademic`、`controlSurfaceAcademic`、`primarySurfaceAcademic`、`primaryTextAcademic`），测试覆盖于 `tests/briefing-scheme-a.test.tsx` 与 `tests/briefing-p1p2-contract.test.tsx`。
