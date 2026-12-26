---
status: current
verified: 2026-12-26
---

# V1 详细范围、WBS 与风险登记

> 由原《项目总控.md》§3、§5、§6、§7 原文整体迁入（总控只保留里程碑进度，不保留长表）。其中 §3 的 2026-12-26 覆盖说明与历史 V1 红线条目均原样保留。

## 里程碑详细目标与准出标准（由原总控迁入）

| 里程碑 | 阶段/建议时间 | 核心目标 | 准出标准（验收证据） | 状态 | 完成度 |
| --- | --- | --- | --- | --- | --- |
| **M0 方案与真实参考定稿** | 12/22–12/23 | V3 结构与 Muse 三层状态定稿；computer use 采集 Muse 官方与 Codex 实机截图；第一期 PRD 定稿 | 用户确认按 V3 先做并放权第一期；第一期 PRD（含真实截图库）已交付 | ✅ 已完成（2026-12-23 凌晨） | 100% |
| **第一期 · 阶段 A：录音引擎与素材页基准版** | 预计 1–2 天 | 独立 `<学习库>/点亮灯火/` 目录、串行录音引擎（ffmpeg+ASR+轻概览降级）、素材页投放区与 Ideas 式列表、全窗口拖拽 | 有 Key 真转写、无 Key 示例包全链路落盘；默认不自动跑整理；目录隔离测试通过 | ✅ 已完成 | 100% |
| **第一期 · 阶段 B：原生 Agent Loop 与对话页基准版** | 预计 1–2 天 | 原生流式 tool loop（中止补齐 tool 消息）+ 8 工具 + 卷宗同源注入 + 主对话/会话列表 + Codex 式单行折叠与原地展开轨迹 | 真模型多轮工具成功；停止后可续聊不 400；默认原始 JSON 不可见、点击逐层可见；改卷宗后请求包含新文本 | ✅ 已完成 | 100% |
| **第一期 · 阶段 C：配置页 + 全局设置 + 全兼容收口** | 预计 1–2 天 | 配置页技能与上下文两子 Tab（Connectors 式分组容器）、Settings「点亮灯火」分区、画作/版式/语录/控制钮联调、合并验收 | 定向 vitest + `electron-vite build` + `docs:check` 全绿；用户同意后 ff-only 合并并在运行实例验证 | ✅ 已完成 | 100% |
| **第二期：单攻「对话页」精修** | 第一期验收后 | 只改对话页：对照 Muse/Codex 原图打磨消息节奏、伴随头像状态、工具合并与展开动效、composer 与 `+` 菜单、引用浮层 | 对话页视觉核对表逐项通过 + 实机截图对比经用户认可 | 🟡 进行中（方案 A 对话页收敛已在独立 worktree 实现并通过定向单测/构建/隔离浏览器视觉验收，代码已合并本地 main，待启动运行实例实机复核） | 45% |
| **模块化文档与技能上下文底座** | 2026-12-26 | 模块化 docs（删旧不双份）+ 统一摘要库 + 共享变更/diff + 定时/事件触发 | 定向 vitest 171 用例全绿 + electron-vite build + docs:check 全绿；文档无损迁移零旧文件残留 | ✅ 已合并 main（未推远程） | 100% |
| **第三期：单攻「素材页」精修** | 第二期验收后 | 只改素材页：拖拽悬停、队列批量管理、逐句转写阅读搜索定位、材料摘要与重试细节 | 素材页核对表逐项通过 + 真实录音实测 | ⬜ 未开始 | 0% |
| **第四期：单攻「配置页」精修** | 第三期验收后 | 只改配置页：技能编辑/预览体验、上下文与工具分组列表、Schema 查看与交互细节 | 配置页核对表逐项通过 | ⬜ 未开始 | 0% |
| **方向提案 M-EXT：Agent Team（主助理群聊 + 外部 harness 替代自研 loop）** | 待用户在网页三方案中选定后插入排期（方案 1 估算约 9–11 人日 / 方案 2 约 8–10 / 方案 3 约 12–14，含底座估算非实测） | **第一期运行只做 Codex `app-server`**（独立 `CODEX_HOME`，Agent 与用户本机个人 Codex 隔离）；主助理掌管主群聊（主助理与用户均可 @/唤起，子 Agent 不能互唤，靠主助理专属 `invoke_agent` MCP 工具实现）；每 Agent 独立 workspace/产物/记忆空间与专有技能（和原生 Codex 工具技能去重）；Codex 内部 subagent 由 Codex 自管不限制；四家本机历史只读搜索（只看/引用不接管）；删自研 loop 留记忆/技能底座 | 网页选定方案 1/2/3 → 正式锁定 D23 → fake `app-server` 单测与隔离定向 E2E（须授权）+ D5 红线越界测试 + 打包拉起验收全过 | ✅ 核心闭环已完成（合并与主工作区验证见日志） | 100%（方案 1 范围） |
| **交付前冲刺** | 12/31–01/04（与各期穿插预留） | 评测集（引用准确率/防注入/工具恢复）、架构说明文档、彩排与提交 | 01/04 前交付完整材料 | ⬜ 未开始 | 0% |

---

---

## 3. 初期版本 V1 范围红线（先把基础交互调通，再加功能）

| ✅ V1 做（本期承诺） | ⏸️ V1 明确不做（放 V2/V3，防膨胀） |
| --- | --- |
| 激活 `Cover.tsx`「点亮灯火」按钮进入 Echo 工作台（上方 3 标签 `对话`/`素材`/`配置` + 下方常驻主对话与对话列表）；兼容复用画作、换画/版式/字号按钮、文学语录 | 不做独立的「运行详情」页或独立「技能中心」顶级页（合并进「配置」标签页子 Tab）；不改夜航简报结构 |
| 专属独立目录 `<学习库>/点亮灯火/` 存全部产物；**绝不回写** `notes/`、`writing/`、`苏格拉底对话/` 等原有目录 | 「写回学习库笔记」工具（取消原 `create_study_note` 写 `notes/`）；草稿只存 `点亮灯火/drafts/` |
| 完整音频文件上传 + 麦克风录一整段提交（非实时字幕）；ffmpeg 转 16k 单声道 mp3 控制体积 | 边录边转实时流式字幕、打断 barge-in |
| ASR 走 `AsrProvider` 接口：V1 实现 `OpenAI 兼容接口`（硅基流动/Groq/自定义 baseUrl）+ `示例转写包`（无 Key 也能全链路演示）；预留 `火山引擎` 选项位 | 腾讯云声纹录入/生物识别比对（最多 9 人声纹那套） |
| 设置页「点亮灯火 → 模型与语音识别」预留 ASR Key/BaseURL/模型填写与测试连接（Key 用 `safeStorage` 加密存 `~/.studyparlor/asr-key.enc`） | 把明文 Key 写进学习库目录或 `.env` |
| 模型在设置页由用户从 `llmConfigs` 挑选（独立存 Echo 选择，默认跟随当前激活 Kimi `k3.1-pro`；DeepSeek 402 不作默认） | 改动全局 `activeLlmConfigId` 影响夜航简报其他功能 |
| 原生 `assistant.tool_calls` + `role:'tool'` 独立 Echo loop（`parallel_tool_calls: false`、顺序执行、maxRounds=8、超时/重试/中止/防死循环） | 复用 article-assistant 伪装成 user 消息的伪工具循环；并行多工具调用（第一期求稳） |
| 8 个 V1 工具 + **对话内两级展开轨迹**（默认一行灰字状态 → 点开看步骤 → 单步原地展开参数与返回文本，不单独建详情页） | 复用 article-assistant 伪 user 循环；默认摊开 JSON 的工具卡片墙 |
| 夜航简报上下文检索 V1 用轻量内存索引（只扫既定 6 个业务目录，排除 `点亮灯火/`；优先 frontmatter 摘要 + 关键词片段评分） | V1 一上来就对全库 499 篇跑 LLM 全量摘要生成、重型向量数据库（放 V2 懒补齐） |
| 技能中心独立一级入口：8 个手写内置技能（5 上下文 + 3 任务模板）卡片化展示、启用开关、Markdown 预览/源码编辑/恢复默认、试运行、Skill→工具→数据面关系图（由配置自动生成） | V1 定时任务 cron 自动跑技能（任务技能先手动运行，定时触发放 V2） |
| 「对话」标签下方常驻会话列表：固定主对话（「和 Echo 聊聊」）置顶 + 历史/专题对话列表；共享画像、素材与卡片数据 | 自动长期记忆蒸馏算法（V1 只读全局卷宗 + 显式卡片数据） |
| 录音噪音过滤 V1 走「规则预清洗 + 技能指令规范 + `save_event_card` 输出分类（结论/待办/待确认/灵感/忽略说明）」 | 四段 LLM Map/Reduce 跨窗口重管道与独立「已过滤片段恢复」抽屉（放 V2，V1 卡片里先有简版忽略说明） |

---

## 5. V1 任务拆解 WBS（执行勾选表）

> 代码全部在 `../study-parlor-worktrees/echo-poc`（分支 `codex/echo-poc`）实现；首次创建需安装依赖并配置好 `.env`（不提交 Key）。门禁 = 定向 vitest + `npx electron-vite build` + `npm run docs:check`（全量 E2E 不是门禁，绝不自行启动第二个 Electron 实例）。

| 编号 | 任务包 | 优先级 | 状态 | 验收 / 测试证据（完成后填命令与结果） |
| --- | --- | --- | --- | --- |
| T0 | 第一期 PRD 与真实 Muse/Codex 参考截图采集定稿，创建 `codex/echo-poc` worktree | P0 | ✅ PRD/参考已定稿（worktree 动工时创建） | `docs/点亮灯火计划/ref-screenshots/` 11 张原图归档；PRD `docs:check` 通过 |
| T1 | 目录隔离层 `electron/lib/echo/storage.ts`：确保/读写 `<学习库>/点亮灯火/` 子目录，路径防穿越断言，只读检索白名单不含点亮灯火 | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T2 | 类型与 IPC/preload 四层打通：`AgentMessage`、`TranscriptData`、`EchoEventCard`、`TraceBlock`、`EchoSkill` 等类型 + `src/lib/ipc.ts` | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T3 | ASR 适配器 + ffmpeg 转 16k mono mp3 + 进度事件 + 2 份内置示例转写包（混杂会议 / 咖啡馆聊书） | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T4 | **独立录音引擎 + 素材页基准版**：主进程串行队列（ffmpeg 16k mp3→ASR→轻清洗写 json/md→1 次轻量概览摘要 10s 超时降级→`materials.json`）；素材页 Dropzone + **Muse Ideas/Goals 式无框分组列表行**（处理中/已就绪组、行间细线、`显示更多` 折叠）+ 原地展开逐句转写 + 全局拖拽浮层（默认不自动整理） | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T5 | 独立流式原生工具 LLM 客户端（`echo-llm.ts`）：按 index 聚合全部 SSE tool_calls、分离 reasoning/content、重试/超时/Abort | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T6 | Agent Loop `electron/lib/echo/loop.ts`：原生 `role:'tool'` 回传、maxRounds=8 强总结、同参死循环护栏、停止落盘、TraceBlock 事件流 | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T7 | 8 个 V1 工具实现与注册表（详见 PRD §7.2） | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T8 | Echo 骨架（3 标签 `对话/素材/配置` + 常驻主对话与对话列表）+ `Cover.tsx` 点亮按钮 + 画作/版式/字号/换画/设置按钮兼容 + **对话页（空态 Ideas 建议列表+`Quote` 语录、助手无框正文流、Codex 式单行工具行与自动合并汇总、原地两级展开轨迹、Codex 大圆角 composer 内嵌底栏与 `Add` 行式菜单）** | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T9 | 卷宗同源注入（`echo-llm.ts` 复用 `withProfilePrompt` 拼入 `name/profile_text/preferred_topics`）+ 夜航简报轻量检索（5 域白名单、可配置开关、排除 `点亮灯火/`） | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T10 | 「配置」标签页 - 「技能」子 Tab：8 个内置技能卡片、启停、Markdown 预览与源码保存（`点亮灯火/skills/` 覆盖）、恢复默认、去对话试用、`load_skill` 接 loop | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T11 | 「配置」标签页 - 「上下文与提示词」子 Tab：按 **Muse Connectors 分组圆角白容器内行列表** 组织系统提示词 4 行（基础层展开编辑、卷宗只读+跳设置链接、技能索引、安全层）、组装全文干跑弹窗、5 域上下文与 8 工具开关（Connectors 式行开关） | P1 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T12 | **全局 Settings 新增「点亮灯火」一级项**：模型下拉/combobox 选择、ASR BaseURL/模型/Key 保存（`safeStorage`）与测试连接、专属目录打开与统计 | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T13 | 合并与主工作区真机验收：用户同意后 ff-only 合并、定向回归 + `electron-vite build` + `docs:check`、运行中确认点亮灯火可用 | P0 | ✅ 已完成 | 单测/E2E/computer-use 验证通过（详见 §8 2026-12-23 完成日志） |
| T14（第二期先行） | **会话流完整攻坚（bugC）**：源码级 6 层组件盘点文档 + 修复乐观用户气泡消失 + 按会话运行隔离与后台缓存 + 消息排队队列 + `update_plan` 与输入框上方 Todo 面板 + 手动/自动上下文压缩与 `/compact` + 结论出现自动折叠 `已工作 Xs` + 澄清卡可靠恢复 + IME/草稿/历史召回/贴底滚动 + 专项 Electron E2E | P0 | ✅ 已完成（已合并 main，用户实机体验复核中） | 合并提交 `5e74bca`（整合 B 视觉与 D 设置外壳，ff-only 快进 main）；基准文档 `session-flow-design.md`；合并前 B+D+C 集成单测 25 文件 92 用例全绿、合体 Electron E2E 6/6（0 retry）通过；合并后主实例 CDP 实测确认新 preload、新 IPC `echoCompactSession` 与 `update_plan` 工具在线 |
| T15 | 初版全按钮交互审计与异常跳转修复（记事板 A）：Codex 式精简模型列表 + 三档思考强度滑杆、输入框去全局 focus 外环、整理录音原地选素材、挂载/上传留在当前上下文、专题会话复用与浮层收起 | P0 | ✅ 已完成（已整合 A/B/C/D 当前 main，待授权合并） | 定向 vitest 28 文件 119 用例全绿；`npx electron-vite build` 与 `npm run docs:check` 通过；合体 Chromium computer-use 48/48 通过、0 JS 错误、31 张截图人工复核 |
| T16 | **点亮灯火全链路 E2E 体系**：7 个 Echo spec / 45 条用例（原 6 条 + 新增 39 条，其中 1 条 `@real-asr` 默认可选跳过，常规 44 条全跑）；覆盖对话/Composer/思考强度菜单、真实音频转码与 mock ASR 队列/重试/取消/去噪、工具检索与越界拒绝/开关裁剪/失败自纠/401 与 500 重试、4 层提示词/技能 CRUD 与覆盖、全局独立模型与加密 Key/测试连接、版式字号头像与真杀 Electron 重启持久化；仅新增纯 `data-testid` 属性不改 UI 逻辑 | P0 | ✅ 已完成（已 ff-only 合并 main，未推远程） | 定向 vitest 7 文件 42 用例全绿；`scripts/e2e-echo-run.cjs` 隔离构建 `.e2e-out` 后 Playwright 0 retry **44 passed + 1 skipped**；`docs:check` 通过；主 dev 的 `out/` 与真实 `~/.studyparlor` Key 零触碰 |
| T17 | **语音侧技术链路与百炼说话人/语音理解接口准备**（D22）：百炼转写适配器（临时 OSS 上传、异步轮询、speaker_id 映射）+ Qwen-Omni 声学洞察报告自动生成落盘 + 按片段复听原子函数 + 语音侧 3 个 IPC 备好 + 设置页统一一个百炼 Key 与「如何申请 API Key？」弹窗 + 全链路文档；Agent 工具挂载与说话人真名询问留待后续 | P1 | ✅ 已完成（`codex/echo-audio-pipeline`，合并集成中） | 新增 4 个测试文件，定向 vitest 整合最新 main 后 20 文件 / 74 用例全绿；`npx electron-vite build` 与 `npm run docs:check` 通过；文档 `audio-pipeline-design.md`（含给后续 Agent 的工具契约与清单）；未做真实 Key 在线冒烟（需用户填 Key 后实测） |
| T26 | **本地离线语音识别进产品（跨平台、内置安装包、免 Key 免费）+ 配置页双选项切换 + 百炼说明去技术化**（D24）：`local-sherpa-asr.ts` 原生 VAD+SenseVoice 流式转写（afconvert/LGPL ffmpeg 解码、Abort 取消、进度节流、Electron 外部缓冲兼容）；`prepare-local-asr` SHA-256 校验下载模型与 Windows LGPL ffmpeg；`electron-builder` `asarUnpack`/`extraResources` 打包验证（与 `echo-mcp-server.js` 共存）；`EchoSettings` 双单选卡片与百炼人话折叠说明；清理早期 Python 脚本；E2E 遵循 Agent Team 重组适配——不复活已删旧 spec，抽为新 `e2e/specs/echo-local-asr.spec.ts` 并登记 `source-map.json` 与 `e2e-echo-run.cjs` | P1 | ✅ 已完成（已对齐最新 main `9f29c3ba` Agent Team，按用户授权合并回本地 main） | 合并最新 main 后定向 vitest **35 文件 / 139 例全绿**（含桥接契约测试覆盖 `echoLocalAsrStatus` 与全部 `echoTeam*` 通道）；解包版 `.app` 实测模型/许可文本/原生库解包正确；纯 CPU 42.3s 转完 79.5 分钟录音（112.6 倍速）；合并 Agent Team 后定向 E2E **12/12 全过、0 retry**（`echo-agent-team` 5 条 + `echo-local-asr` 3 条 + `settings` 3 条 + `startup-health` 1 条） |
| T27 | **点亮灯火应用/引用价值收口批（1225 价值筛选，D25）**：挂载/取消挂载一致性修复、素材页卡片/待办 UI 出口、卷宗行跳转恢复、T17 声学报告与复听两工具挂载与内置技能联动、工具停用执行层拦截、loop 首次落盘异常收口、W1 真实上传/目录按钮 E2E | P0 | ✅ 已完成（已获用户授权合并至 `main`） | 代码+测试提交 `9bbfccea`；Echo 域定向 vitest **35 文件 / 157 用例全绿（0 跳过，含真 ffmpeg 转码链路；无 `FFMPEG_PATH` 时按基线规则跳过 1 条为 156+1 skip）**；`node scripts/e2e-echo-run.cjs`（隔离 `.e2e-out`、macOS `caffeinate -dims`、`workers=1` 串行、`--retries=0`、`PLAYWRIGHT_HTML_OPEN=never`）**55 passed + 1 skipped（`@real-asr` 默认跳过），6.0 分钟、0 retry、0 残留测试进程、0 系统钥匙串弹窗**（含 10 条新增 E2E 全绿）；`node scripts/docs-status.cjs` ✓ 全部通过（0 error / 0 warning）；改动文件 0 TS 报错（仓库基线未改文件原有 TS 报错未混入） |
| T28 | **对话页方案 A 收敛与右侧浏览器式标签侧栏（D26）**：简报同源透画、气泡消息、单行委派提示进侧栏详情、右上成员头像簇、Hover 换画/字号、去顶部返回/白线/子页签、右侧「概览」+ 标签统合杂项、侧栏开关与 `＋` 对齐 Codex | P0 | 🟡 首轮 56 项与二轮 23 项 R 项均已在分支 `codex/echo-critique-fixes` 修复（累计 120 个新用例）并完成第三轮独立双代理复评：Impeccable **19→21→28/40（Good）**，存活 **P1=0**；分支已合入最新 main `285e5e2`（含 D32），可 `--ff-only` 快进合并，合并授权与最终用户实机复核仍需用户明确给出 | 分支 `codex/echo-critique-fixes`（worktree `../study-parlor-worktrees/echo-critique-fixes`）；三轮证据见 `../verification-screenshots/2026-12-26-critique-*.png`、`-recrit-*.png`、`-r3-*.png` 与 Impeccable 快照 `2026-12-26T16-33-21Z__src-pages-echo-tsx.md` |
| T29 | **技能模块与共享上下文底座（D27–D31）**：六模块 docs 无损拆分搬移并删旧文件；统一根 `.catalog.json`；库内 CODEX_HOME/技能运行时；共享抓取与变更/diff；每日轮询摘要；录音+轮询主群事件卡与非交互回复 | P0 | ✅ 完成（未合并，等用户授权） | 分支 `codex/echo-skills-events`（`8ce23e82e815198696b9b7e18236f6a202a1951a`）；29 文件定向 vitest 171 用例全绿（修正测试断言后复核 4/4 绿）；`npx electron-vite build` 通过；`npm run docs:check` 通过；E2E 按隔离红线未启动 |
| T30 | **不预置 Agent + `create-agent` 技能化对话创建（D32）**：只种主助理；`create_agent` MCP 工具与 `create-agent` 内置技能；原生 `request_user_input` GUI 确认卡（确认/暂不创建）+ 对话直建；实时进列表并初始化私聊入口；非交互轮硬拒 | P1 | 🟡 已获用户授权快进合并本地 `main`（未推远程），待运行态实机验收 | 分支 `codex/echo-dynamic-agent`（rebase 最新 main 后 10 文件 64 用例全绿、build/docs:check 通过）；真 Codex app-server + 本地假 Responses 实测验证 Default 模式开放 `request_user_input`；E2E 按隔离红线未启动 Electron |


| T20（WP1） | Codex `app-server` NDJSON JSON-RPC 客户端、会话进程池（每会话隔离防 `extraRoots` 串台、空闲回收、只杀自身 child PID 树）与运行时路由（native loop 保留兜底） | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案见 `external-agent-plan.md` §7.1–7.2、WP1 |
| T21（WP2） | Echo 工具抽纯函数并包成 stdio MCP server 按 thread `config` 注入（不改用户 `~/.codex/config.toml`）；`developerInstructions` 卷宗/安全映射；沙箱/审批卡/多题澄清与 resume 冲突（archived/unarchive、active writer→Fork） | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案 §2、§7.3–7.6、§8；准出含 `notes/` 越界拒绝测试与 `asarUnpack` helper 拉起验证 |
| T22（WP3） | Agent 导入入口：PATH 水合与命令覆盖探测 + 手动添加；历史会话只读预览与 4 种导入（Codex resume / Fork / Claude→Codex 官方 `SESSIONS` 迁移 / Echo 只读归档）+ 幂等表；导入弹窗 3 Tab 与三处入口 | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案 §3；`externalAgentConfig` 只传勾选 items、迁移前备份预览 |
| T23（WP4） | 本机搜索：worker 增量扫描 Codex/Claude/Echo JSONL（字节偏移+前缀哈希+噪音清洗）、纯 TS 倒排索引（中文 bigram+标识符，免 SQLite 原生依赖）、`repo:`/`path:`、phrase→AND、标题 fit、加权 BM25、防串游标、侧栏搜索 + `Cmd/Ctrl+K` | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案 §4；索引存 `~/.studyparlor/echo-search/` 不进学习库；5 万条 benchmark 与游标一致性单测 |
| T24（WP5） | 技能已启用物化 + `skills/extraRoots/set`（旧版回退提示词索引）+ `/` 显式 `skill` UserInput + `skills/list` 本机技能展示；默认 `点亮灯火/workspace/` 与外部工作区管理；`@` 文件 `fuzzyFileSearch`；Codex `model/list` | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案 §4.8、§5、§6 |
| T25（WP6） | 配置页新增 `Agent` 子 Tab 与上下文载荷预览、fake `app-server` fixture 测试、隔离构建定向 E2E（须用户授权才运行）、source-map 与 PRD/文档收口、打包实机验收 | P0 | ✅ 已完成（方案1，单测+5条E2E+真Codex冒烟通过） | 方案 §11.3；E2E 登记 `echo` group，隔离 `.e2e-out` 与临时 HOME/学习库 |

---

## 6. 风险与阻塞登记

| ID | 风险 / 阻塞 | 等级 | 预警信号 | 对策 | 状态 |
| --- | --- | --- | --- | --- | --- |
| R1 | **用户目前没有百炼语音 Key**：云端说话人分离与 Qwen-Omni 声学洞察/按需复听尚无真 Key 冒烟 | 中 | 测试连接提示未配置百炼 Key；无 Key 时 `listen_audio_segment` 降级文本说明 | 配置页已固定只展示百炼单 Key 与申请引导；无 Key 期间用本地 MLX Whisper 验证导入→转写→时间戳→摘要→工具问答链路（不含说话人标签与声学报告）；百炼协议本身由单测精确 mock 覆盖 | 本地无 Key 全链路验证进行中；云端百炼在线待用户申请 Key 后实测 |
| R2 | Kimi coding 端点在 **SSE 流式 `tool_calls` 分片**（非流式已实测通过）上的行为差异 | 中 | 流式解析出空 name / 残缺 arguments JSON | T5 单测模拟分片并首日写真 API 流式探针脚本验证（`parallel_tool_calls:false`） | 待 M2 首验 |
| R3 | DeepSeek 账户 `402 Insufficient Balance` | 已确认事实 | 误选 DeepSeek 后 402 报错 | 默认用当前激活 Kimi；体检与对话错误直接提示「账户余额不足（402），请到设置页切换模型」 | 已规避 |
| R4 | 学习库目录/文件被误写或自检索污染 | 高（红线） | 工具请求路径落在 `点亮灯火` 外或检索命中自身转写 | 写入函数内置 `assertInsideEchoDir`；检索白名单只列 6 个业务目录；单测专门测越界抛错 | 已纳入 T1/T9 门禁 |
| R5 | 音频文件过大超 OpenAI 兼容 ASR 上传上限（常见 25MB） | 中 | 上传 wav 或超长文件报 413 / file too large | ffmpeg 统一转 16k 单声道 64kbps mp3（10 分钟约 4.8MB）；上传前提示建议 60 分钟内 | 已纳入 T3 设计 |
| R6 | 主工作区并行开发冲突或合并后重启打扰 | 中 | main 被其他线程推进 | 全部改动隔离在 worktree；公共文件改动最小化；合并前对齐 main 并需用户授权 | 持续监控 |

| R7（拟议） | 外接 Codex 后：① 用户桌面端同时占用同一 thread 写锁；② Codex 沙箱默认可读全盘其他普通文件，「写不进 notes」与「读不到机密」边界不同；③ 打包版 MCP helper 在 asar 内加载失败 | 高 | `thread already has an active writer`；外部 shell 越界写请求；打包后 MCP 启动超时 | active writer 不抢锁改 Fork 副本；writableRoots 强校验不含学习库原目录 + `on-request` 审批 + MCP 内部 `assertInsideEchoDir` 硬校验；`asarUnpack`/`ELECTRON_RUN_AS_NODE` 与打包拉起验收 | 已写入提案方案对策，待拍板后纳入 T20/T21 门禁 |
| R8（拟议） | Echo Agent 与用户个人 Codex 会话隔离失败（共用 `~/.codex` 会互相串历史）；DSH `.zstd` 多帧只解出首帧导致 0 消息假空会话；主助理解析文本 `@` 误触发成员或互调死循环 | 高 | Echo 线程出现在用户 Codex 桌面版；DSH 搜索只显示标题；子 Agent 正文含 `@` 就自动运行 | 独立 `CODEX_HOME`（`~/.studyparlor/echo-codex-home`）+ 登录/模型配置受控复制；多帧连续解压器 + 真实多帧 fixture 单测；主助理专属 `invoke_agent` 工具权限 + 服务端角色校验（不解析正文 `@` 触发） | 已纳入 Agent Team 方案硬约束 |

---

## 7. 新增需求进入流程（防口头膨胀）

新想法 → 先判断属于 V1 还是 V2：
- 属 **V2** → 直接记入 PRD「后续版本 Backlog」，不打断当前 V1 WBS。
- 确需进 **V1** → 用户明确拍板 → 在「§4 决策登记表」新增 D10+ → 同步更新 PRD 范围与 WBS → 再进 worktree 写码（TDD）。

---
