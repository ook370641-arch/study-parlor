---
status: current
verified: 2026-12-26
---

# Delivery 模块 · 执行计划、范围边界与交付决策

本模块承载详细 WBS、历史范围红线、风险登记、防膨胀流程与交付/验收类决策；宏观进度快照只看 [`../项目总控.md`](../项目总控.md)。

## 交付与验收决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D8 | 12-22 | **高光顺序**：同意 A → B → C | A 混杂录音过滤溯源打头阵；B 模糊记忆跨库串联夜航简报第二击；C 灵感扩成草稿收尾（草稿存 `点亮灯火/drafts/`） | 示例语料与演示脚本 |
| D9 | 12-22 | **初期版本节奏**：初期版本简单点，先把基础交互调通，再加功能 | 严格执行 §3 范围红线；新需求先评估进 V1 还是 V2 | 项目管理 |
| D13 | 12-23 | **界面参照真实成熟实践、分期逐页精修**：第一期先只采集截图与更新 PRD（不直接写代码）；后续按 对话页 → 素材页 → 配置页 一个一个精修。界面参照 Muse 与 Codex 真实截图，禁止自创涂抹 | 已归档 `docs/点亮灯火计划/ref-screenshots/`（Muse 官方 8 图 + Codex 实机 3 图）并写入 PRD §4；修正认知：真实 Muse 助手也是浅灰气泡，桌面端采用 Codex 无框正文流 + Muse 顶部伴随状态 | UI 实施纪律与排期 |
| D15 | 12-23 | **用户闭环补强要求**：Agent 完整闭环（澄清组件、工具调用、skill 触发、运行态显示、会话管理、已有摘要与渐进式披露）+ 引擎能用 + 补 E2E 与 computer use 实机点测 → 推远程；关机脚本以安全为第一（调研与执行方案已记录） | 新增 `ask_user_question` 暂停/恢复澄清机制与 UI 澄清卡；会话支持重命名/删除（主会话保护）；长录音超 16MB 自动分段偏移拼接；E2E `e2e/specs/echo-lamp.spec.ts` | 第一期完整交付验收 |
| D21 | 12-24 | **点亮灯火全链路 E2E 建设原则（用户 grill 后拍板）**：实现优先以最新代码为准（偏差记录报告不擅改产品形态）；按代码模块拆细粒度 spec 对齐夜航简报；素材走「真 WAV + 真 ffmpeg 转码 + 本地 mock ASR HTTP」并预留 `ECHO_E2E_REAL_ASR=1`（`@real-asr`）真 ASR 切换；E2E 使用独立 `.e2e-out` 构建与临时 USERPROFILE/config/学习库，绝不覆盖 `out/` 或真实加密 Key | 夜航简报式多 spec + source-map 分组定向；适配快速迭代期按实现断言，记录产品偏差清单供用户后续拍板 | `e2e/specs/echo-*.spec.ts`、`scripts/e2e-echo-build.cjs`、`scripts/e2e-echo-run.cjs`、`e2e/source-map.json` |
| D25 | 12-24 | **点亮灯火价值筛选批次（用户对 1225 计划拍板「有价值才做」；编号定 D25/T27：避开 `agent层` 主工作区未提交提案占用的 D23 与拟议 T20–T25，以及 `语音层` 分支已登记的 D24/T26）**：① 修「挂载/取消挂载」引用一致性（点 × 真正从 `session.materialIds` 移除并落盘、挂载替换不累加、发送按当前界面挂载同步、重进会话不复活）；② W2c-1 整理卡与录音待办落地「素材」页底部「整理产出」Muse 轻量行列表（不混用 `EchoPlanPanel`）；③ 恢复 PRD §8.1 卷宗行内链接「去 设置 → 卷宗 修改」（调 `gotoSettingsSection('profile')`，与侧栏左下唯一设置入口不冲突）；④ 挂载 T17 `get_audio_insights`（仅读本地已生成报告，未生成指引复听而不自动烧全篇分析）与 `listen_audio_segment`（≤600s 复听，返回参考逐字稿防编造）工具，补齐内置技能 `tools` 与 `buildMaterialExtra` 素材状态/工具说明；⑤ W2a 工具执行层 `disabledTools` 二次拦截 + W2b 首次落盘进 `try` 保底 `turn_error`；⑥ W1 E2E 专用弹窗/打开目录接缝与真实按钮 E2E。**明确不做**：W3 共享实例提速（对产品零价值且有串扰风险）、W4 真人声样本二进制（无 Key 无法验证且 T17 后通道已变）；说话人真名主动询问继续按 D22 延后 | 用户确认「只要它们有价值就做」，并要求先逐项讲清应用/引用价值；合并 main 仍需单独授权 | `loop.ts`、`tools.ts`、`tool-defs.ts`、`builtin-skills.ts`、`ipc/echo.ts`、`session-store.ts`、`store/echo.ts`、`EchoComposer.tsx`、`EchoMaterialsPanel.tsx`、`EchoOrganizedSection.tsx`、`EchoConfigPanel.tsx` |
