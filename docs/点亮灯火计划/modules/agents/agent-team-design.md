---
status: current
verified: 2026-12-26
---

# 点亮灯火 · Agent Team 方案（Codex Harness 优先 + 主助理群聊 + Echo 管技能/记忆/工作区）

> 实施状态更新（2026-12-26）：方案 1 已合并 main 并落地于 `electron/lib/echo/team/`；原头部「待选」表述作废。下文方案对比与 WBS 原文保留作设计依据，执行现状以模块 README 与代码为准。

> 日期：2026-12-24 ｜ 状态：**方案待选（用户在网页三方案中选定交互/调度形态后实施）** ｜ 关联文档：`external-agent-plan.md`（前序 Orca/Codex 协议核查）。
> 本文基于 `/grill-me` 第一轮用户回复整合并扩写。用户已明确要求先把方案写进 `docs/` 并制作三方案网页供选择；**在选定方案并明确授权实施前，不改 `src/` 与 `electron/` 业务代码**。

---

## 0. 一句话定位

点亮灯火（Echo）**不再自研 LLM 推理工具循环**，改为借用本机 **Codex CLI（`codex app-server`）** 作为第一版唯一运行 harness；**人设、专有技能、长期记忆、工作区、产物空间**全部由 Echo 持有和管理；**主助理掌管主对话群聊**（主助理可以唤起/委派其他 Agent，用户也可以 @ 其他 Agent），左栏在固定主群聊下方给每个新增 Agent **固定一个专属聊天窗口**；Codex 内部的子代理能力由 Codex 自己管理、Echo 不做限制。

---

## 1. 用户拍板记录（Grill 第 1 轮结论汇总）

| 题号 | 用户选择 / 原话要点 | 方案落地解释 |
| --- | --- | --- |
| **Q1** | 其余都同意（默认 A：身份与线程分离） | 「Agent」是长期身份（人设/技能/记忆/三个空间）；「会话线程」是对话上下文句柄。每个 Agent 私聊与它在主群聊里的活动上下文隔离、互不刷屏污染，共享同一份人设、技能和记忆库 |
| **Q2** | A + 补充：**「有一个主助理掌管主对话群聊，它可以艾特其他 agent，用户也可以艾特」** | 主助理固定存在、不可从群聊删除；无 @ 消息默认主助理接话。主助理可通过正式委派机制唤起群成员；用户也可以直接 @ 任意成员点名回应 |
| **Q3** | 默认 A | 有 `@成员` → 只让被点名的成员回应（支持一次 @ 多个）；无 @ → 主助理（可切换固定回复者 / 全员 / 仅 @ 模式）；群内成员显示名强制唯一（消歧，Orca 也有 `groupMentionAmbiguous` 限制） |
| **Q4** | 提议先只装 Codex，问「你觉得呢？简单一点」 | **采纳（本文推荐并已确认这是最优取舍）**：第一期聊天运行 harness **只做 Codex `app-server`**，砍掉 Claude stream-json、DSH ACP、Pi jsonl-rpc 三套运行时适配的复杂度。四家本机历史搜索做成只读插件式解析器（见 §5） |
| **Q5** | 不用管 | 不在本机安装 Pi；Pi 仅保留只读搜索解析器规格与模拟 fixture 测试 |
| **Q6** | **B** + 补充：**「这里面的 agent 都是独立的，和我本机 codex 无关」** | 本机搜到的四家个人历史会话**只做全文搜索、只读预览、手动引用/作为上下文材料**，不做原生接管续聊。Echo 内各 Agent 的对话运行使用 **Echo 专属隔离 `CODEX_HOME`**，线程落盘不进用户个人 `~/.codex/sessions`，互不可见（详见 §4.2） |
| **Q7** | 没理解，要求看 Codex 子代理怎么处理 | 已查清（源码 + 本机真实文件实证），见 §3：默认列表只列根会话，子代理 rollout 默认不进主列表但可筛选；Echo Agent 窗口里 Codex 内部子代理折叠成「子任务」轨迹展示 |
| **Q8** | **A** + 补充：已有技能库和工具库，看原生 Codex 有哪些工具和技能，**避免重复载入** | 每 Agent 勾选专有技能子集；对照 Codex 0.155.1 原生工具与 `.system` / 本机技能做了去重表（§6），Echo 不再重复提供 `web_search`、`update_plan`、`ask_user_question`、`load_skill` |
| **Q9 / Q10** | **Q9A** + 补充：每个 Agent 都要有自己的 **workspace、产物空间、记忆空间**；Q10 也是 **A** | 每个 Agent 拥有三个独立物理目录：工作区（cwd）、产物空间（给用户看的报告/草稿/导出物）、记忆空间（`MEMORY.md` + 主题记忆文件），全部位于 `点亮灯火/` 内（或用户显式绑定外部项目目录作为 cwd 时，产物与记忆仍留在 `点亮灯火/agents/<id>/`） |
| **Q11** | **A** | 群聊内一次触发多个 Agent 时按顺序**串行接力**（后答者能看到前面刚发的内容）；不同 Agent 私聊窗口之间最多 **2 个并行**运行，其余排队可取消 |
| **Q12** | **只有主助理可以唤起其他 agent** | 用**工具权限隔离 + 服务端强制校验**实现（不靠提示词软约束）：仅主助理的 Codex 会话挂载 `invoke_agent` MCP 工具；子 Agent 的 MCP 配置里**没有**该工具，服务端也校验调用者角色。子 Agent 不能互唤，也不能反向唤起主助理形成循环；主助理单轮委派次数设预算上限（默认 6 次/轮，可配置） |
| **Q13** | 同意；问「换 harness 影响大吗？Orca 就可以换」 | 影响小，支持**所有 Agent 切换 harness**（Orca 机制与我们的外置三空间原理见 §7）。第一期运行时仅 Codex，接口与数据结构按可切换 harness 设计 |
| **Q14** | 默认 A | 所有权限审批与提问都在 Echo 内弹卡适配；**删除自研推理 loop 代码**，保留并改造记忆/技能/上下文/会话存储底座；写作助手与博客旁读 loop 不动 |
| **Q15** | 默认 A | 继承模型 provider 与认证配置；技能只加载 Echo 给该 Agent 分配的部分（屏蔽非授权外部技能目录），MCP 默认只挂 Echo 专属 MCP（本机全局 MCP 作为默认关闭的开关） |
| **Q16** | **「除了子 agent，我们相信 codex 可以管理好自己的子 agent 我们不做限制」** | 区分两层：**Echo 群成员层**只有主助理能唤起其他成员（Q12）；**Codex 进程内部的 subagent**（`spawn_agent` / `collab` 等原生多代理能力）**完全放开、信任 Codex 自己管理**，Echo 不做禁用或裁剪 |
| **Q17** | 默认 A | 原生支持 fork 就用原生（Codex 有 `thread/fork`）；无原生 fork 的未来 harness 降级为「新会话 + 背景摘要」并如实标注 |

---

## 2. 为什么第一期运行只做 Codex（回答用户「你觉得呢？」）

**明确赞同用户先做 Codex 的提议。** 原因有三：

1. **协议成本极不对称**：四家运行 harness 是四种完全不同的底层协议——Codex 是 `app-server` JSON-RPC，Claude 是常驻双向 `stream-json`，DSH 是 ACP + 每会话动态写 Cordis patch 插件控沙箱/人设，Pi 是私有 `jsonl-rpc` + 会话文件路径句柄。同时做四套意味着中止、恢复、审批、模型切换、上下文压缩全部要写 4 份不同状态机，而多 Agent 群聊会把这个复杂度再乘 3。
2. **Codex 一家已具备 Agent Team 需要的原生地基**：
   - `thread/start`、`thread/resume`（`developerInstructions` 每次可传）、`thread/fork`、`turn/steer`（中途插话）、`turn/interrupt`、`thread/compact/start`；
   - `skills/extraRoots/set` + `skills.config` 精细控制技能目录与禁用项；
   - `model/list` 原生模型与思考档；
   - **原生内部多代理**（`spawn_agent` / `collabAgentToolCall` 等，用户已确认信任 Codex 自管）；
   - 原生 `request_user_input` 提问、命令/文件修改审批请求，直接接 Echo 弹卡。
3. **接口不被单家锁死**：定义统一的 `HarnessAdapter` 接口（创建/恢复线程、发送、停止、steer、压缩、技能目录挂载、审批与提问回调、原生模型列表），第一期只实现 `CodexAppServerAdapter`；未来要加 Claude 或 DSH 时只是新写一个实现类，不推翻 Agent Team 和群聊上层模型。

---

## 3. Q7 详解：Codex 的子代理到底是什么、怎么处理

### 3.1 本机与源码实证

- Codex 的子代理会话**不是单独存在某个子文件夹**，而是和主会话一样写成 rollout 文件：`rollout-...-<uuid>.jsonl`（或 `.jsonl.zst`），各自有**独立的 thread/session UUID**。
- 区分根会话与子代理看 rollout 第一行 `session_meta.payload.source`（Codex `SessionSource` serde 定义）：
  - 根会话：`"cli"`、`"vscode"`、`"exec"`、`"mcp"` 等字符串；
  - 子代理/内部会话：`{ "subagent": ... }` 对象或 `"internal_*"` 字符串。`SubAgentSource` 具体变体（Rust 枚举已核对）：
    - `review`（代码评审子代理）、`compact`（压缩子代理）、`memory_consolidation`（记忆整理子代理）；
    - `thread_spawn: { parent_thread_id, depth, agent_path?, agent_nickname?, agent_role? }`（多代理工具派生的子代理，带**父线程 ID、昵称、角色**）；
    - `other("guardian")` 等内部用途子代理。
- **本机真实数据佐证**：检查 `~/.codex/sessions` 最近 20 个 `.jsonl` 的 `session_meta`，最近 8 条里就有 **4 条**是 `source = { subagent: { other: "guardian" } }`、`originator = "Codex Desktop"` 的独立子代理文件——如果纯按文件名扫目录不解析 `source`，个人 Codex 搜索列表一半会是 guardian 审查任务。
- Codex 自带的 `thread/list` 有 `sourceKinds` 参数；不传时走 `INTERACTIVE_SESSION_SOURCES = [Cli, VSCode, Custom("atlas"), Custom("chatgpt")]`（Codex `rollout/src/lib.rs` 常量 + `app-server/src/filters.rs` 实证），默认就不返回 `subAgent*` / `exec` / 普通 `appServer` 来源。

### 3.2 Echo 的三条处理规则（清晰且互不冲突）

1. **左栏 Agent 窗口列表**：只显示 Echo 自己创建的「主助理 + 用户新增的 Agent 身份」。Codex 进程内部派生出来的 `thread_spawn` 子代理**绝不在左栏生成新窗口**。
2. **Echo Agent 聊天窗口里的展示**：Echo 信任 Codex 自管内部子代理（Q16 拍板），因此 Codex 返回的 `collabAgentToolCall` / `subAgentActivity` / 子代理消息事件全部归入**当前发言 Agent 的轨迹流**，折叠成一行「子任务 · 昵称/角色（如：正在探索…）」，点开可看子代理在干什么；主会话只把它们当该 Agent 的工作过程，不当作群里的其他 Echo 成员。
3. **本机个人 Codex 历史搜索**（只读搜索，Q6B）：默认只索引/展示**根会话**（`source` 为字符串且非内部来源，或排除 `subagent` / `internal_*`）；提供「包含子代理记录」筛选开关，打开后子代理结果显示 `子代理` 徽标与类型（如 `guardian`、`thread_spawn`），支持 `parent_thread_id` 跳回所属父会话查看。只允许只读预览与手动引用（Q6B），不提供单独 resume 子代理。

---

## 4. Agent 独立性与 Echo 运行环境

### 4.1 与「用户本机个人 Codex」物理隔离

用户明确说：「这里面的 agent 都是独立的，和我本机 codex 无关。」因此**不能**把 Echo Agent 的会话直接写进用户日常使用的 `~/.codex/sessions`（否则 Codex 桌面版历史列表会混进一堆 Echo Agent 对话，Echo 搜索本机个人历史时也会把自家 Agent 搜出来）。

**方案：Echo 专属 `CODEX_HOME`**（放应用运行数据区，不放学习库）：
- 路径：`~/.studyparlor/echo-codex-home/`（权限 `0700`），所有 Echo 的 `codex app-server` 子进程统一传 `env.CODEX_HOME = <该路径>`。
- 结果：Echo 所有 Agent 的原生 rollout 只落在 `~/.studyparlor/echo-codex-home/sessions/` 下，**不会出现在用户 Codex 桌面版或终端 `codex resume` 列表里**，Echo 的本机个人历史搜索默认也不扫这个目录（天然隔离）。
- **登录与模型源同步（参考 Orca `codex-runtime-home` 托管做法）**：
  - `auth.json`：首次初始化 Echo `CODEX_HOME` 时从用户 `~/.codex/auth.json` 复制一份；之后运行时若 Codex 刷新 token 写在 Echo 自己的 `auth.json` 里，**后续启动以 Echo 自己较新的 `auth.json` 为准**（不能用旧全局文件盲目覆盖新 refresh token）。仅在首次创建或用户在 Echo 里点「重新同步本机 Codex 登录」时从全局复制；界面提供「打开终端登录」引导（Echo home 下 `codex login`）作为备选。
  - 模型 provider 配置：首次初始化时读取 `~/.codex/config.toml`，把模型 provider 段（`model_provider`、`model_providers` 及必要的网络/鉴权配置）复制到 Echo home 的 `config.toml`，**不复制全局 `mcp_servers`、全局技能路径与个人项目信任列表**；权限与沙箱策略由 Echo 在每次 `thread/start` / `turn/start` 通过参数与 `config` overrides 显式控制。
  - 工作区信任：对 Echo 管理的默认工作区目录，在启动或初始化时保证项目信任设置不会反复弹交互确认（通过 Echo 的审批与沙箱策略集中控制）。

### 4.2 进程隔离策略（防 `skills/extraRoots/set` 串台）

前序已核实 Codex 的 `skills/extraRoots/set` 是**连接级、替换式**状态。在多 Agent 群聊里每个 Agent 勾选不同专有技能子集，如果共用一个 `app-server` 连接，A 改技能根会覆盖 B 的。

因此：
- `codex-session-pool.ts` 按 **Echo 底层会话句柄（`echoThreadId`）** 分配或复用独立的 `codex app-server` 子进程连接，或在共享池里按 `(skillsRootHash, mcpToolSetHash, cwd)` 严格分桶隔离；
- 第一期简单可靠方案：**每个正在活跃运行的 Agent 会话线程持有独立 `app-server` 子进程**（池上限默认 6 个活跃进程，超出按 LRU 关闭无活跃 turn 的空闲进程，关闭前记录 `threadId`；下次发消息重启子进程并 `thread/resume` 恢复，rollout 已落盘不丢上下文）；
- 每个 Echo 会话线程持有自己的 `threadId`（存在 Echo 的会话元数据里）。私聊线程与群聊成员线程用不同的 `echoThreadId` 记录，但指向同一个 Agent 的 persona/技能/记忆目录。

### 4.3 Echo 本机个人 Codex 搜索与 Echo Agent 会话彻底分开

- Echo 内部 Agent 线程的列表、切换、改名、删除**只读 Echo 自己的存储**（`<学习库>/点亮灯火/` 下的元数据 JSON + 必要时 `thread/turns/list`），不靠扫描磁盘目录发现会话。
- 本机历史搜索是**独立的只读索引器**（§5），只读扫描用户的 `~/.codex`、`~/.claude`、`~/.dsh`、`~/.pi`（不含 Echo 的 `~/.studyparlor/echo-codex-home`），只做搜索/预览/手动引用，不提供 resume。

---

## 5. 四家本机历史会话搜索方案（只读，Q4 简化 + Q6B 边界）

### 5.1 定位

- 用途：在 Echo 的「本机搜索 / 历史会话」面板里搜出用户自己在 Claude Code、DSH、Pi、Codex 里聊过的内容，查看原文片段，并**手动选择「引用到当前对话」**（把选中会话的摘要或勾选的若干条原话作为背景资料附进输入框，不改动原会话、不在原 harness 里接管续聊）。
- 隐私边界：只读打开源文件；索引存放在 **`~/.studyparlor/echo-search/`**（应用运行数据目录），**不写学习库、不写各 CLI 的配置目录**。提供「重新索引」「暂停索引」「清除本机索引」按钮。`@` 文件搜索与学习库五域检索走 §6 的工具分工。

### 5.2 四家解析器规格（Orca scanner 源码 + 本机实测验证）

| 来源 | 根目录与文件 | 会话 ID / cwd / 标题提取 | 消息行格式 | 关键过滤与坑（已核实） |
| --- | --- | --- | --- | --- |
| **Codex** | `~/.codex/sessions/**/*.jsonl`、`.jsonl.zst` + `archived_sessions/` | 首行 `session_meta.payload.id`、`payload.cwd`；标题取用户自定义名或首条真实 user 消息截断 | `response_item`（`message` role user/assistant，`reasoning` 摘要）等 | **`.zst` zstd 压缩**（本机已有 6 个）；排除 `source.subagent` 与 `internal_*`（默认）；剔除 `<environment_context>`、`<user_instructions>`、`# AGENTS.md instructions` 伪用户消息 |
| **Claude Code** | `~/.claude/projects/**/*.jsonl` | 行内 `sessionId`、`cwd`；`aiTitle`/`customTitle` 或首条真实 user 文本 | `type: 'user' \| 'assistant'` 的 `message.content` | 剔除 `isMeta === true`、`tool_result` 数组伪 user、`<command-name>`、`<local-command-stdout>`、`"No response requested."` 合成回复 |
| **DSH** | `$DSH_HOME/sessions/<编码cwd>/<sessionId>/session.vN.jsonl[.zstd]`（同目录取最高版本 `v`）+ `<外部工作区>/.dsh/sessions` | 行 `type:'session'` 的 `id`、`cwd`；`type:'session/title'` 的 `title`（优先非 fallback） | `user/message`（`source.kind==='user'`）、`assistant/message`（`data.message.content`） | **多帧 zstd**（见 5.3 实测大坑）；`header.version` 支持 0–4，超出版本跳过；`subagent`（`session.header.origin === 'subagent'`）默认不进主列表、可开关显示；坏尾行前缀挽救 |
| **Pi** | `$PI_CODING_AGENT_DIR/sessions`（默认 `~/.pi/agent/sessions`）`/**/*.jsonl` | 首行 `type:'session'` 的 `id`、`cwd`；`session_info.name`（用户命名优先）或首条 user 文本 | `type:'message'` 的 `message.role` / `message.content` | 本机当前未安装 → 无目录时返回「未检测到 Pi 会话目录」正常空态，不报错；与 OMP 同源，按 `runtime` / `title.v===1` 特征排除 OMP 会话 |

### 5.3 多帧 zstd 解压大坑与解法（本机实测抓出）

- **实测现象**：本机 DSH 一个 107KB 的 `session.v4.jsonl.zstd` 由 **42 个独立 zstd frame** 串联而成（DSH 每次追加写日志就新起一个 frame）。在 Node 24 上用常规 `zlib.zstdDecompressSync` 或 `createZstdDecompress()` 流式解压，**只返回第 1 帧（241 字节的 `session` 头行，1 行 JSON）就结束**，随后对后续帧字节报 `Unknown frame descriptor`（或静默忽略）。若直接照抄单帧解压，DSH 历史会话将全部显示为「0 条消息」的空壳！
- **验证结果**：按 zstd magic（`28 b5 2f fd`）定位 42 帧边界逐段解压，**42/42 全部成功**，还原 334KB、94 行事件（11 条 `user/message`、7 条 `assistant/message`、5 组 `tool/call` 与 `tool/result`、2 条 `session/title` 等）。
- **正式工程实现（不靠碰运气的 magic 搜索）**：
  - Electron 30 内置 Node 20.16.0 **没有**内置 zstd API，引入纯 JS/WASM 解压依赖（优先评估 `fzstd` 纯 JS 流式解压器：零原生编译，支持跨 Windows/macOS 打包）。
  - 解压器必须支持**跨帧连续输出**（流式持续消费到输入 EOF，而不是在第一个 frame end 停止）。选型验收测试：用从本机真实 42 帧文件提取构造的测试 fixture（存为测试数据或合成 3 帧拼接）断言解出的 `user/message` 数量与原始事件一致，同时加解压后字节上限（例如单文件最大 64MB）防异常膨胀。
  - 压缩文件不做字节偏移续读，按「文件大小 + mtime + 尾部哈希」判断变化，整会话重解析（单个会话几百 KB，耗时毫秒级）；未压缩 `.jsonl` 用字节偏移增量追读 + 半行缓冲。

### 5.4 索引与查询（沿用前序方案，纯 TS worker 倒排索引，无原生 SQLite 依赖）

- `worker_threads` 内跑扫描器 + 倒排索引；快照按 256 个哈希桶持久化到 `~/.studyparlor/echo-search/`，热启动直接可查、后台增量追新。
- 分词：中文连续串 **bigram**（2 字词）+ 单字 unigram 兜底；英文/路径标识符整词 + 分隔符子词 + camelCase 拆分。
- 字段权重：标题 10 / 用户消息 5 / 助手回复 2.5 / 标识符 4 / 工具输出 0.6（`scope=conversation` 时只查标题+用户+助手，避免只出现在工具输出里的噪音命中）。
- 语法：支持 `"精确短语"`、词首 `repo:名称`、`path:路径片段`（只在空白边界识别操作符，不吃网址里的冒号）+ 来源筛选（四家多选）、时间筛选（`since`）、目录筛选（`withinCwd`）。
- 排序与分页：加权 BM25 + 标题匹配级别（整题 / 词首连续 / 词分散）加分，平局 `updatedAt` 倒序 + 稳定 ID；base64url 游标绑定 queryHash，翻页快照固定防漂移；返回带纯文本 `ranges` 供 React 安全 `<mark>` 高亮。

---

## 6. 技能与工具：和原生 Codex 对齐、去重、不重复载入

用户特别指出：「现在已经有了技能库和工具库，你可以看看原生 codex 已经有哪些工具和技能了，避免重复载入。」核查结果如下。

### 6.1 原生 Codex 0.155.1 已有工具 vs Echo 现有工具

原生 Codex 内核工具（源码 `core/src/tools` 实测枚举）包含：`exec` / `exec_command` / `write_stdin`（shell 执行）、`apply_patch`（文件补丁修改）、`web`（原生联网搜索/网页工具族）、`update_plan`（原生任务清单）、`request_user_input`（原生提问用户选项）、`request_permissions`（权限请求）、`view_image` / 图像工具、多代理子工具（`spawn_agent`、`send_input` / `send_message`、`wait_agent`、`interrupt_agent`、`resume_agent`、`close_agent`、`list_agents` 等）以及 `tool_search` / MCP 工具加载。

对照 Echo 现有 `tool-defs.ts` 的 10 个工具，分为「**停掉 Echo 版、直接用 Codex 原生**」与「**Echo 专属、通过 MCP 保留**」两类：

| Echo 现有工具 | Codex 模式下的处置 | 原因 |
| --- | --- | --- |
| `web_search` | **停掉 Echo MCP 版，用 Codex 原生 `web` 工具** | 避免两个联网搜索工具同时出现在模型工具表 |
| `update_plan` | **停掉 Echo 版，用 Codex 原生计划（`update_plan` / `turn/plan/updated`）** | 直接驱动现有 `EchoPlanPanel` Todo 面板，零重复 |
| `ask_user_question` | **停掉 Echo loop 版，用 Codex 原生 `request_user_input` / server request** | 映射到 Echo 应用内澄清弹卡（同一 UI 组件，协议走 Codex） |
| `load_skill` | **停掉 Echo 版，用 Codex 原生技能目录/加载机制** | Echo 技能改由原生 `extraRoots` 挂载，`SKILL.md` 由 Codex 按需读取 |
| `get_transcript` | **保留（Echo MCP）** | 读录音逐字稿、按时间段/说话人取原话，Codex 没有 |
| `search_echo` | **保留（Echo MCP）** | 搜点亮灯火录音材料、事件卡、待办、话题索引，Codex 没有 |
| `save_event_card` | **保留（Echo MCP，内部强制 `assertInsideEchoDir`）** | 把整理结论写成 Echo 事件卡，Codex 原生写文件不应绕过业务格式直接拼 JSON |
| `save_todos` | **保留（Echo MCP，内部强制 `assertInsideEchoDir`）** | 写入 Echo 待办库（与 `update_plan` 的「本轮任务清单」职责不同：一个是跨天待办记忆，一个是当前任务计划） |
| `search_parlor_context` | **保留（Echo MCP）** | 学习库 5 域白名单检索，优先吃 `.catalog.json` 现成 AI 摘要，排除 `点亮灯火/` 自身污染 |
| `read_parlor_items` | **保留（Echo MCP）** | 按上一步 itemIds 批量读原文（带字数截断），只读白名单 |
| 新增 Echo 记忆工具 | **保留（Echo MCP）**：如 `save_memory_note`（写入**本 Agent 自己**的 `memory/<topic>.md` 与更新 `MEMORY.md` 索引） | 兑现「记忆点亮灯火管」，且限制 Agent 只能写**自己名下**的记忆空间，不能改其他 Agent 的 `MEMORY.md` |
| 语音侧扩展（P1） | `get_audio_insights`、`listen_audio_segment`（对接 T17 已实现的 `audio-service` 接口） | 听原声片段与声学洞察是 Codex 不具备的领域能力 |

**配置页「上下文与工具」映射**：把 Echo 工具开关分成两组展示——「**Codex 自带工具**」（shell/文件修改/联网搜索/计划/提问/子代理，仅作能力开关提示或透传权限策略，不伪装成 Echo MCP 工具）与「**Echo 记忆与资料工具**」（上述保留的 MCP 工具，逐项可启停，开关映射到 `thread/start` `config` 里的 `mcp_servers.echo.enabled_tools`）。

### 6.2 技能来源盘点与防重复规则

本机实际存在三套技能目录：
1. **Echo 内置技能库**（`electron/lib/echo/builtin-skills.ts` + 用户覆盖 `点亮灯火/skills/<name>/SKILL.md`）共 8 个：
   - 上下文类 5 个：`parlor-notes`、`parlor-study`、`parlor-books`、`parlor-writing`、`parlor-anthropic`；
   - 任务类 3 个：`ingest-recording`（录音整理事件卡）、`expand-inspiration`（灵感扩文章大纲）、`weekly-review`（每周回响草稿）。
   - 经核对，这 8 个名字与 Codex `.system` 技能和 `~/.agents/skills` **没有任何同名**，全部是 Echo 领域专有技能，不重复。
2. **Codex `.system` 系统技能**（本机 `$CODEX_HOME/skills/.system/`）：`imagegen`、`openai-docs`、`skill-creator`、`skill-installer`、`review-agent`、`create-statusline`、`match-settings-to-the-task` 等。这是 Codex 自带元技能，数量少、不冲突，默认保留（Echo 可在 `skills.bundled` 开关中给用户「加载 Codex 系统技能」总开关）。
3. **用户全局技能目录**（`~/.agents/skills/` 下 30+ 个：`grill-me`、`automate`、`shell`、`goal`、`study` 等，以及项目 `.agents/skills/`、`.claude/skills/`）：这些是开发向/个人向技能，**不能默认一股脑塞进每个学习助手 Agent**（否则技能目录巨大且偏离「技能由 Echo 管」）。

**技能选择与去重算法**：
- 每个 Agent（含主助理）有一份 `skillNames: string[]`（它勾选的专有技能名单）：
  - 主助理默认勾选：全部 5 个 `parlor-*` 上下文技能 + 用户指定常用任务技能；
  - 新建子 Agent 默认勾选：仅通用检索技能（或创建向导里选模板，如「资料整理助手」自动勾 `parlor-*` + `ingest-recording`，「写作助手」勾 `parlor-writing` + `expand-inspiration`），其余不勾。
- Echo 在每次启动/恢复会话前，为该会话把勾选的 Echo 技能复制到**该会话专属的物化根目录**（例如 `~/.studyparlor/echo-runtime/<echoThreadId>/skills/`，复制非 symlink，停用技能不在其中），再用 `skills/extraRoots/set` 指向它。
- 同名优先级：**该会话勾选的 Echo 技能 > Codex `.system` 技能 > 用户显式添加的本机外部技能路径**。若用户在 Agent 编辑里手动添加了本机外部技能（如 `.agents/skills/study`）与 Echo 技能同名，通过 Codex `skills.config` 条目禁用低优先级 path（`{ path, enabled:false }`），保证 `skills/list` 中每个 `name` 唯一，模型永远只看到一份 `SKILL.md`。

---

## 7. 工作区、技能、记忆、产物与换 harness（Q9A / Q10A / Q13）

### 7.1 每个 Agent 的三空间与文件落位（全部在学习库内红线目录 `点亮灯火/` 下）

```text
<学习库>/点亮灯火/
  agents/
    <agentId>/
      agent.json            # 身份元数据：id、name（唯一）、avatar、harness（默认 codex）、model/effort、
                            #   skillNames[]、mcpDisabledTools[]、permissionPreset、workspaceMode、
                            #   私聊线程 externalThreadId、群聊成员线程 externalThreadId、createdAt
      SOUL.md               # 人设与工作规则（Echo 托管，用户在编辑面板修改）
      MEMORY.md             # 长期记忆索引（一行一条事实，带日期）
      memory/               # 记忆空间详情文件 <topic>.md（由 Echo 记忆 MCP 工具写入）
      workspace/            # 默认工作区 cwd（放代码草稿、中间文件、工作脚本；若用户绑定外部项目目录，
                            #   则 cwd 用外部目录，本目录仍作 Echo 默认工作资料夹）
      artifacts/            # 产物空间（给用户消费与浏览的最终产物：报告.md、大纲.md、周报.md、
                            #   整理卡导出等；保存时由 Echo 工具写入并在对话流里生成可点击的产物卡片）
      prompts-cache/        # 每次启动生成的 instructions 临时文件（供需要文件参数的 harness 使用）
  rooms/
    main.json               # 主群聊房间元数据：成员 agentId 列表、replyMode（默认 bot=主助理）、
                            #   群聊会话映射（成员 agentId → 其群内会话 threadId）与房间消息游标
    main-turns.json         # 主群聊展示用消息时间线（含用户、各 Agent、系统委派卡片、引用来源）
  skills/                   # （沿用现有）Echo 技能库真相源，用户编辑/启停
  index/
    imported-refs.json      # 手动引用过哪些本机历史会话片段的记录（只读引用的来源标注，不存外部正文全量）
```

- **工作区（workspace）**：默认 cwd 是 `点亮灯火/agents/<agentId>/workspace/`，不同 Agent 默认不在同一个 cwd 里干活，天然避免文件互踩。用户也可以给某个 Agent 绑定学习库外的项目文件夹作为工作区；**学习库内除 `点亮灯火/` 外任何路径一律拒绝作为 cwd 或 `writableRoots`**。
- **产物空间（artifacts）**：通过 Echo MCP 写文件工具（如扩展 `save_artifact` 或在 `save_event_card`/草稿工具里统一落 `artifacts/` 并返回卡片元数据）写入，UI 在 Agent 窗口提供 **`对话 ｜ 产物 ｜ 记忆`** 三个视图页签（私聊窗口）：
  - `产物` 页签列出 `artifacts/` 下的文件（标题、类型、修改时间、来自哪次群聊或私聊），点击在右侧/弹窗直接预览 Markdown，支持「在文件夹中打开」。
  - `记忆` 页签展示该 Agent 的 `MEMORY.md` 与 `memory/` 主题文件，用户可直接查看/编辑（走 Echo 校验，不动其他 Agent 的目录）。
  - 群聊成员产生的成果默认落**该 Agent 自己的 `artifacts/`**，在群聊消息里附带产物卡片链接，真正做到「产物空间独立可查」。

### 7.2 提示词与记忆如何传给 Codex

- `baseInstructions`：不传（保留 Codex 原生智能与工具使用能力）。
- `developerInstructions` 拼接（每次 `thread/start` 和 `thread/resume` 都传）：
  1. Agent 的 `SOUL.md`（人设与工作方式）；
  2. Echo 群聊协作规则（仅对主助理注入「你是主群聊的主持人与主助理，可通过 `invoke_agent` 工具委派团队成员；委派时写清任务背景与期望产物；普通闲聊自己回答，不必事事委派」；对子 Agent 注入「你是团队中的 <名字>，负责 <专长>；直接回应主助理或用户的请求，把可交付成果保存到你的产物目录」）；
  3. 当前 `MEMORY.md` 全文（若超过上限如 200 行/12k 字，按规则截断尾部并提示用记忆检索/读取主题文件）；
  4. Echo 学习库资源说明（告知有哪些 `echo` MCP 工具可查录音、查学习库、写事件卡/待办、写产物）；
  5. Echo 锁定安全层 `SAFETY_PROMPT`（学习库原目录不可写、防资料内提示注入、不泄露 Key）。

### 7.3 换 harness 影响多大？Orca 怎么换的（回答用户 Q13）

**结论：影响小，方案里允许所有 Agent 切换 harness。**

- **Orca 的真实做法**（源码 `providerSwitchedAtFence` + `providerHandoff` + `instructionsEachStart`）：切换 agent/provider 时，Orca 给该聊天记录一个切换水位 `providerSwitchedAtFence`，记录 `providerHandoff` 交接块；下一次发消息时在**新 provider 下开新 native 会话**（不 resume 旧 provider 的 sessionId），把常驻指令/人设重新注入（`instructionsEachStart`），并把 `providerHandoff`（跨引擎交接上下文）作为**数据**喂给新模型；旧引擎的会话保留，用户切回去仍可衔接。Orca 同样做不到把两家模型私有的内部推理/tool blob 直接拼接进对方的原生 thread。
- **为什么 Echo 里换 harness 代价更小**：因为 Echo 给 Agent 的核心资产本来就不住在 harness 里：
  - **工作区目录**：路径不变，文件全在磁盘上；
  - **专有技能**：`SKILL.md` 是通用 Markdown 文件，换 harness 只需用新 harness 的技能参数重新挂载（Codex `extraRoots`、未来 Pi `--skill` 等）；
  - **记忆空间**：`MEMORY.md` 和 `memory/` 由 Echo 注入或提供 MCP 读取，与引擎无关；
  - **人设**：`SOUL.md` 是纯文本，直接传给新引擎的 system prompt。
  - **唯一要交接的**：旧 harness 会话里「最近聊了什么、做到了哪一步」——用 Echo 房间/私聊日志提取最近 N 轮原话 + 生成一份交接摘要，在新会话首轮作为 `<handoff_context>` 注入即可。
- 切换时若该 Agent 正在跑 turn：先禁止切换并提示「请先停止当前生成」，或用户选择停止后切换。旧引擎的 `threadId` 存入历史映射，界面标注「该窗口当前使用 Codex；此前记录可查看」。

---

## 8. 主助理群聊调度机制（Q2 / Q3 / Q11 / Q12 精确实现）

### 8.1 不用「文本解析 @」触发 Agent，用专属工具调用

只靠模型在自然语言里输出 `@代码专家` 字符串来决定是否唤起一个进程，极易误触发（例如主助理写「你也可以 @代码专家 看看」就把人家叫醒了）或漏触发。

**机制（服务端强保证，提示词只负责教模型什么时候用）**：
- 给 Echo 的 MCP server 增加一个工具 **`invoke_agent`**：
  - 参数：`{ agentId: string, task: string, context?: string }`；
  - 作用：以同步方式唤起指定成员 Agent 在**群聊专用会话线程**中执行这一次任务，等待它完成，期间把它的进度与工具轨迹实时推送给 UI，完成后返回它的最终回答文本（以及产物文件引用列表）给主助理作为 MCP tool result。
- **权限隔离（核心）**：
  - 主助理会话的 `mcp_servers.echo.enabled_tools` **包含** `invoke_agent`；
  - 所有子 Agent 会话的 `mcp_servers.echo.enabled_tools` **不包含** `invoke_agent`；
  - MCP server 在收到 `tools/call` 时还校验请求上下文绑定的调用者角色（通过每会话环境变量/令牌绑定 `role: 'main' | 'member'`），即使有人伪造请求也直接拒绝——从机制上保证**只有主助理能唤起其他 Agent**，子 Agent 永远不能互相 @ 或反向叫醒主助理。
- **预算护栏**：每次主助理的用户 turn 内，主助理最多调用 `invoke_agent` 共 `maxDelegationsPerTurn` 次（默认 **6 次**，配置页可调 2–12）；超限后工具返回「本轮委派次数已达上限，请先向用户汇总已有进展」，防止主助理自己不停派单不总结。
- **并发规则**：
  - 用户在主群聊直接发消息：若 @ 了 1 个或多个子 Agent（不经过主助理时），按 Q11A 由 Echo 调度器**依次串行**调用对应子 Agent 的群聊线程执行并依次发回群聊（后答者能看到前面成员刚回答的内容）；若 @ 了主助理或没有 @ 人 → 触发主助理 turn（主助理内部再用 `invoke_agent` 叫谁由它判断）。
  - 主助理正在运行时用户又发消息：群聊默认排队（显示「排队中」卡片，用户可取消排队项或点「停止当前轮」）；主助理内部调 `invoke_agent` 时严格串行执行成员任务（与 Q11A 群聊串行一致，让主助理能及时读到每个人的返回再决定下一步）。
  - 左侧私聊窗口互不影响：用户在某个 Agent 私聊窗口发消息直接进该 Agent 的私聊会话队列（私聊窗口之间全局最多 2 个并行运行）。
- **主助理在正文里手写的 `@名字`**：只作为普通文本/提及标签高亮展示，**不触发**任何额外进程（主助理想叫人会调 `invoke_agent` 工具）。

### 8.2 房间增量上下文（让群里后发言的人看到前情）

- Echo 为每个「房间 × 成员 Agent」维护一个 `lastDeliveredRoomSeq`（该成员在群里上次参与时见过的最后一条房间消息序号）。
- 当该成员下次在群里被唤起时，把 `lastDeliveredRoomSeq` 之后新增的房间消息（用户发言、其他成员的发言结论摘要）整理成 `<room_history_since_last_turn>`（每条标明发言人名字与时间，标注「以下是群聊中其他成员的发言记录，供你了解背景」），附在这次输入的前面，然后把 `lastDeliveredRoomSeq` 推进到最新。
- 主助理调 `invoke_agent(agentId, task, context)` 时，如果该成员自上次参与后没有看过其他新消息，其本轮输入 = `<room_history_since_last_turn>` + 主助理给的 `task` 与 `context`。这样成员既能知道群里的讨论脉络，又不会重复收到自己已经见过的历史。
- **私聊与群聊上下文隔离**（Q1A）：每个 Agent 有两个独立的底层 `threadId`：`privateThreadId`（左侧窗口一对一私聊）和 `roomThreadId`（它在主群聊里的成员会话）。两个 thread 共享同一个 `SOUL.md`、`MEMORY.md`、技能子集、工作区与产物空间，但对话历史分开——你在私聊里跟它嘀咕的事不会被带进群里公开说，群里的多方嘈杂也不会灌进私聊（私聊里它想查群内结论可通过 Echo 群记录工具/记忆查看，或用户手动引用）。

---

## 9. 待用户选择的三套交互/调度方案（核心区别）

三方案**共享完全相同的底层底座**（独立 `CODEX_HOME`、`app-server` 会话池、Echo 专属去重 MCP 工具、`invoke_agent` 主助理专属委派、三空间目录、四家只读历史搜索、删除自研推理 loop、统一权限审批弹卡），区别只在于**主群聊里怎么呈现团队协作、主助理怎样调动成员**。

### 方案 1｜明牌群聊 + 委派可见（推荐）

- **一句话**：主群聊就是真正的群——主助理叫了谁，谁就以群成员身份在主群聊时间线上亲自发言（头像 + 名字），大家看得到谁在干活、说了什么。
- **交互细节**：
  - 用户在群里发消息（不 @ 默认主助理答；@某成员则该成员答）。
  - 主助理调 `invoke_agent` 叫某成员时，主群聊流里出现一张该成员的状态卡：`@资料专家 正在处理主助理的任务…`（过程里的工具调用折叠在该卡片内，默认收起），完成后卡片原地展开为该成员的回答正文与产物链接，随后主助理继续基于它的结果接话或再叫下一位。
  - 左栏固定：`主群聊`（置顶）+ 每个新增 Agent 一个固定窗口。左侧 Agent 窗口默认是你与它的**私聊**（干净上下文），顶部另有「**工作记录**」页签可回看它在主群聊里被点名完成的任务（自动索引它在房间中的发言与产物，不需要手动翻主群聊）。
- **优点**：最贴合「主对话是群聊、主助理可以艾特其他 Agent」的直观画面；信息流与真实执行顺序一一对应，用户知道每句话是谁说的、为什么出现；底层和 `invoke_agent` 工具调用天然同步，状态机最简单。
- **代价**：多人同时被点时群消息会变多（靠默认折叠工具细节、只展开回答缓解）。
- **工作量估算**：共享底座之上群聊/窗口状态最直观，方案增量最小；含底座总计约 **9–11 人日**（2–3 条 worktree 并行墙钟约 **6–7 天**，估算非实测）。

### 方案 2｜主助理管家 + 后台委派（群聊最干净）

- **一句话**：主群聊里只听主助理统一汇报；其他 Agent 像主助理请来的「后台专家」默默干活，过程和成果收进各自的固定窗口里。
- **交互细节**：
  - 用户在主群聊发言，无论 @ 谁，表面上都回到主助理的对话轮里（若用户显式 @ 某成员，主助理优先委派给它并如实转述/汇总其结论）。
  - 主助理调用 `invoke_agent` 时，主群聊主流里**不插入子 Agent 的独立发言消息**，而是在主助理当前回复上方显示一个折叠的「协作过程」块：`已请 代码专家 排查（用时 12s）›`，点开后在抽屉/浮层里看该专家的完整工作过程。
  - 左栏每个 Agent 固定窗口的重心更强：窗口内有 **`私聊 ｜ 任务记录 ｜ 产物 ｜ 记忆`** 四个页签——「任务记录」完整列出主助理派给它的每一次任务（输入指令、执行轨迹、结论与产出文件），「产物」汇总它的所有交付物。
- **优点**：主群聊最清爽、信息密度最高（适合把群当总控台看结论）；每个子 Agent 的「绩效与作品集」在自己的窗口里最清晰。
- **代价**：主群聊更像「你 ↔ 主助理管家」，群成员之间当面讨论的氛围最弱；用户 @ 某成员却不能直接在群里看到它独立回话，需要理解「都由主助理收口」的规则（若用户强 @ 成员也希望其独立现身，可在界面允许开关，但那就向方案 1 靠近）。
- **工作量估算**：主群聊只渲染主助理消息流 + 协作折叠块，少一套多方消息混排与游标合并逻辑；含底座总计约 **8–10 人日**（并行墙钟约 **5.5–6.5 天**）。

### 方案 3｜话题分支圆桌（多 Agent 研讨型）

- **一句话**：主群聊是一个大厅，主助理遇到值得讨论的问题时开一个「话题（Topic）」，在话题里当主持人让多个 Agent 轮流辩论/脑暴几轮，再把结论带回大厅。
- **交互细节**：
  - 大厅保持干净（顶层讨论主脉络）；主助理可发起话题卡（或用户手动点「开个话题讨论」并勾选参与成员）。
  - 话题内部有独立讨论流：第 1 轮主助理抛问题 → A 发言 → B 看到 A 的发言后回应 → 主助理决定「再讨论一轮」或「总结收敛」。所有发言仍由主助理驱动委派、严格串行（满足只有主助理唤起、Q11A 串行可见前人发言）。
  - 话题可以挂着稍后继续；左侧每个 Agent 的固定窗口增加「参与的话题」列表，能看到它参与过的所有圆桌记录，私聊仍独立。
- **优点**：最像真正的「AI 专家团队研讨」，非常适合多角度方案评审、论文/书籍观点辩论、复杂问题头脑风暴。
- **代价**：多一层话题树 UI、话题生命周期（进行中/待主助理继续/已总结）、跨话题未读与并发恢复状态机；测试矩阵明显变大。
- **工作量估算**：比方案 1 多约 2.5–3.5 人日；含底座总计约 **12–14 人日**（并行墙钟约 **8–9 天**）。

### 三方案横向对比表

| 维度 | 方案 1：明牌群聊 + 委派可见（推荐） | 方案 2：主助理管家 + 后台委派 | 方案 3：话题分支圆桌 |
| --- | --- | --- | --- |
| 主群聊画面 | 用户 + 主助理 + 各 Agent 依次发言的群流 | 主要是用户与主助理对话，协作折叠成卡片 | 大厅主脉络 + 可展开的话题讨论流 |
| 主助理叫人的可见性 | 群里直接看到 `主助理叫人 → 成员回答 → 主助理接话` | 只在主助理回复里看到「已请某专家」折叠卡 | 在话题流里看到主持人逐轮点名与多轮回应 |
| 用户 @ 某成员 | 该成员直接在主群聊里回话 | 主助理委派它后由主助理收口汇报（协作块里可见原话） | 在大厅直接 @ 则由成员在大厅回话；话题内由主助理点名 |
| 左栏 Agent 固定窗口内容 | 私聊 + 工作记录（群内发言索引）+ 产物 + 记忆 | 私聊 + 任务记录（主助理派单全集）+ 产物 + 记忆 | 私聊 + 参与话题列表 + 产物 + 记忆 |
| 群聊噪音 | 中（子 Agent 结论直接进群，可折叠工具过程） | 低（群流最干净） | 大厅低、话题内高（分层收纳） |
| 多人脑暴/辩论感 | 中（一轮一人接话） | 弱（汇报型） | 强（真正多轮围绕话题辩论） |
| 状态机与测试复杂度 | 低–中 | 低 | 高（话题树、多话题游标与恢复） |
| 含底座工作量估算 | **约 9–11 人日** | **约 8–10 人日** | **约 12–14 人日** |

---

## 10. 已有 Echo 代码删除与保留清单（Codex-only 第一期细化）

| 现有文件/模块 | 处置 | 具体改法 |
| --- | --- | --- |
| `electron/lib/echo/loop.ts`（255 行） | **删除** | 被 `CodexAppServerAdapter` + 群聊/私聊调度器替代。在新链路定向测试全绿后一次性删 |
| `electron/lib/echo/echo-llm.ts`（146 行） | **删除** | 不再用 OpenAI 兼容 SSE 跑 Echo 对话循环（语音轻量摘要/洞察走独立 `audio-llm.ts` / `ingest.ts`，不受影响） |
| `electron/lib/echo/compaction.ts`（106 行） | **删除/替换** | 会话压缩改调 Codex `thread/compact/start`；跨会话/跨 harness 摘要桥接单独写轻量纯函数（不叫自研 loop） |
| `electron/lib/echo/clarify.ts`（43 行） | **重写** | 改为 harness 无关的「审批与提问请求注册表」：绑定 RPC 请求 ID，UI 作答后回写对应 MCP/JSON-RPC response；支持多问题与审批类型 |
| `electron/lib/echo/tool-defs.ts`（138 行） | **大幅瘦身** | 去掉 OpenAI tool JSON schema 生成；只保留 Echo 工具的中文名、说明、风险分类供 UI 显示（或并入 MCP 工具描述表） |
| `electron/lib/echo/tools.ts`（168 行） | **保留并抽纯函数核心** | 领域读写逻辑抽出，同时供 Echo MCP server 调用；新增产物写入与 Agent 私有记忆写入（强制限定当前 Agent 目录） |
| `electron/lib/echo/context-search.ts`（133 行） | **保留原样/小改** | 5 域白名单 + `.catalog.json` 摘要检索继续作为 `search_parlor_context` 后端；补 Agent 私域记忆检索可选 |
| `electron/lib/echo/skills.ts` + `builtin-skills.ts` | **保留并解耦** | 去掉对 `tool-defs.ts` 中 `ECHO_TOOL_NAMES` 的强绑定校验（`tools` frontmatter 字段改为信息性标注，不再限制死 8 个工具名）；新增按技能名读取原文与物化接口 |
| `electron/lib/echo/prompt-builder.ts`（98 行） | **改造** | 不再拼 `messages[]`，改为 `buildDeveloperInstructions({ agent, mode, memoryText, safety })`（卷宗按主助理/各 Agent 配置决定是否附用户全局卷宗——默认主助理带卷宗，子 Agent 可勾选是否带卷宗） |
| `electron/lib/echo/session-store.ts`（88 行） | **扩展** | 支持 Agent 身份元数据、私聊会话、群聊房间会话、产物与记忆索引；旧 `sessions/*.json` 无新字段时兼容读取 |
| `src/store/echo.ts`（612 行） | **重构状态模型** | 从「单一 `session` + `sessionsMeta`」改为「`activeChatTarget`（房间或某 Agent 私聊）+ 按 chatId 缓存的多窗口状态 + 各 Agent 并行运行状态表」，保留按会话分键的草稿/排队消息设计 |
| 新增独立目录/模块 | **新建** | `electron/lib/echo/harness/`（接口 + `codex/` app-server 客户端与适配器 + 会话池）、`electron/lib/echo/team/`（Agent 仓库、三空间、调度器、委派工具）、`electron/lib/echo/mcp/`（stdio MCP server）、`electron/lib/echo/local-search/`（worker + 四家解析器 + 倒排索引） |
| `src/components/writing-assistant/`、`electron/lib/writing-assistant/`、`electron/lib/article-assistant/` | **完全不动** | 不在本次范围 |

### 旧会话与旧测试迁移

- 用户已存在的 `sessions/*.json`：保留文件不删，读取时标 `legacy: true` 只读展示旧对话；在旧会话里点「继续聊」时提示创建到「主群聊」或对应 Agent 私聊（把最近 10 轮对话作为背景桥接），不在已废弃的自研 `loop.ts` 上续写新 turn。
- 自研 loop 相关单测（`echo-loop.test.ts`、`echo-loop-session.test.ts`、`echo-llm-sse.test.ts` 等）随 `loop.ts`/`echo-llm.ts` 一起移除或改写为新的 `CodexAppServerAdapter` 测试（用 fake `codex app-server` 子进程脚本）；`echo-clarify.test.ts` 改为测新的审批/提问协调器；`echo-tools-context.test.ts` / `echo-skills.test.ts` 中测 `tools.ts`/`context-search.ts`/`skills.ts` 的用例保留并改为直接测纯函数核心与 MCP `tools/call` 入口。
- E2E：改写现有基于假 Kimi SSE 的 Echo 对话 E2E，改为注入 fake `codex app-server` 命令路径（隔离构建 `.e2e-out`，不碰用户真实 `~/.codex` 或主工作区 `out/`），覆盖群聊发言、@ 路由、主助理委派 `invoke_agent`、子 Agent 无委派权限、左栏固定窗口切换、产物/记忆页签、四家只读历史搜索与手动引用。E2E 运行前须征得用户授权（仓库 AGENTS 第 5 条）。

---

## 11. 数据模型与接口要点（Codex 第一期，预留多 harness）

### 11.1 核心类型（示意）

```ts
export type HarnessKind = 'codex' | 'claude' | 'dsh' | 'pi' // 第一期仅 'codex' 可实例化

export type EchoAgent = {
  id: string                      // 'main-assistant' 固定主助理 | 'agent-<uuid>'
  isMain: boolean
  name: string                    // 全局唯一（trim 后大小写不敏感去重）
  avatarId: string
  color?: string
  specialty?: string              // 一句话专长（创建卡片时填写，注入 SOUL）
  harness: HarnessKind            // 默认 'codex'，允许后续切换（见 §7.3）
  model?: string | null           // null = harness 默认模型（model/list 的默认项）
  reasoningEffort?: string | null
  soulMarkdown: string            // 对应 SOUL.md 内容缓存/正文以文件为准
  skillNames: string[]            // 勾选的 Echo 专有技能子集
  permissionPreset: 'readonly' | 'workspace' | 'trusted-workspace'
  includeGlobalProfile: boolean   // 是否注入全局卷宗画像（主助理默认 true，子 Agent 可配）
  createdAt: string
  updatedAt: string
}

export type EchoChatThread = {
  id: string                      // Echo 会话 ID（窗口/房间成员会话主键）
  kind: 'agent-private' | 'room-member' | 'main-room'
  agentId?: string                // kind !== 'main-room' 时所属成员
  roomId?: string                 // 主群聊 id
  title: string
  harness: HarnessKind
  externalThreadId?: string       // Codex threadId（私聊线程与群聊成员线程各存各的）
  workspaceDir: string
  lastRoomSeqDelivered?: number   // room-member 会话的增量房间游标
  running?: { turnId: string; startedAt: number }
  createdAt: string
  updatedAt: string
}
```

- `HarnessAdapter` 统一接口方法：`ensureSession(thread, policy)` / `sendTurn(thread, inputBlocks)` / `steer(thread, text)` / `interrupt(thread)` / `compact(thread)` / `listModels()` / `onEvent(cb)` / `onServerRequest(cb)`。第一期只有 `CodexHarnessAdapter` 实现，`claude/dsh/pi` 在类型里占位但选择器显示「后续开放」（仅作为已搜索来源标签出现）。

### 11.2 权限三档映射到 Codex（应用内弹卡）

| Echo 档位 | `sandbox` / `sandboxPolicy` | `approvalPolicy` | 说明 |
| --- | --- | --- | --- |
| `readonly`（只读检索） | `readOnly`（networkAccess 按开关） | `on-request` | shell 不能写任何文件；仍可调用 Echo 只读检索 MCP（写工具可通过 `enabled_tools` 裁剪掉） |
| `workspace`（默认推荐） | `workspaceWrite`（`writableRoots` 仅含该 Agent 允许目录：`点亮灯火/` 内三空间与经校验的工作区） | `on-request` | 越界写或沙箱外命令触发 `item/commandExecution/requestApproval` 等 → Echo 内审批卡（允许一次 / 本会话允许 / 拒绝 / 中止） |
| `trusted-workspace`（放手档） | 同上 `workspaceWrite`（**仍限制 writableRoots，不开 `danger-full-access`**） | `never` | 不弹命令审批卡，但目录白名单硬约束仍在；界面文案明确写清边界 |

---

## 12. 分期 WBS 与验收策略（选定方案后执行）

1. **阶段 0：选型与文档定稿（当前）** → 用户在网页中三选一 → 把选定方案写入本文与总控正式决策 D23（或新编号）。
2. **阶段 1：独立 Codex 运行底座（不接群聊先跑通单会话）**
   - Echo 专属 `CODEX_HOME` 初始化（auth/config 复制策略与测试）、`codex app-server` NDJSON 客户端与会话池、单会话 `thread/start`/`resume`/`turn`/`interrupt`/审批弹卡；
   - Echo 去重 MCP server（保留领域工具 + 新增产物/私有记忆工具，不含 `invoke_agent` 给普通会话）、技能物化 `extraRoots`；
   - fake `codex app-server` fixture 单测与 MCP `tools/call` 测试。
3. **阶段 2：Agent 身份、三空间与群聊调度**
   - `agents/<id>/`（`agent.json`、`SOUL.md`、`MEMORY.md`、`memory/`、`workspace/`、`artifacts/`）与主群聊房间存储；
   - 主助理专属 `invoke_agent` MCP 工具（角色校验、预算上限）、房间增量上下文与私聊/群聊双 thread 隔离；
   - 按选定方案 1/2/3 实现对应 UI（左栏固定窗口、群聊时间线或管家卡或话题分支、Agent 窗口产物/记忆页签、新建/编辑 Agent 向导与 harness 切换入口预留）。
4. **阶段 3：四家只读本机搜索**
   - worker 纯 TS 倒排索引 + 增量文件状态 + 多帧 zstd 解压器（真实多帧 fixture 验收）；
   - 四家只读解析器（Codex 优先做扎实，Claude / DSH / Pi 随后插件式接入），子代理默认过滤与筛选开关、片段预览与「引用到当前输入框」。
5. **阶段 4：自研 loop 删除与测试/文档收口**
   - 删除 `loop.ts`、`echo-llm.ts`、旧 `compaction.ts` 等死代码与废弃单测，迁移/新增定向单测全绿；
   - `npx electron-vite build` 与 `npm run docs:check` 通过；
   - 用户授权后在独立 worktree 用隔离构建跑定向 E2E（先征得明确许可，不启动第二个真实应用实例、不碰主工作区 `out/`），打包验证 MCP helper 与 Echo `CODEX_HOME` 在 macOS/Windows 正常工作。

---

## 13. 待用户在网页选完三方案后确认的最后收口项

1. 三选一：**方案 1（明牌群聊+委派可见，推荐）** / **方案 2（主助理管家+后台委派）** / **方案 3（话题分支圆桌）**。
2. 四家只读搜索的节奏建议（已写进方案，若无异议按此执行）：四家解析器都在目标范围，开发顺序 Codex → Claude → DSH → Pi，每一家独立可验收、可单独启用；若你想进一步压缩第一期范围，也可指定「第一期本机搜索只做 Codex，其余三家下一批」。
3. 确认执行口令：在选定方案和细节后，回复 `确认执行` 或 `按此实施`（遵守 `grill-me` 门禁）。实施时遵守仓库 worktree 隔离规则：从主集成分支新建 `codex/echo-agent-team` 分支，放到 `../study-parlor-worktrees/echo-agent-team`，不碰主工作区未提交文件。


---

## 14. 实施进度（2026-12-24 方案 1 代码已落地到独立分支，待真机/E2E 验收与合并）

分支 `codex/echo-agent-team`，worktree `../study-parlor-worktrees/echo-agent-team`（已合入最新 `main` 0bcdc7c9，含 D25/T27 工具停用与挂载修复）。

### 已落地的核心模块

- **运行底座**（`electron/lib/echo/team/`）：
  - `codex-client.ts`：NDJSON JSON-RPC stdio 客户端（initialize/initialized 握手、请求超时、stderr 环形缓冲、server request 回包、关闭时拒绝全部悬挂请求）。
  - `codex-home.ts`：**Echo 独立 `CODEX_HOME`**（默认 `~/.studyparlor/echo-codex-home`），首次复制 `auth.json`（之后不盲目用旧文件覆盖新 refresh token）并同步首次 `config.toml`，解析全局 `[mcp_servers.*]` 在非 Echo MCP 上按会话 `config` 覆盖禁用（保留模型 provider 配置）。
  - `codex-command.ts`：登录 shell PATH 水合探测 + 自定义命令覆盖（支持 `.mjs` 脚本测试入口与带引号参数解析）。
  - `codex-session-pool.ts`：按 Echo 会话线程隔离进程、空闲 TTL 回收、技能根一致才复用连接（防 `extraRoots` 串台）。
  - `turn-runner.ts`：`thread/start` / `thread/resume`（`excludeTurns:true`；archived → unarchive 重试、closing → 退避重试、`active writer` → `thread/fork` 分叉、rollout 丢失 → 新线程兜底）；通知映射为现有 `TraceBlock`（reasoning / assistant_text / tool_group，含 Codex 内部子代理活动折叠为工具步骤）与 `turn/plan/updated` Todo；审批与提问通过 `ApprovalBroker` 复用 `clarify` 卡片挂起回传 RPC；支持 `turn/interrupt` 中止与 `thread/compact/start`。
- **MCP 桥与专属工具**（`electron/echo-mcp-server.ts` + `team/mcp/`）：
  - electron-vite 独立第二入口打包为 `out/main/echo-mcp-server.js`（已在 `electron-builder.yml` 配置 `asarUnpack`）；纯 stdio MCP 代理通过 127.0.0.1 loopback HTTP + 每会话随机 Bearer token 调主进程 bridge。
  - 工具去重：`web_search` / `update_plan` / `ask_user_question` / `load_skill` **不挂 Echo MCP 版**，直接用 Codex 原生；只挂 8 个 Echo 领域/语音工具 + `save_memory_note`（只写 token 绑定 Agent 自己的记忆空间）+ `save_artifact`（只写自己 `artifacts/`）。
  - **`invoke_agent` 权限硬隔离**：只有 `role==='main'` 的会话 `tools/list` 才含此工具；服务端 bridge 对非 main token 调用直接返回 **403**；主助理单轮委派次数上限默认 6 次。子 Agent 正文写 `@` 不会触发任何进程。
- **Agent Team 存储与调度**（`agent-store.ts` / `team-storage.ts` / `skills-mounter.ts` / `team-instructions.ts` / `team-engine.ts`）：
  - 首次种子：固定主助理（`main-assistant`）+ 2 个起始成员（资料专家、写作专家，用户可删改）；名字唯一（大小写不敏感防 `@` 歧义）。
  - 三空间目录全部在 `<学习库>/点亮灯火/agents/<id>/` 下：`workspace/`、`artifacts/`、`memory/` + `MEMORY.md` + `SOUL.md` + `agent.json`。
  - 技能只物化该 Agent 勾选且已启用的技能到受控 runtime 目录挂载 `extraRoots`，并尽量按 `skills.config` 禁用非 Echo 的外部技能路径。
  - 私聊线程与群聊成员线程分离（不同 `externalThreadId`），共享人设/技能/记忆；群聊被 @ 成员严格串行（后答者拿增量 `<room_history>`）；无 @ 默认主助理。
- **四家本机历史只读搜索**（`electron/lib/echo/local-search/`）：
  - 纯 TS 分词与打分（支持 `repo:`/`path:` 词首操作符、`includeSubagents` 开关、snippet 高亮、预览接口强校验只允许搜索根目录内文件路径）。
  - Codex（含 `.jsonl.zst`、过滤 `source.subagent`/`internal_*` 与 `<environment_context>` 伪用户消息）、Claude（过滤 `isMeta`、`tool_result` 伪 user、`<command-name>`）、DSH（`fzstd` **多帧连续解压**，实测本机 42 帧真实文件完整解出 94 行事件；过滤非 `user` 的 `source.kind` 与 `Current runtime context.`、版本 >4 与子代理、同目录最高版本选择）、Pi（`session_info` 标题与消息格式；未安装时正常空态）。
  - 本机搜索只做「预览原文 / 引用到当前输入框」（Q6B），不提供原生接管续聊；个人 Codex 搜索根目录不包含 Echo 专属 CODEX_HOME。
- **方案 1 界面与「醒目 @」硬要求落地**（`src/store/echo-team.ts` + `src/components/echo/team/`）：
  - 左栏顶部「录音/配置」图标标识入口（点主对话行或成员行回对话）+ 常驻置顶精简主对话行（32px 主助理玩偶头像 +「主对话」，无成员数副标题）+ 下方 `专属 Agent`（分组行右侧 `＋ 新增` 按钮 hover/focus 才浮现，成员行状态仅运行圆环图标/无状态文字两态）每个成员 1 个固定窗口（在素材/配置标签下也常驻，点它们自动切回对话标签）+ `＋ 新增` Agent 编辑弹窗（名字/头像/专长/人设/模型/思考强度/专有技能子集/权限档位/是否带卷宗；harness 下拉预留未来选项）+ `本机历史会话搜索` 弹窗入口。
  - **主助理 @ 成员一眼可见（双重呈现）**：
    1. 主助理调 `invoke_agent` 时**立即**在群聊流生成醒目的委派气泡（`data-testid="echo-team-delegation-card"`）：顶部大字「主助理 艾特了」+ **实心橙色大胶囊 `@成员名`**（白字橙底 `BigMentionBadge`，`data-testid="echo-delegation-mention-*"`）+ 运行状态灯 + 任务块 + 成员回答流 + 产物文件卡片 + 默认折叠工具轨迹；成员完成或审批挂起实时原地更新。
    2. 主助理正文里的所有 `@成员名` 也会经 `MentionText` 自动渲染成同色实心高亮标签（`data-testid="echo-inline-mention"`）。
  - Agent 固定窗口含 4 个页签：`私聊`（独立上下文）｜`工作记录`（它在群里的任务/发言索引）｜`产物`（列表+Markdown 预览+打开目录）｜`记忆`（`MEMORY.md` 与主题文件查看）。
  - 配置页新增第 3 子 Tab **`Agent 团队`**（`data-testid="echo-config-tab-team"`）：Codex 命令覆盖与连接测试、单轮最大委派次数、默认权限参考与成员概览；保留原技能与上下文页签（含 `echo-profile-goto-btn`）。

### 删除的旧自研 Agent 代码与测试迁移

- 已删除：`electron/lib/echo/loop.ts`、`echo-llm.ts`、`compaction.ts`、`clarify.ts`（推理循环与旧自研挂起）；前端死代码组件 `EchoChatPanel.tsx`、`EchoComposer.tsx`、`EchoModelMenu.tsx`、`EchoOrganizePicker.tsx`、`TraceGroupView.tsx`。
- 保留并复用：`tools.ts`（含最新 main 的 `disabledTools` 执行层拦截，MCP 与 Codex 双层一致）、`context-search.ts`、`skills.ts`、`session-store.ts`、语音/ASR/素材引擎与 `src/store/echo.ts` 中的素材/技能状态；写作助手与博客旁读未动。
- 测试迁移：删除只针对已删 loop 的 4 个单测与 4 个纯 loop E2E spec；`tests/echo-clarify.test.ts` 改写为 `ApprovalBroker` 测试；`echo-bug-b-ui` / `echo-interaction-navigation` / `echo-settings-navigation` 迁移到 Team 模型；新增 `tests/echo-team-store.test.ts`、`tests/echo-team-ui.test.tsx`、`tests/echo-team-engine.integration.test.ts`（真 spawn fake app-server + 真 MCP stdio 子进程闭环）、`tests/echo-local-search.test.ts`（含多帧 zstd 拼接 fixture）；新增 E2E `e2e/specs/echo-agent-team.spec.ts` 并同步 `e2e/source-map.json`。素材/设置页「正在聊《…》」挂载横幅与「× 取消挂载真移除」已接入统一 `mountedMaterialId` 语义。

### 验证证据与剩余验收项

- **已通过**：Echo 域 31 个测试文件定向 vitest **118 通过 + 1 原有真 ASR 用例跳过，0 失败，0 未捕获错误**；`npx electron-vite build` 通过（确认 `out/main/echo-mcp-server.js` 独立产出）；`npm run docs:check` 通过。
- **用户授权后的 E2E 与真实 Codex 冒烟（2026-12-24 下午已完成）**：
  - **Echo E2E**：`node scripts/e2e-echo-run.cjs`（隔离 `.e2e-out`、随机 CDP 端口、`--use-mock-keychain`、`caffeinate`、workers=1、0 retry）**5 passed（约 29–31s）**，覆盖：① 主助理委派实心橙色 `@资料专家` 大胶囊与正文 `@` 高亮、新增 Agent 固定窗口、4 页签切换、搜索弹窗开关、配置 `Agent 团队` 子 Tab；② 审批卡「本次允许」→ Codex 收到 `accept`、「拒绝」→ `decline`；③ 用户 @ 只唤起指定成员、私聊隔离不污染主群聊；④ 真实 MCP 子进程写产物与记忆并在主助理产物/记忆页签与预览弹窗展示；⑤ 本机 Codex 磁盘 JSONL 搜索命中 → 预览 → 引用进输入框。退役了绑定已删自研 loop 的旧 loop E2E spec（`source-map.json` 与 `e2e-echo-run.cjs` 已同步）。
  - **真实 Codex 冒烟**：`node scripts/smoke-echo-codex.mjs`（脚本已入库可复跑；临时学习库 + 临时独立 `CODEX_HOME` 同步认证，不污染个人会话）**通过**：Turn 1 直接问答 4.8s 返回 `"5"`；Turn 2 真实 `invoke_agent` 委派 10.6s 完成，成员资料专家返回 `"27"`，主助理回复 `"我请 @资料专家 直接口算这道题。@资料专家 算出的结果是：27"`；个人 `~/.codex/sessions` 文件数 **13→13 不变**。
  - **真 Codex 才暴露并已修复的 4 个 bug**（均补了回归测试或集成断言）：
    1. `app-server` 子命令重复（`prefixArgs` 与默认 `args` 各传一次导致 Codex 报 `unrecognized subcommand 'app-server'`）：三处调用改传 `args`，客户端加防重复兜底，fake 记录 `process.argv` 断言恰好一个 `app-server`。
    2. MCP `default_tools_approval_mode: 'auto'` 触发 Codex Guardian 自动审查拒绝 `invoke_agent`：改为 `'approve'`（Echo 自有白名单 MCP 工具预授权，工具内部仍有 token 角色与目录边界硬校验）。
    3. 用户在正文引述 `@名字` 时无边界匹配导致误判为直接点名跳过主助理：新增 `extractTextMentionIds` 要求词首/空白/标点边界 + 名字后缀边界，附单测。
    4. 早期启动报错未在群聊显示 & 被拒工具只发 `item/completed` 导致轨迹漏显：失败兜底生成主助理错误气泡，被拒/无 start 的 completed 工具补建轨迹项。同时主群聊补齐「主助理产物 / 主助理记忆」页签（主助理三空间同样可查）。
  - 回归后 Echo 域定向 vitest **119 通过 + 1 原有真 ASR 跳过、0 失败**，`npx electron-vite build`、`npm run docs:check` 全绿。
