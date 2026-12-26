---
status: historical
---

> 拆分来源：原《初期版本PRD与设计稿》。第一期验收清单历史快照（由原 PRD §11 原样搬移）。原始章节正文逐字保留。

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
