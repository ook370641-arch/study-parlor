---
status: current
verified: 2027-01-01
---

# Agents 模块 · 身份、三空间、记忆与技能分配

## 1. 核心模型与库内存储（D28）

- 「Agent」是长期身份，「会话线程」是 Codex 上下文句柄。成员有私聊与主群成员两条隔离 thread（共享人设、记忆与技能子集），底层原生 rollout 存放在学习库内 `<学习库>/点亮灯火/runtime/codex-home/sessions/`。
- 每个 Agent 在 `<学习库>/点亮灯火/agents/<agentId>/` 拥有完整自包含目录：
  - `agent.json`：配置（`name, avatarId, specialty, isMain, model, reasoningEffort, soul, skillNames, permissionPreset, includeGlobalProfile` 等）。
  - `SOUL.md`：人设与角色约束；`MEMORY.md` + `memory/<topic>.md`：长期记忆索引与主题事实。
  - `workspace/`（工作区 cwd）、`artifacts/`（产物空间）、`memory/`（记忆空间）。
- 主群卡片、消息序号与 thread 本地状态在 `<学习库>/点亮灯火/rooms/` 与 `<学习库>/点亮灯火/team-threads/`。Agent 配置和会话均随学习库走，不再依赖用户级目录存放 Echo 会话配置。
- 成员除专属 `room` thread 与近期公开消息增量外，还会把用户在主群 @ 自己、以及主助理委派给自己的记录压缩写入 `memory/room-mentions.md`（最近 32 条、上限约 5KB，随 `getAgentMemoryBundle` 自动注入长期记忆），并提示模型对重要结论/偏好用 `save_memory_note` 提炼进主题记忆。主助理主动事件非交互轮调用 `invoke_agent` 时，成员子轮继承 `nonInteractive`（审批拒绝、追问跳过、禁建 Agent）。

## 2. 权限、技能与默认成员（D32）

- 主助理固定存在（`main-assistant`）且不可删除，只有主助理拥有 `invoke_agent`；子 Agent 不能互叫或反向唤起主助理。用户 @ 具体成员时直接唤起对应成员，不经过主助理。
- **不预置其他成员**：`ensureTeamSeed` 只初始化 `main-assistant`，原 `starterAgents()`（资料专家 / 写作专家）与 `.seeded-v1` 逻辑已移除；已落盘的存量成员保留不自动删，用户可在编辑器手动删除或对话中建新成员。
- 每 Agent 通过 `skillNames` 勾选技能子集；Team 线程物化前统一经 `teamSkillNamesForAgent` 附带内置基建技能 `create-agent`，再交 `materializeThreadSkills` 写入启用且选中的技能（不修改用户 `agent.json` 的勾选值，技能页手动停用 `create-agent` 仍会阻止物化）。新建主助理默认 `skillNames` 也含 `create-agent`。
- 已持久化的老主助理 `agent.json` 不会被重写 `skillNames`（运行期物化自动附带 `create-agent`），其他勾选保持不变。
- **对话动态创建成员**：新增 Team MCP 工具 `create_agent`（对 `main` 与 `member` 开放，供主群与私聊确认后执行），调用 `upsertAgent` 落盘 `agent.json` / `SOUL.md` / `MEMORY.md` 后广播 `agents`、`thread_update`（私聊初始化）、`artifacts`、`memory_files` 事件，前端 `echo-team` store 实时刷新列表并立即可点进私聊。创建流程遵循 `create-agent` 技能：独立领域提议或对话直建、默认先经 Codex 原生 `request_user_input`（`message_user` 命名空间）弹 GUI 确认卡（「确认创建」/「暂不创建」）；Echo 线程 config 注入 `'features.default_mode_request_user_input': true` 保证 Default 模式向模型开放该工具；非交互轮（主动事件/委派子任务）由 `team-engine.ts` 在服务端按 `nonInteractiveThreadIds` 硬拒绝。

### 重置边界与首次进入引导

- **重置边界（回到首次进入）**：记事板「重置灯火数据」整棵清空 `<Echo>/agents/`（不循环调 `deleteAgent`），下次 `listAgents` / `ensureTeamSeed` 仅重建纯默认主助理 `main-assistant`，子 Agent 与主助理旧记忆/产物不恢复。同时按 `getEchoCodexHome`（含 `ECHO_CODEX_HOME` / override）清理 `sessions/`、`archived_sessions/`、`history.jsonl`，并同步清理 legacy `~/.studyparlor/echo-codex-home` 这三项回填补源（防止下次进入拷回旧会话）；保留 `auth.json`/`config.toml`、sqlite/锁文件、模型/语音配置、技能与提示词、`briefing-sync.json`、A 社后台摘要基线、`.profile.json` 与学习库数据。重置由 `reset-state.ts` 维护 epoch 与 `isEchoResetting()`：Team `close()` 中止全部活跃 turn、取消 pending 审批并封死旧实例 emit/落盘，Ingest/声学洞察写盘前校验 epoch，重置期间拒绝新 ingest 与新 turn，并短暂抑制旧 inflight 简报主动事件注入。
- **首次进入纯对话流开灯（D49）**：主群由真实 Codex 主助理通过 `update_onboarding` 与共享 `update_people_glossary` 自然聊天推进称呼、助手名字、头像与熟人介绍；不弹窗、不建帮手（D32 不变）。状态只存 `<学习库>/点亮灯火/onboarding.json`，`mode='all'` 重置回全新 `pending` 并保留 `people.json`；首次 pending 进主群幂等追加一条本地开场白，不读旧 localStorage 标记。

## 3. 原始方案文档

完整 Agent Team 设计、Q1–Q13 拍板记录、技能去重表、三空间设计与三方案选型对比保留在 [`agent-team-design.md`](./agent-team-design.md)（`status: current`；方案 1 已落地，方案 2/3 为历史备选记录）。

## 本模块已锁定决策

本模块范围内的产品/技术决策正文只维护在这里；项目总控只引用进度，不复制本表。

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D49（已锁定，2027-01-01 老板拍板） | 01-01 | **Echo 开灯改为纯主群对话流，废除三卡弹窗与 localStorage 标记**：① 删除 `EchoOnboardingModal`、挂载/手动「新手三步」入口与 `studyparlor.echo.onboarding.v1` 读取；状态原子写 `<学习库>/点亮灯火/onboarding.json`（`EchoOnboardingState`：`status/userConfirmed/assistantConfirmed/avatarConfirmed/ownerAliasesConfirmed/peopleOffered/openingMessageId?/startedAt/completedAt?`）。② 开灯期主群外观与普通群聊一致、输入框始终可输入发送，由真实 Codex 主群模型语义理解推进，严禁前端正则解析名字推进假流程；首次 pending 进主群由主进程 `ensureOnboardingOpening()` 幂等追加一条固定本地开场 agent 消息（用 `openingMessageId` 防重，保留房间全部历史、不调模型）。③ 唯一新增 MCP `update_onboarding`（8 个可选字段，`additionalProperties:false`，仅 main 常驻、非交互拒绝）：`userName` 走 `loadProfile/saveProfile` 写 `<学习库>/.profile.json.name` 并保留画像其他字段、同步前端内存 profile；新增可选 `.profile.json.aliases`（string[]，trim 后 1–20 字、去重、最多 10 个；`loadProfile` 白名单读取，`saveProfile` 对未传 aliases 做合并保护使设置页只改 name 不丢 aliases）专存「录音里别人怎么称呼老板」，与 `.profile.json.name` 的助理日常称呼分开；在头像确认后、熟人环节前单独一条气泡问（定稿话术「刚才那个名字是我平时怎么叫你；但到了开会录音里，别人一般怎么喊你？比如叫大名、「许总」…回一句「就这个」就行。」），给称呼传 `ownerAliases` 数组、说「就这个/跟刚才一样/也就叫某」传 `[userName]`、明确跳过传 `[]`，三者都把 `ownerAliasesConfirmed` 置 true（未传不置 true），模型拿到成功返回后再接熟人环节；老 completed 文件缺字段回填 true、pending 有非空 profile.aliases 回填 true；`assistantName` 走 `upsertAgent` 同步 `agent.json` 与 `SOUL.md` 的 `<!-- echo-identity:start -->`/`<!-- echo-identity:end -->` 受管身份块（幂等替换、不动块外手写 SOUL）；`avatarId` 限 8 内置并清 `avatarPath`，`avatarPath` 校验扩展名/≤5MB 后转 256×256 webp 存 `agents/main-assistant/avatar.webp`，`agent.json` 增可选 `avatarPath`；`complete:true` 硬校验 `userConfirmed && assistantConfirmed && avatarConfirmed && ownerAliasesConfirmed && peopleOffered`，缺项返回中文 `missing`，完成后改身份/头像保持 completed。变更经 `echo:onboarding-changed` 广播给所有窗口（MCP 内部更新亦立即推送）并同步 agents 列表。④ 人名/别名/关系写入共享 `people.json`，模型用共享 `update_people_glossary`（默认顶层 `action:'upsert', name, aliases, note`，多人多次调用或 `entries`，改名纠错 `action:'rename', from, to`），`update_onboarding` 不另建词表。⑤ 百炼即时热词按 `[...profile.aliases, ...peopleNames]` 顺序去重取前 50（weight 4）；每轮 `promptText` 前缀依次注入 `<identity_context>`（每轮含非交互轮，带最新双方名字及「老板在录音里被他人称呼为」aliases 行）+ `<onboarding_state>`（仅 pending 主助理交互轮，快照+自然聊天契约，收尾由老板亲口说好了）+ `<people_glossary>` + `<owner_facts_confirmed>`，互不重复覆盖，规避 Codex `thread/resume` 旧 developer 缓存。⑥ D45「不做老板身份卡表单」继续成立：仅称呼在对话里经老板亲口确认写 `.profile.json.name`，其余老板事实仍按 D46 录音证据候选 + 老板确认；D32 不预置/不自动建子帮手；D28 除明确授权的 `.profile.json` 与库内 `点亮灯火/` 外不外写。 | 老板要「像初次合作搭档自然聊天」，非线性、可跑题、可改口，不要表单感；身份与头像文件留 Echo 目录，改名走唯一写回 | `electron/lib/echo/onboarding.ts`、`team-engine.ts`、`team-instructions.ts`、`agent-store.ts`、`echo-tool-catalog.ts`、`reset-data.ts`、`Echo.tsx`、`EchoTeamRoomMain.tsx`、`EchoAvatar.tsx`、`src/store/echo.ts` |
| D23（已锁定） | 12-24 | **拟议：外接本机 harness 替代自研 Agent loop，做「主助理掌管群聊 + 新增 Agent 固定窗口」的 Agent Team**：第一期运行只做 Codex `app-server`（独立 `CODEX_HOME` 与用户个人 Codex 隔离）；主助理和用户可 @/唤起成员，仅主助理有 `invoke_agent` 委派工具，子 Agent 不互唤；Codex 内部 subagent 信任 Codex 自管不限制；每 Agent 独立 workspace/产物/记忆空间与专有技能（与原生工具技能去重）；四家本机历史只读搜索（Q6B 只搜看引用）；删除自研 loop、保留记忆/技能底座 | 用户已选定方案 1（明牌群聊+委派可见），补充硬要求：主助理在聊天气泡里必须明确显示醒目的 `@成员名`，让用户一眼看到艾特了谁。执行环境：分支 `codex/echo-agent-team`、worktree `../study-parlor-worktrees/echo-agent-team`；全代码开发中 | 待用户选定方案并回复 `确认执行`/`按此实施` 后才建 worktree 改代码；尚未拍板前不改现行代码状态 |
| D32（已锁定） | 12-26 | **不预置 Agent + 技能化对话创建（GUI 确认卡方案）**：初始仅保留主助理，移除资料专家/写作专家自动种入；`create-agent` 做成内置技能并实时挂载；用户也可直接对话要求建 Agent；创建后实时进左侧列表、注册进团队并展示私聊入口 | 用户明确选「备选」GUI 卡片确认（比纯对话确认更便捷）；确认复用 Codex 原生 `request_user_input` 与现有 `ClarifyInline` 澄清卡（`确认创建` / `暂不创建` 按钮），未选确认或非交互轮绝不创建；存量成员不静默删除；`invoke_agent` 仍严格只归主助理 | `agent-store.ts`、`builtin-skills.ts`、`mcp/tools-defs.ts`、`skills-mounter.ts`、`team-engine.ts`、`team-instructions.ts`、`tool-defs.ts` |
| D46（已锁定，2026-12-31 老板拍板） | 12-31 | **老板长期事实「候选 → 老板确认 → 注入」确认制，与 Agent 私有记忆及 Codex 原生记忆彻底分离**：① 存储在 `<学习库>/点亮灯火/owner-facts.json`（`EchoOwnerFact`：含 `topicKey`、`fact`、`category`、`status: pending/confirmed/rejected`、`evidence:{recordingId,startSec,quote}`、`confirmedAt`、`supersedesId`），绝不写 `notes/`；② 由 `save_event_card.memory_candidates` 提交，`evidenceQuote`/`startSec` 必填且服务端核验该 quote 为转写真实原文（规范化去标点空白全半角、相邻同 speaker 拼接，±60s 窗口后整篇容错），核验通过写为 `pending` 并按 `topicKey+规范化 fact` 去重；③ 同一 `topicKey` 确认新 fact 时移除旧 confirmed 并在新记录上记 `supersedesId`；④ `buildAgentDeveloperInstructions` 在 `# 你的长期记忆` 旁新增 `# 关于老板的已确认事实`（仅 `status==='confirmed'`，预算 8000 字符按整条截断，无确认不输出空标题），对事件轮与日常对话轮同时生效；⑤ 与 Agent 私有 `save_memory_note`（记 Agent 自身协作经验）分工，**Codex 原生自动记忆强制关闭**：`prepareEchoCodexHome` 每次确保 `config.toml` 的 `[features] memories=false`、`[memories] generate_memories=false / use_memories=false`；⑥ IPC 固定通道 `echo:owner-facts-list`（返回全部未删除项含 pending/confirmed/rejected，前端自行 filter）、`echo:owner-facts-set-status`（`(id, 'confirmed'|'rejected')`）、`echo:owner-facts-delete`（`id`），变更均推送 `echo:organized-changed`；重置灯火数据时同步清空 `owner-facts.json` | 防幻觉三道闸：原话证据服务端校验、候选未确认不进 prompt、原生未审核自动记忆关闭 | `src/types/echo-owner-fact.ts`、`owner-facts.ts`、`transcript-quote.ts`、`tools.ts`、`team-instructions.ts`、`codex-home.ts`、`reset-data.ts`、`ipc/echo.ts`、`preload.ts` |
| D47（实机验收补强，2026-12-31） | 12-31 | ① 已确认老板事实除 developer 区块外，每轮 `turn/start` 的 `promptText` 前同步前置 `<owner_facts_confirmed>`（`buildOwnerFactsTurnContext`），修复 Codex `thread/resume` 复用旧 developer 导致确认后追问仍读旧记忆的问题；② 同一 `topicKey` 已被 `rejected` 忽略的候选不再重复生成 pending，避免重跑换措辞反复冒出；③ 引导模型主动挑 1–5 条关于老板的稳定事实候选（pending 由老板在右栏把关），右侧「任务与事项」展示事件卡+待办+事实候选（不做老板身份卡表单） | 实机测到：只做 developer 注入在 resume 后漏注入、忽略后重跑又冒出 | `team-instructions.ts`、`team-engine.ts`、`owner-facts.ts`、`echo-tool-catalog.ts` |
