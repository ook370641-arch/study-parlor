---
status: current
verified: 2026-12-26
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

- 模型与推理档沿用 Echo 独立设置，可「使用夜航简报的全局模型」，全局 `activeLlmConfigId` 不被 Echo 私自篡改。LLM 调用元数据 `listModelsWithCredentials` 与模型能力解析见 `electron/lib/echo/model-catalog.ts`。
- ASR Key 用 `safeStorage` 加密存库外 `~/.studyparlor/asr-key.enc`，设置页只回显掩码/状态，完整 Key 不进 `settings.json`。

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
