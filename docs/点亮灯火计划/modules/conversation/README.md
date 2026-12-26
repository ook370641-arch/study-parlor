---
status: current
verified: 2026-12-26
---

# Conversation 模块 · 对话页、消息流与事件卡

## 1. 模块边界与入口

- 页面入口：`src/pages/Echo.tsx`（`对话 / 素材 / 配置` 三标签），主对话团队视图在 `src/components/echo/team/EchoTeamRoomMain.tsx`，左栏 `EchoTeamSidebar.tsx`、右侧统一容器 `EchoSidePanel.tsx`；渲染侧状态在 `src/store/echo-team.ts` 与 `src/store/echo.ts`。
- 本模块只决定**消息、委派、轨迹、审批卡和主动事件在界面上怎么出现**；如何执行 Codex turn 见 Runtime 模块，主动事件何时产生与排队见 Skills 模块。

## 2. 现行视觉与交互基准

- D26 现行界面基线与第一期对话页原始规格已逐字搬入 [`prd-conversation.md`](./prd-conversation.md)：学术版与夜航简报共享 `AcademicStageBackdrop` 透画层、对话主区透明不叠黑罩；52px 单行顶栏与成员头像簇；助手暖暗磨砂气泡、用户右对齐暖陶气泡；委派收成一行胶囊点开右侧工作记录；右侧标签页集合按聊天目标隔离；学术/报纸双版式结构一致。
- 会话流生命周期、6 层 28 组件盘点与状态契约完整保留在 [`session-flow-design.md`](./session-flow-design.md)。

## 3. 主动 Agent 事件卡（本轮 D31 新增）

- 主群流中 `TeamRoomItem.kind === 'event'` 走专门的 `renderEventItem` 分支，测试标识 `data-testid="echo-room-event-card"`。
- 卡片内容：
  - 类型徽标：`↻ 简报轮询事件` 或 `◉ 录音文件事件`。
  - 右上角状态（`echo-room-event-status`）：`排队待处理` / `主助理处理中…` / `已回应` / `处理出错`（映射 `eventStatus`）。
  - 标题、摘要与变更 chips（新增 `+`、修改 `~`、移除 `−`，最多平铺 6 个标题）。
  - 简报类事件提供「查看修改前后 diff ›」按钮（`echo-event-diff-toggle`），点击调用 `ipc.echoBriefingDiff` 拉取前后 diff 并显示在 `<pre data-testid="echo-event-diff-box">`，再次点击收起。
- **不是伪造用户发言**：事件前后不会插入 `kind:'user'` 气泡；主助理的思考、工具调用和最终回复沿用正常助手气泡与轨迹卡呈现，用户可像普通对话一样停止或继续追问。
