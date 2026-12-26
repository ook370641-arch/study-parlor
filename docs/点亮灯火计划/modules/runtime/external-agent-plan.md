---
status: planned
---

# 点亮灯火 · 接入本机 Agent（Codex 优先）总体方案：Agent 导入、技能/工作区与本机搜索

> 状态说明（2026-12-26）：Codex app-server 运行时与部分本机搜索已落地；Agent 导入、外部技能根等仍为提案（故保留 `status: planned`）。执行前须先对照代码与 runtime README。

> 提案日期：2026-12-24 ｜ 状态：**方案待拍板（拟登记 D23）** ｜ 本文只做方案与源码核查，不含业务代码改动。
> 核心动机：不再自研打磨 Echo 的 Agent 大脑，把推理、工具调用、规划、压缩、续聊交给用户本机已经很强（且已登录付费/订阅）的 **Codex CLI（`codex app-server`）**；点亮灯火（Echo）退到它最擅长、也最有差异化的位置：**录音/素材库 + 夜航简报上下文 + 卷宗画像 + 技能配置 + 工作区与交互外壳 + 本机 Agent 会话统一搜索/导入**。

---

## 0. 一页结论（先看这里）

1. **路线推荐：Codex `app-server` 结构化接入为主，现有原生 loop 降级为兼容/兜底模式。**
   - 不采用 PTY 终端模拟（Orca 给 TUI 用的那套），也不继续优化自研 `tool_calls` loop。
   - 直接 spawn 本机 `codex app-server`（stdio，换行分隔 JSON-RPC / NDJSON），复用用户现有 `~/.codex` 登录态与订阅额度。
2. **Orca 代码就在本机，已实读核实**：`/Applications/Orca.app` v1.4.319（`com.stablyai.orca`，commit `f1984e7b...`），核心包在 `Contents/Resources/app.asar`（已解包到 `/tmp` 只读分析）。Orca 的 Codex 聊天同样走 `codex app-server`（握手 `experimentalApi: true`），不是它自己的模型 loop。
3. **Agent 导入入口 = 三件事一起做完**（用户说的「导入」可能指其中任意一种，方案全部覆盖）：
   - **接入本机 Agent 运行时**：自动探测（PATH + 登录 shell PATH 水合 + 常见安装目录 + 用户覆盖命令 + 手动选二进制）→ 能力探针 → 注册成 Echo 可选 Agent。
   - **导入本机历史会话**：扫描本机 Codex / Claude Code 会话文件，搜索、预览，然后「直接续聊 / Fork 副本续聊 / 跨 Agent 转换导入 / 存为只读记录」。
   - **迁移外部配置与技能**：调用 Codex 原生 `externalAgentConfig/detect` 与 `externalAgentConfig/import`，把 Claude / Cursor 的技能、MCP、AGENTS.md、历史会话等迁移进 Codex，带差异预览和备份，绝不静默改用户全局配置。
4. **本机搜索逻辑 = 三层完整落地**：
   - **本机 Agent 历史会话搜索**（对标 Orca `aiVault.searchSessions`）：独立 worker 增量扫 JSONL + 倒排索引（中文 bigram + 英文标识符分词）+ `repo:`/`path:` 操作符 + 标题/正文多路召回 + 游标分页 + 原文 presence 校验。
   - **工作区文件模糊搜索**：优先用 Codex 原生 `fuzzyFileSearch`，配 Echo 纯 TS 文件名扫描兜底，服务 `@` 引用与文件挂载。
   - **让 Agent 也能搜本机资料**：把 Echo 现有的转写检索、学习库五域检索（复用 `.catalog.json` 摘要）、卡片/待办读写包装成本地 **MCP server**，通过 `thread/start` 的 `config` 覆盖**按会话注入**，不改用户 `~/.codex/config.toml`。
5. **技能与工作区**：
   - 技能：继续编辑 `<学习库>/点亮灯火/skills/` 下的 `SKILL.md`；运行前把**已启用**技能物化到干净目录，用 Codex 原生 `skills/extraRoots/set` 挂载；用户在输入框显式 `/技能名` 时，用 `UserInput` 原生 `{ type: 'skill', name, path }` 触发。现有 frontmatter 多出的 `tools`/`type` 字段 Codex 解析器会忽略（已读 `skills/src/parser.rs` 验证），不会报错。
   - 工作区：默认工作目录放在 **`<学习库>/点亮灯火/workspace/`**（仍在 D5 允许写入目录内，但与 Echo 自身 `sessions/`、`skills/`、设置文件隔开），支持添加学习库外的项目目录为额外工作区；学习库原目录（`notes/`、`writing/` 等）**永不进入 `writableRoots`**。

### 本机实测环境（2026-12-24 只读探测）

| 项 | 实测值 |
| --- | --- |
| Orca 应用 | `/Applications/Orca.app`，v1.4.319，`com.stablyai.orca`；支持 40+ TUI Agent 配置、Claude/Codex/ACP 原生聊天、AI Vault 会话历史与 FTS5 搜索 |
| 本机 Codex CLI | `~/.nvm/versions/node/v24.21.0/bin/codex`，`codex-cli 0.155.1`（支持 `app-server`、`exec`、`mcp`、`plugin`、`agents`） |
| 本机 Claude Code CLI | `~/.local/bin/claude`，版本 `2.1.280`（Orca 当前正以 `--output-format stream-json` 子进程方式运行它） |
| Codex 会话体量 | `~/.codex/sessions` 4.5 MB + `archived_sessions` 3.1 MB，共 15 个 `.jsonl` |
| Claude 会话体量 | `~/.claude/projects` 2.3 MB，共 3 个 `.jsonl` |
| 本机技能目录 | `~/.agents/skills` 1.2 MB；`~/.codex/skills` 444 KB |
| Electron / Node 约束 | 本项目 Electron `30.5.1`（内置 Node 20 系，**没有**内置 `node:sqlite`；原生 `better-sqlite3` 会带来 Windows NSIS 打包与 rebuild 成本） |

---

## 1. Orca 源码核查：学什么、不学什么

以下引用路径均为 Orca `app.asar` 内逻辑路径（`out/...`），以及本机 Codex 源码仓库 `~/Desktop/工作/Agents/codex/codex-rs/...`。

### 1.1 Orca 的三套东西要分清

| Orca 子系统 | 代码位置 / 关键事实 | Echo 是否借鉴 |
| --- | --- | --- |
| **终端 TUI 托管**（把 `claude` / `codex` 交互界面跑在 PTY 里，靠 `--prefill`、粘贴、ANSI 光标信号注入文字） | `out/shared/agent-launch/catalog/tui-agent-config.js`（40+ Agent 的 `detectCmd`、`promptInjectionMode`、`draftPasteReadySignal`、`ctrlEnterEncoding`） | **不学**。Echo 已有自绘对话流与轨迹组件，模拟按键脆弱且违背需求 |
| **原生聊天 / 结构化运行时**（Codex 走 `app-server` JSON-RPC；Claude 走 `--output-format stream-json --input-format stream-json`；其他如 OpenCode 走 ACP） | `out/main/chunks/packed-backend-lazy-agents-*.js`：`codex app-server` 握手 `initialize` → `notify('initialized')`；`thread/start`、`thread/resume({ excludeTurns: true })`、`turn/start`；技能用 `skills/extraRoots/set` | **重点借鉴**：进程生命周期、resume 冲突处理、技能根目录挂载、审批与澄清映射 |
| **AI Vault 会话历史与本机搜索**（只读扫描各 CLI 落盘 JSONL → SQLite FTS5 → 统一搜索/恢复） | `out/shared/ai-vault/**`、`out/main/chunks/node-session-scanner-*.js`、`session-search-worker-entry.js`、`out/cli/session-search/` | **重点借鉴逻辑，替换存储实现**：增量字节偏移、哈希校验、查询操作符、标题 fit 分级、游标分页 |

### 1.2 Orca 做得极好、直接搬思路的 6 个细节

1. **登录 shell PATH 水合与重探测**：GUI 启动的 Electron `process.env.PATH` 常缺 nvm/volta/homebrew 路径。Orca 刷新按钮文案就是「Re-read your shell PATH and re-detect installed agents」，并返回 `pathSource` / `shellHydrationOk`。Echo 照搬：检测时先跑用户 `$SHELL -ilc` 提取 PATH，超时 3s 兜底，缓存结果，允许手动「重新探测」。
2. **`agentCmdOverrides` 与 `agentDefaultEnv`**：允许用户为某 Agent 配自定义命令（程序 + 前缀参数）和专属环境变量，解析后走绝对路径校验。避免直接 `exec("...")` 字符串拼接造成 shell 注入。
3. **resume 的真实坑与对策**（Orca `packed-backend-lazy-agents` 中全部有专门代码分支）：
   - `thread is archived` → 先 `thread/unarchive` 再 `thread/resume`；
   - `thread is closing` → 等待关闭收尾后重试一次；
   - **`thread already has an active writer`（-32600）** → 该会话正被 Codex 桌面端或另一个 app-server 进程占用写入！Orca 抛 `conversationOpenElsewhere`；Echo 做得更顺滑：**提示「此会话正在其他窗口打开」并一键 `thread/fork` 出副本继续聊**，或只读打开；
   - `rollout` 丢失但本地允许新建 → 回退 `thread/start` 新线程并明确标记「原历史文件已不在磁盘，已开新上下文」。
4. **`skills/extraRoots/set` 是连接级、替换式状态**：Codex 源码 `ext/skills/src/host_service.rs` 的 `set_extra_roots` 是 `*roots = extra_roots` 并清空缓存，不是按 thread 隔离。Orca 因此做了共享/独立 server 的 lease 管理。**Echo 对策更简单：每个活跃 Echo 会话（或相同 workspace+技能集签名的会话池）使用独立 `codex app-server` 子进程**，天然隔离 `extraRoots`、`config` MCP 覆盖与模型设置，不引入 Orca 那套几千行共享 lease 复杂度。
5. **索引时清洗 harness 噪音**：Orca 专门写过多轮迁移（`codex_environment_context_files_version`、`claude_harness_title_files_version`、`codex_request_context_files_version`）把 `<environment_context>`、`<user_instructions>`、`# AGENTS.md instructions` 等伪用户消息排除出标题和正文索引。Echo 第一版解析器就内置这些过滤规则。
6. **查询操作符只在 token 边界识别**：Orca `splitAiVaultSearchQuery` 用 `/(repo|path):/iy` 且要求前一个字符是空白，因此 `myrepo:x`、`https://...` 里的冒号不会被误吃；空值操作符丢弃；引号未闭合时回退普通裸词。直接照搬。

### 1.3 本机 Codex 0.155.1 原生能力清单（已核对生成的 TS 协议类型）

| 方法 | 参数 / 返回要点 | 在 Echo 的用途 |
| --- | --- | --- |
| `initialize` / `initialized` | `clientInfo`, `capabilities: { experimentalApi: true, ... }` | 握手与实验能力开启 |
| `thread/start` | `model`, `cwd`, `approvalPolicy`, `sandbox`, `config`（key-value 覆盖）, `baseInstructions`, `developerInstructions`, `ephemeral`, `threadSource` | 新建 Echo 会话对应 Codex 线程，注入卷宗、MCP、沙箱 |
| `thread/resume` | `threadId`（优先），支持 `developerInstructions`、`config`、`excludeTurns: true` | 恢复已有线程（含从本机导入的 Codex 会话） |
| `thread/fork` / `thread/unarchive` | `threadId` 等 | 冲突会话 Fork 副本继续；恢复已归档会话 |
| `thread/turns/list` / `thread/items/list` / `thread/read` | 分页游标 | `excludeTurns` 后按需拉历史，避免超长会话一次性爆内存 |
| `thread/list` | `cursor`, `limit`, `cwd`, `archived`, `searchTerm`, `sortKey`, `useStateDbOnly` | 补充拉 Codex 已知线程元数据与标题（搜索主力仍是本地全量索引） |
| `turn/start` | `threadId`, `clientUserMessageId`, `input: UserInput[]`, `cwd`, `approvalPolicy`, `sandboxPolicy`, `model`, `effort`, `summary`, `outputSchema` | 发送用户消息；参数可直接覆盖本轮 cwd/模型/思考档 |
| `turn/steer` / `turn/interrupt` | steering 输入 / 中断当前 turn | 用户中途插话（优先 steer，可切回旧版「打断重发」）；停止按钮 |
| `thread/compact/start` | `threadId` | 输入 `/compact` 时触发 Codex 原生上下文压缩 |
| `skills/extraRoots/set` | `{ extraRoots: AbsolutePathBuf[] }` | 挂载 Echo 已启用技能根目录 |
| `skills/list` | `{ cwds?: string[], forceReload?: boolean }`（协议实现支持游标分页） | 在技能配置页展示 Codex 实际看到的技能，做「预览 Codex 视角」 |
| `fuzzyFileSearch` | `{ query, roots, cancellationToken }`（另有 `sessionUpdated`/`sessionCompleted` 通知） | 输入 `@` 时模糊搜索工作区文件 |
| `model/list` | 模型与 reasoning effort 选项 | Codex 模式下拉模型列表 |
| `externalAgentConfig/detect` | `{ includeHome, cwds, maxSessionAgeDays, maxSessions, migrationSource }` → `{ items, connectors }` | 探测可从 Claude / Cursor 迁移的配置、技能、会话等 |
| `externalAgentConfig/import` | `{ migrationItems, migrationSource, source, providerId }`；进度/完成通知 `externalAgentConfig/import/progress`、`/completed` | 把选中的会话/技能/配置正式导入 Codex |
| `externalAgentConfig/import/readHistories` | 读取导入历史 | 展示已导入记录，配合 Echo 幂等表防重复导入 |

补充已核实的类型细节：

- `UserInput` 支持 `{ type:'text', text, text_elements }`、`{ type:'image', url }`、`{ type:'localImage', path }`、`{ type:'audio', url }`、`{ type:'localAudio', path }`、**`{ type:'skill', name, path }`**、**`{ type:'mention', name, path }`**。
- `externalAgentConfig` 的 `migrationSource`：本机源码 `external-agent-migration/src/migration_source.rs` 默认是 Claude（`Cla`），传 Cursor 对应 source 标识时走 `Cur`（实现时以 Codex 导出的 source 常量或实测值为准，不写死猜测字符串；Codex 会话本身不需要走此接口，原生 `threadId` 直接 resume）。
- 可迁移 `itemType` 共 10 类：`AGENTS_MD`、`CONFIG`、`SKILLS`、`PLUGINS`、`MCP_SERVER_CONFIG`、`SUBAGENTS`、`HOOKS`、`COMMANDS`、`MEMORY`、`SESSIONS`。
- `config`（`thread/start` 的 `HashMap<String, JsonValue>`）在 Codex `config_manager.rs` 中作为 **dotted CLI overrides** 合并，所以 MCP 注入要写点号键（已读测试验证），例如：

```ts
const threadConfigOverrides: Record<string, unknown> = {
  'mcp_servers.echo.command': mcpCommand,          // process.execPath（Electron run-as-node）
  'mcp_servers.echo.args': [mcpServerJsPath],
  'mcp_servers.echo.enabled': true,
  'mcp_servers.echo.env': { ELECTRON_RUN_AS_NODE: '1', ECHO_LIBRARY_PATH: libraryPath },
  'mcp_servers.echo.startup_timeout_sec': 15,
  'mcp_servers.echo.default_tools_approval_mode': 'auto', // auto/prompt/writes/approve；工具本身有白名单与路径护栏
  'mcp_servers.echo.enabled_tools': enabledMcpToolNames,  // 来自配置页勾选的工具白名单
}
```

> 注意：`McpServerTransportConfig` 带 `#[serde(deny_unknown_fields)]`，因此 `env`、`args`、`command` 等必须放在上述字段里，不能往里塞自造字段。`default_tools_approval_mode: 'auto'` 只针对 Echo 自建 MCP server，其每个 handler 内部仍强制执行 D5 目录边界校验。

---

## 2. 目标架构：Echo 从「Agent 实现者」变成「Agent 宿主」

### 2.1 分层结构

```text
渲染进程（React + Zustand，沿用 Echo 3 标签外壳与 Codex 式会话流组件）
  ├─ 对话页：Agent 胶囊 / 工作区胶囊 / 模型与思考档 / `/` 技能选择 / `@` 文件引用
  ├─ 导入弹窗 EchoAgentImportDialog：运行时接入｜历史会话导入｜配置与技能迁移
  └─ 搜索界面：侧栏快捷过滤 + Ctrl/Cmd+K 本机搜索浮层（跨 Codex / Claude / Echo）
        │  IPC（contextIsolation: true，全部走 IpcApi typed facade）
        ▼
主进程 electron/lib/echo/agent/
  ├─ runtime-registry.ts        # ExternalAgentAdapter 接口、默认后端选择、按 sessionId 路由
  ├─ codex-app-server-client.ts # spawn/NDJSON JSON-RPC 编解码、pending map、server request 派发、超时/杀进程
  ├─ codex-session-pool.ts      # 每会话独立 app-server 进程、空闲 TTL 回收、崩溃退避重连与 resume
  ├─ codex-adapter.ts           # thread/turn 映射、resume 冲突表、事件 → EchoTurn/TraceBlock
  ├─ native-loop-adapter.ts     # 包一层现有 loop.ts（旧会话与无 Codex 机器兜底）
  ├─ agent-detect.ts            # PATH 水合、override、常见安装路径、--version 与能力探针
  ├─ workspace-manager.ts       # 工作区 CRUD、cwd/writableRoots 红线校验、AGENTS.md 模板初始化
  ├─ skills-materializer.ts     # 把「已启用」Echo 技能物化到干净 root（复制非 symlink）
  └─ session-importer.ts        # 只读导入映射、Codex 原生外部迁移调用、幂等表
独立辅助进程（stdio MCP server）
  └─ electron/lib/echo/mcp-server.ts
        ├─ 复用从 tools.ts 抽出的纯函数 echo-tool-core.ts
        └─ 所有写路径强制 assertInsideEchoDir；读路径强制白名单与域开关
搜索 Worker（worker_threads）
  └─ electron/lib/echo/search/
        ├─ session-scanner.ts   # Codex/Claude/Echo JSONL 增量解析与噪音过滤
        ├─ session-index.ts     # 中文 bigram + 英文标识符倒排索引、持久化分片
        └─ session-query.ts     # repo:/path: 操作符、短语/AND 级联、排序、snippet、游标
```

### 2.2 为什么 MCP 桥接比「让 Codex 直接读学习库」更好

- **业务规则只写一份**：现有 `tools.ts` 的卡片/待办/转写/上下文检索逻辑抽出纯函数后，原生 loop 和 MCP server 共用，定向单测原封不动继续跑。
- **不污染全局配置**：通过 `thread/start` / `thread/resume` 的 `config` dotted overrides 注入，关掉 Echo 后用户平时自己开 Codex 完全不受影响。
- **渐进披露**：Codex 原生技能系统负责 `SKILL.md` 的发现与按需读取；学习库 5 域摘要仍走 `search_parlor_context`（摘要片段）→ `read_parlor_items`（最多 8 篇正文）两步，不把所有 `.md` 正文塞上下文。
- **辅助进程打包路径**：开发时直接指向源码编译产物；打包版 `electron-builder.yml` 需为 MCP helper 配置 `asarUnpack`（或 `extraResources`），主进程把 `app.asar` 路径映射到 `app.asar.unpacked`，并用 `process.execPath` + `ELECTRON_RUN_AS_NODE=1` 启动（Windows/macOS 都不依赖系统另装 Node）。这一点要写进打包验收测试。
- **MCP 工具清单（首期）**：现有 `tool-defs.ts` 注册表共 10 个工具，平移其中 7 个到 MCP：`get_transcript`、`search_echo`、`save_event_card`、`save_todos`、`search_parlor_context`、`read_parlor_items`、`web_search`。其余 3 个由 Codex 原生能力替代：`load_skill`（原生 `extraRoots` 技能目录）、`ask_user_question`（原生 `item/tool/requestUserInput` 提问）、`update_plan`（原生 `turn/plan/updated` 计划事件）。语音侧预留的 `get_audio_insights` / `listen_audio_segment` 放 P1 加入（对接 T17 已备好的接口）。

---

## 3. Agent 导入入口：完整产品与逻辑设计

### 3.1 三个统一入口（入口位置固定，不增加第四顶级标签）

保持 D11 的三标签 `对话 / 素材 / 配置` 不变：

1. **对话页 Composer 底栏 `Agent` 胶囊**：显示当前运行时，如 `Codex · 0.155.1 ▾`。下拉含：本机已检测 Agent 单选列表、「跟随 Echo 默认」、分隔线、「**导入本机 Agent / 历史会话…**」（打开统一导入弹窗）。
2. **对话页左栏会话列表顶部搜索框右侧 `⇅ 导入` 小图标按钮**：直接打开导入弹窗并定位到「历史会话导入」Tab（方便搜本机旧会话并导入）。
3. **配置页新增第三个子 Tab `Agent`**（与 `技能`、`上下文` 并列）：放默认 Agent、命令覆盖、沙箱与审批档位、MCP 工具暴露开关、工作区管理，并提供「打开导入向导」按钮。全局 `Settings → 点亮灯火` 仍只放默认运行时入口或跳转回 Echo（尊重 D16 唯一设置入口约定）。

### 3.2 导入弹窗 `EchoAgentImportDialog`（3 个子 Tab）

#### Tab 1：本机 Agent（运行时接入）

界面结构（沿用现有 Muse/Connectors 圆角白卡行列表）：

```text
本机 Agent                         [↻ 重新读取 PATH 并探测]
┌──────────────────────────────────────────────────────────────┐
│ ● Codex   已连接  v0.155.1   订阅登录正常   支持原生对话/技能/恢复 │
│   ~/.nvm/.../bin/codex（来自登录 shell PATH）  [测试] [命令设置] │
├──────────────────────────────────────────────────────────────┤
│ ○ Claude Code   已安装  v2.1.280   可导入其历史会话至 Codex 续聊  │
│   ~/.local/bin/claude                    [测试] [命令设置]      │
├──────────────────────────────────────────────────────────────┤
│ + 手动添加路径或自定义命令…   （macOS/Windows 原生文件选择器）     │
└──────────────────────────────────────────────────────────────┘
Echo 默认运行时： (•) Codex app-server   ( ) 内置原生 Loop（兼容兜底）
```

**探测流水线（`agent-detect.ts`）**：

1. 内置候选描述表（P0 只启用 `codex`；`claude` 先作为「可探测/可导入会话」来源展示，直连运行适配器留到扩展阶段）：

| 字段 | codex | claude（会话来源） |
| --- | --- | --- |
| `detectCmd` / 别名 | `codex` | `claude` |
| 常见额外目录 | `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin`、nvm/fnm/volta 当前版本 bin 目录；Windows `%APPDATA%\npm`、`%LOCALAPPDATA%\Programs\...` | 同左，外加 `~/.claude/local/` |
| 版本探针 | `--version`（超时 3s） | `--version`（超时 3s） |
| 运行时能力探针 | `app-server` 子命令存在 + 试启动后 `initialize` 握手成功（超时 5s，立即关闭） | 仅记录已安装，不进入默认聊天池 |

2. **解析优先级**：用户 `commandOverride` → 已缓存有效路径（校验文件仍存在）→ 水合后的登录 shell PATH → 常见绝对路径 → `process.env.PATH`。
3. **跨平台 spawn 注意**：Windows 下 npm 安装常是 `codex.cmd` shim，Node `spawn(..., { shell: false })` 不能直接执行 `.cmd`。统一在 `resolveExecutable` 中识别 `.cmd/.bat`，解析其真实目标（优先找到底层原生二进制或 JS 入口用 `node` 启动），或用严格转义的 `cmd.exe /d /s /c` 包装；**禁止**把用户提示词或路径直接拼进未经转义的 shell 字符串。
4. **登录态检查**：Codex 可通过 `account/read` 与 `getAuthStatus` 检查登录状态；未登录时给出「复制 `codex login` 命令」按钮（不在 Echo 内嵌假登录页）。
5. **手动添加**：支持文件选择器选二进制，或输入「程序 + 参数」模板；保存前必须运行 `--version` 探针，失败不落库并给出 stderr 尾部摘要。

数据结构（存于全局 `~/.studyparlor/state.json`，属于用户机器配置而非学习库内容）：

```ts
export type EchoAgentProfile = {
  id: string                       // 'builtin-codex' | 'custom-<uuid>'
  provider: 'codex' | 'claude'
  displayName: string
  commandOverride: string          // 空串表示自动探测，如 '/usr/local/bin/codex'
  prefixArgs: string[]             // 自定义包装命令的固定前缀参数
  env?: Record<string, string>     // 非敏感环境变量（如 CODEX_HOME）
  enabled: boolean
  isDefault?: boolean
  cachedDetection?: {
    resolvedCommand: string
    version: string
    source: 'override' | 'cache' | 'shell-path' | 'well-known' | 'process-path' | 'manual'
    checkedAt: string
    appServerSupported?: boolean
    authStatus?: 'ready' | 'unauthenticated' | 'unknown'
  }
}
```

#### Tab 2：历史会话导入（搜索 + 预览 + 4 种处置动作）

**左侧来源与搜索，右侧原文预览**：

- 来源筛选：`全部` / `Codex` / `Claude Code` / `Echo 已有会话`；目录筛选：`当前工作区` / `学习库相关` / `全部目录`；时间筛选（近 7 天 / 30 天 / 全部，映射 `since`）。
- 列表项：来源徽标、会话标题、`repo`（cwd 末两级目录）、更新时间、命中消息片段（`<mark>` 高亮）、是否已在 Echo 导入过（显示「已导入 · 去打开」）。
- 预览区：只读渲染最近 N 条 user/assistant 消息（分页加载更多），不展示无关工具原始 JSON；标明原文件路径和「源文件只读，不改动」。

**选中会话后的动作矩阵（逻辑全部在 `session-importer.ts` + `codex-adapter.ts`）**：

| 场景 | 按钮文案 | 实现方式 | 对磁盘的写入 |
| --- | --- | --- | --- |
| Codex 会话，想直接在 Echo 里接着聊 | **「在 Echo 中继续（原生恢复）」** | 新建 Echo 会话壳（`agentBackend:'codex'`，`externalRef:{ provider:'codex', threadId, cwd }`），打开时 `thread/resume({ threadId, excludeTurns: true })` + `thread/turns/list` 拉历史；归档则自动 unarchive | 不写学习库原目录；后续对话由 Codex 写它自己的 rollout |
| Codex 会话被其他窗口占用 / 或用户不想动原线程 | **「Fork 副本继续」** | 调 `thread/fork({ threadId })` 得到新 `threadId`，绑定到 Echo 新会话 | 由 Codex 生成新 fork rollout |
| Claude Code 会话，想用 Codex 接着聊 | **「转换并导入 Codex 续聊」**（推荐） | ① 调 Codex `externalAgentConfig/detect({ cwds:[session.cwd], maxSessionAgeDays, maxSessions })`，按 `details.sessions` 的源路径精确挑出该会话 `SESSIONS` item（只取 `itemType==='SESSIONS'`，绝不连带导 CONFIG/HOOKS）；② 调 `externalAgentConfig/import` 订阅 progress；③ 从结果与导入历史拿到新 Codex `threadId`，走 `thread/resume`；④ Echo 幂等表记录 `(claude, sourceSessionId) → newCodexThreadId` | 写入 Codex 自身会话库（`~/.codex` 下 rollout/历史记录），**不写学习库**；UI 弹窗明确告知这一点 |
| 任何来源（或不想写 `~/.codex`） | **「导入为 Echo 只读归档」** | 解析消息流为 `EchoSession` 快照（`agentBackend:'imported'`，只读禁发或点「以此为基础开新对话」），写入 `<学习库>/点亮灯火/sessions/<uuid>.json` | 仅写 `<学习库>/点亮灯火/sessions/` |

> **为什么 Claude→Codex 优先用官方 `SESSIONS` 迁移而不是自己拼 prompt**：Codex 官方迁移会保留 user/assistant 消息边界、工具记录与时间顺序并生成合法 rollout（本机 `session_importer.rs` 甚至实现了 `ExistingSessionAppend` 增量追加与导入 checkpoint）。自己拼成一条用户长文本会显著损失模型对历史上下文的理解。
> **兜底方案（B 计划）**：若某版本 Codex 不支持 `SESSIONS` 迁移或单条失败，自动降级为「摘要 + 最近 20 轮对话」作为新 `thread/start` 的首条上下文输入（明确标注「历史摘要导入」）。实现时在集成测试中核对 `externalAgentConfig/import` 返回结构与 `readHistories` 的字段，确认新 `threadId` 提取路径（若返回只给计数，则结合 `thread/list` 按 originator/cwd/时间窗口定位刚创建的线程并校验 rollout 元数据里的来源标记）。

**幂等与防重复规则**：

- 映射表存 `<学习库>/点亮灯火/index/imported-sessions.json`：key = `${sourceProvider}:${sourceSessionId}`，value = `{ targetCodexThreadId?, echoSessionId, sourceContentHash, sourceMtimeMs, importedAt }`。
- 源文件 mtime/size 未变且已导入 → 直接跳转到已有 Echo 会话，不重复导入。
- 源文件之后追加了新内容 → 显示「源会话有新消息」并提供「追加同步」（Codex 原生支持 `ExistingSessionAppend` 时走追加；不支持则提示 Fork 新副本）。

#### Tab 3：配置与技能迁移（进阶，默认全不勾选）

调用 `externalAgentConfig/detect({ includeHome: false, cwds: [工作区路径], maxSessionAgeDays: 30 })`（`includeHome` 默认先关，避免把 `~/.claude` 全量个人配置倒进 Codex；用户点「包含用户主目录」才开）。

按 `itemType` 分组展示检测结果（如 `SKILLS` 发现 12 个、`MCP_SERVER_CONFIG` 发现 3 个、`AGENTS_MD` 2 个）：

- **默认不勾选任何写全局配置的项**。用户勾选后展示目标位置说明（例如技能写到 `~/.codex/skills/...`、MCP 写入 `~/.codex/config.toml`）。
- 执行前自动备份目标文件到 `~/.studyparlor/backups/codex-config-<timestamp>/`，执行中订阅 `externalAgentConfig/import/progress` 显示进度条，结束后按 `ExternalAgentConfigImportTypeResult` 展示「成功 N 项 / 失败 M 项及原因」，失败项支持查看错误详情。
- **原则**：日常 Echo 内自用技能永远走第 5 节的 `extraRoots` 挂载（零全局写入）；Tab 3 只是给「想让 Codex 全局也拥有这些技能/配置」的用户一个受控官方迁移通道。

---

## 4. 本机搜索逻辑：完整设计与算法细节

### 4.1 搜索的三个范围（一次设计，清晰分开）

| 搜索范围 | 面向谁 | 数据源 | 入口 |
| --- | --- | --- | --- |
| **A. 本机历史会话搜索**（对标 Orca AI Vault） | 用户自己（在导入弹窗、搜索浮层里找过去的对话） | Codex rollout JSONL、Claude JSONL、Echo 自有 session JSON | 侧栏搜索 / `Cmd/Ctrl+K` / 导入弹窗 Tab 2 |
| **B. 工作区文件搜索** | 用户 `@` 选文件时 | 当前工作区 roots（Codex `fuzzyFileSearch` 或 Echo 文件树扫描） | Composer `@` 补全菜单 |
| **C. 学习库与录音检索**（给 Agent 用） | Codex Agent（调 MCP 工具） | 点亮灯火转写/卡片 + 学习库 5 域白名单目录 + `.catalog.json` 摘要 | 模型自主调 `echo` MCP server 工具；用户问「我读过什么」时命中 |

另外提供一个**默认关闭**的 MCP 工具 `search_local_sessions`（在配置页「允许 Agent 检索本机其他 Agent 历史会话」开关打开后才暴露）：因为别的项目会话里可能有代码或私密对话，默认不开放给模型，UI 层搜索不受此开关限制。

### 4.2 为什么不用 SQLite FTS5（虽然 Orca 用 FTS5）

Orca 用的是 SQLite 原生绑定 + `worker_threads`，其表结构为 `messages_fts(user_text, assistant_text, tool_text, identifiers, tokenize="unicode61 tokenchars '_.-/+'")` 与 `session_titles_fts(title, prefix='1 2 3')`。

Echo 不照搬 SQLite，原因：

1. 当前 `package.json` **没有任何 sqlite 依赖**，Electron 30（Node 20）无内置 `node:sqlite`。
2. `better-sqlite3` 需要按 Electron ABI 编译原生模块，并增加 Windows NSIS 与 macOS 双架构（`arm64`/`x64`）打包复杂度。
3. **本机实测数据极小**：Codex + Claude 全部 JSONL 加起来约 **10 MB、18 个文件**。即便以后涨到几百 MB，纯 TypeScript 倒排索引跑在 `worker_threads` 里也完全够用，且索引可跨进程快照持久化。

存储位置：全局搜索索引放 **`~/.studyparlor/echo-search/`**，**不放学习库 `点亮灯火/` 里**。原因：它会索引用户其他非学习库项目的 Codex/Claude 会话标题与摘要，放进学习库会污染笔记目录。

### 4.3 增量扫描器（`session-scanner.ts`，在 Worker 线程运行）

**扫描根目录**（只读打开，绝不写源文件）：

- Codex：`$CODEX_HOME/sessions/**/*.jsonl`（默认 `~/.codex/sessions`）、`$CODEX_HOME/archived_sessions/**/*.jsonl`，以及用户配置过的额外 `codexHome`。
- Claude：`~/.claude/projects/**/*.jsonl`（项目目录名是 cwd 路径转义，但 cwd 以 JSONL 内消息行的 `cwd` 字段为准，不靠目录名反推）。
- Echo：`<学习库>/点亮灯火/sessions/*.json`（已有会话，直接读 `turns`）。

**增量算法（对齐 Orca `files` 表的 `byte_offset` + `prefix_hash` 思路）**：

每个文件记录 `{ path, dev, ino, mtimeMs, size, byteOffset, prefixHash, sessionKey, failCount }`：

1. `stat` 后若 `mtimeMs` 和 `size` 未变 → 直接跳过（最快路径）。
2. `size` 增大且 inode 相同 → 校验前 `byteOffset` 字节的哈希（全量重读前缀哈希或抽样块哈希；10MB 级直接流式算 SHA-256 也很快）→ 确认未变则从 `byteOffset` 续读到末尾；**注意尾部半行**：只消费到最后一个 `\n` 的偏移，残余半行留给下次。
3. 文件变小、inode 变化、前缀哈希不符 → 判定文件被重写/压缩，整文件重建该 session 的文档项。
4. 解析失败的文件标记 `state:'failed'`、`failCount++`、记录 `failedMtimeMs`，**只有 mtime 再次变化时才重试**（避免每次扫描卡死在坏文件上，这也是 Orca 的原设计）。

**Codex / Claude JSONL 解析白名单与噪音剔除**：

- 只抽取真实 user / assistant 文本消息；`tool` 输出单独放 `tool` 字段列（`conversation` 范围搜索时完全不查它）；`reasoning` 只抽 `summary` 不抽原始加密载荷。
- **跳过系统注入伪用户消息**：
  - Codex：payload 文本以 `<environment_context>`、`<user_instructions>`、`# AGENTS.md instructions`、`<permissions` 等开头的行；`session_meta` 只用于提取 `id/cwd/timestamp`，不当聊天内容。
  - Claude：`isMeta === true` 的条目、`tool_result` 数组当 user 消息的行（归入 tool 列）、`<command-name>` / `<local-command-stdout>` 包装文本、`"No response requested."` 合成回复（Orca 在 SQL 迁移里专门清理过这条）。
  - 首条有效 user 消息前 80–120 字作为兜底标题，若 Codex 状态库/rollout 内有正式 `thread.name` 或用户改名则优先正式标题。

**并发与取消**：扫描 worker 内并发上限 4；`AbortSignal` 每次读 64KB 块检查一次；索引构建发进度事件 `{ phase:'scanning', scannedFiles, totalFiles, indexedSessions }`；扫描中若收到新查询，不中断索引构建，查询直接查当前快照（除非 freshness 要求等当前批次）。

### 4.4 分词与倒排索引（`session-index.ts`）

**字段列与权重（BM25 加权）**：

| 列 | 内容 | 权重（`conversation` 范围） | 权重（`all` 范围） |
| --- | --- | --- | --- |
| `title` | 会话标题、git branch | 10.0（另走独立标题高优先级召回通道） | 10.0 |
| `user` | 真实用户消息 | 5.0 | 5.0 |
| `assistant` | 助手回复正文 | 2.5 | 2.5 |
| `identifiers` | cwd 路径段、branch、session id 短前缀、命令/文件路径（截断保留） | 0（只在 `all` 或显式标识符查询参与） | 4.0 |
| `tool` | 工具调用名与输出摘要（每条约 2000 字封顶） | 不查 | 0.6 |

**分词器（比 Orca `unicode61` 更适合中文的一点）**：

1. **拉丁字母与数字**：小写折叠；先把连续 `[A-Za-z0-9_.\-/+]` 当标识符整词（如 `context-search.ts`），同时切分 `-`、`_`、`/`、`.` 产生子词（`context`、`search`、`ts`）以及 camelCase 子词。路径类 token 长度 > 64 截断，防畸形长串撑爆词典。
2. **中日韩等无空格文字**：UTF-16 按码点遍历连续 Han 串，抽 **2-gram（bigram）** 入索引；长度 1 的单字词同时入 unigram（仅当查询就是单字时查 unigram）。
   - 查询侧同样处理：中文查询词长度 ≥2 时拆成 bigram 做 AND，并在回表取原文 snippet 时用 `indexOf` 精确验证短语（过滤 bigram 重叠造成的假命中）。这样「灯火」不会变成 FTS5 `unicode61` 里一整串不可拆的巨 token。
3. **位置信息**：为 `title`/`user`/`assistant` 保留轻量位置序号（仅对长度 ≤ 8192 的文本建 position 数组，长文退化为回表原文扫描验证），用于短语 `"..."` 和邻近度加分。

**持久化**：

- 文件：`~/.studyparlor/echo-search/manifest-v1.json` + `postings-<field>-<bucket>.json`（256 个哈希桶）。
- 内存保留完整索引；只有新增/删除消息涉及变化的桶标 `dirty`，防抖 2s 原子写脏桶和 manifest。
- 启动时 worker 先加载 manifest 和 buckets 直接可查（`indexed` 模式毫秒级出旧结果），再后台跑增量扫描把离线期间的新会话补进来。
- 记录 `indexFormatVersion` 与分词器版本号；以后改分词规则 bump 版本，自动后台全量重建，不做脆弱的逐版本 SQL 迁移链。

### 4.5 查询协议、排序与分页（`session-query.ts`）

对外 TypeScript 请求契约（对应 Orca `AiVaultSearchRequestSchema` 的 Echo 简化版）：

```ts
export type EchoLocalSearchRequest = {
  query: string                         // 支持 "精确短语"、'单引号'、repo:xxx、path:yyy 与普通词
  scope?: 'conversation' | 'all'        // 默认 conversation（只搜标题+用户+助手）
  freshness?: 'indexed' | 'wait-until-current' // 默认 indexed；点「立即刷新」或刚结束 turn 后用后者
  limit?: number                        // 默认 20，夹取 [1, 100]
  cursor?: string
  filters?: {
    agents?: Array<'codex' | 'claude' | 'echo'>
    scopePaths?: string[]               // 最多 64 条 cwd 路径
    withinCwd?: string                  // 当前工作区目录（内部归一化为路径集合）
    since?: string                      // ISO datetime，与 updatedAt 比较
    sort?: 'relevance' | 'newest'       // 默认 relevance
  }
}
```

**处理流水线**：

1. **Schema 与边界校验**：区分 `browse`（`query` 为空但有 filters，按 `sort` 返回最近会话列表，供打开导入弹窗时直接展示最近会话）与 `search`；`withinCwd` 与 `scopePaths` 互斥，防止调用方传入两个矛盾范围被静默放宽（照搬 Orca refine 原则）。
2. **Query 解析**：移植 Orca `splitAiVaultSearchQuery` 逻辑，抽出 `terms`、`phrases`、`repoTerms`、`pathTerms`。操作符只匹配 token 起点的 `repo:` / `path:`，空值丢弃。`repo:x` 匹配 `cwd` 或 git root 的 basename（大小写不敏感、支持前缀），`path:x` 匹配 `cwd` / 源文件目录子串。
3. **多路召回合并（预算受控）**：
   - **标题通道**：抽出普通词做标题匹配，复用 Orca `aiVaultTitleFit` 三档：
     - `whole = 3`：全部词按顺序恰好等于标题所有词（最后一词可前缀）；
     - `start = 2`：标题前几词依次匹配（最后一词前缀）；
     - `words = 1`：所有词都以词首边界出现（CJK 字符允许出现在任意位置，因为中文没有词间空格）。
     - 标题候选最多 `candidateLimit/3`（如 1000）条。
   - **正文短语通道**：有 ≥2 词的连续短语或引号短语时先跑短语检索（位置相邻或回表 substring 验证），命中则走 `phrase` 路线。
   - **正文 AND 通道**：短语无结果或词数 <2 时退化为全部词 AND（每个 term 取倒排 postings，按最短 posting list 驱动求交）；`scope === 'conversation'` 时 postings 只合并 `title/user/assistant` 三列，并在回表校验后二次确认命中来自对话列而非 tool 列（对齐 Orca `conversationMatcher` 防 tool 结果混入的设计）。
   - **预算护栏**：单次最多检视 10,000 个 posting、phrase 候选窗口 4,000 条、snippet 回表 2,000 条（数值对齐 Orca 预算常量量级），超出时返回 `truncation: { incomplete: true, reason: 'candidate_budget' }`，UI 底部弱提示「结果较多，可加 repo: 或时间筛选缩小范围」，绝不卡死 worker。
4. **打分**：
   - `BM25(fieldWeight)`：`idf * (tf*(k1+1))/(tf + k1*(1-b+b*dl/avgdl))`，`k1=1.2, b=0.75`（自建正分制，越高越相关；不像 SQLite `bm25()` 返回负值需要取负）。
   - 标题加分：`whole` +50、`start` +30、`words` +15；完整 query 子串出现在标题额外 +20。
   - 邻近度加分：同一消息内查询词间距越小越高（最多 +10）。
   - `sort === 'newest'` 时直接 `updatedAt DESC, sessionKey ASC`；`relevance` 排序为主分，平局用 `updatedAt` 倒序再 `sessionKey` 字典序，保证跨页严格全序（不会出现同一项在第 1、2 页重复）。
5. **游标（Cursor）**：
   - 内容：`{ v:1, qHash, scopeHash, sort, snapshotMaxKey, last: [score, sessionKey], filterHash }`，JSON → base64url。
   - `qHash` 绑定原始 query + filters；用户改了关键词还拿旧 cursor 翻页时返回 `{ kind:'malformed-cursor' }`（UI 自动从头重查，不报错弹窗）。`snapshotMaxKey` 固定本次翻页快照水位，避免翻页中途新消息插入导致结果漂移。
6. **Snippet 与证据（Evidence）**：
   - 找到最高分命中消息后，在原文（去空白折叠后的前 4000 字窗口内）找最靠前的命中词或短语位置，截取 `前 70 字 … 后 150 字`。
   - 返回 `evidence: [{ role:'user'|'assistant', snippet, timestamp }]`（最多 2 条证据片段，用户能在列表直接看出上下文），并附 `title` 本身与命中区间 `ranges`。
   - 每条结果带 `presence`：渲染结果前/点击时快速 `stat` 源文件是否还在——若已被 Codex/Claude 清理则标 `missing`，按钮禁用「继续」并提示「原始会话文件已不在磁盘，可打开 Echo 内已保存副本」。

### 4.6 新鲜度（Freshness）与性能目标

| 模式 | 行为 | 适用场景 |
| --- | --- | --- |
| `indexed`（默认） | 立即查内存索引返回；若内存里标脏或文件 mtime 晚于已扫水位，后台排队增量扫描，下次查询自然带上 | 输入框逐键防抖 150ms 搜索 |
| `wait-until-current` | 先执行一轮带超时的增量扫描（上限 2.5s，超时不报错而是返回现有结果并标 `freshness:'partial'`），再执行查询 | 点「刷新索引」、刚在本机其他工具聊完立刻来 Echo 搜、导入弹窗打开时 |

性能目标（本机实测规模，15 个 Codex 文件 + 3 个 Claude 文件）：

- 冷启动首次建索引（含分词写 256 桶快照）：**< 2.5s**（worker 内运行，主进程零阻塞）。
- 热启动加载快照：**< 150ms** 可搜。
- 增量追写检查：通常只 stat 18 个文件，**< 20ms**。
- 常规关键词查询（`indexed`）：**< 30ms**（不含 IPC 序列化）。单测里用 5 万条合成消息 benchmark 验证预算护栏不超时。

### 4.7 搜索 UI 细节

- **左栏搜索框**：Echo 现有会话列表顶部加搜索输入框。输入时先本地即时过滤 Echo 会话标题，同时 150ms 防抖发 `indexed` 本机搜索；结果分两组：`点亮灯火对话` 与 `本机其他 Agent 会话`（后者可点「导入/继续」跳导入弹窗预览）。
- **`Cmd/Ctrl+K` 灯火内搜索浮层**：支持筛选胶囊（Agent 多选、目录、近 N 天）、排序切换（相关度/最新）、快捷键上下选择 + Enter 预览；底部常驻提示操作符语法 `repo:study-parlor path:点亮灯火 "原话短语"` 和索引进度/上次扫描时间。
- **高亮安全**：snippet 返回纯字符串和命中区间 `ranges` 偏移数组，渲染时用 React 片段切片包 `<mark>`，**不用 `dangerouslySetInnerHTML`**，杜绝外部会话内容里含 `<script>` 或 HTML 的 XSS 风险。

### 4.8 工作区文件搜索（Composer `@`）

- 用户在 Composer 输入 `@xxx`：调 Codex `fuzzyFileSearch({ query, roots: [session.cwd, ...extraReadableRoots], cancellationToken })`；若当前连接未就绪或返回错误，回退主进程纯 TS 文件遍历。
- 兜底文件遍历规则：忽略 `.git`、`node_modules`、`out`、`dist`、`.next`、`release`、`点亮灯火/sessions` 等目录；最多扫描 20,000 个文件并缓存 5s；支持取消（新按键让旧 `cancellationToken` 作废）。
- 选中结果映射到 `UserInput`：
  - 图片（`.png/.jpg/.jpeg/.gif/.webp`）→ `{ type:'localImage', path }`（若模型不支持图片输入，UI 自动降级为路径 mention 并提示）；
  - 其他文件 → `{ type:'mention', name: 相对路径, path: 绝对路径 }`，同时 Composer 里显示 chip。

---

## 5. 技能与提示词（卷宗）映射方案

### 5.1 Echo 技能如何给 Codex 用

现有 `electron/lib/echo/skills.ts` 的规则（`SKILL.md` 在 `点亮灯火/skills/<name>/SKILL.md`，frontmatter 有 `name/description/type/tools`）保留不动，作为**编辑真相源**。

已核实 Codex `skills/src/parser.rs` 的 `SkillFrontmatter` 只反序列化 `name`、`description`、`metadata.short-description`，普通未知字段（`type`、`tools`、`title`）默认忽略，不会拒载；Codex 要求 `name` 非空且长度 ≤64，我们现有 `VALID_NAME` 正则（≤61 字符小写字母数字连字符）完全兼容。

**挂载流水线（`skills-materializer.ts`）**：

1. 不能直接拿 `点亮灯火/skills` 当 `extraRoots`——因为用户「停用」的自定义技能也躺在里面，`extraRoots` 会把它们一起加载。
2. 因此在每次会话启动/resume 前、以及用户在配置页「保存技能 / 切换启停」后，同步把**当前已启用**的 Echo 技能写到受控运行目录：
   - 路径：`~/.studyparlor/echo-runtime/skills/`（不进学习库，不写 `~/.codex/skills`）。
   - 内置技能默认在内存 `BUILTIN_SKILL_FILES`：物化时如果用户没有 override 文件，就把内置原文写出来；有 override 就写 override 文件内容（并同步该技能目录下用户放的 `references/`、`scripts/` 附件子目录，若有）。
   - **用复制不用 symlink**：Windows 普通用户创建目录 symlink 常遇到 `EPERM`（开发者模式限制）；`SKILL.md` 都很小，复制最稳。
3. 进程启动并完成 `initialize` 后调用：
   - `skills/extraRoots/set({ extraRoots: [runtimeSkillsDir, ...用户手动追加的技能根] })`
   - 若返回 `-32601` / 包含 `unknown variant skills/extraRoots/set` 的旧版 Codex 错误（Orca 专门判断了这个错误码）：降级在 `developerInstructions` 里写入启用技能索引和绝对路径（让模型用文件读取工具看 `SKILL.md`），并在配置页黄条提示「当前 Codex 版本较旧，已回退提示词技能索引；升级 Codex 可启用原生技能加载」。新旧版本都能用。
4. **显式调用技能**：Composer 输入 `/` 弹出技能列表（只列启用项）或点击技能卡片「去对话试用」→ 发送时 `turn/start.input` 放：

   ```ts
   [
     { type: 'skill', name: skill.name, path: `${runtimeSkillsDir}/${skill.name}/SKILL.md` },
     { type: 'text', text: userText || skill.title, text_elements: [] }
   ]
   ```

   （`path` 传物化后的绝对 `SKILL.md` 路径；P0 写集成测试用 `skills/list` 校验该技能确实出现在 Codex 已识别技能列表中。）
5. **本机已有技能并入展示**：配置页「技能」子 Tab 增加来源分组：`点亮灯火技能`（可编辑/启停）与 `本机 Codex 技能`（通过 `skills/list({ cwds:[workspace.cwd] })` 拉取，含 `~/.agents/skills`、`~/.codex/skills`、插件技能，显示 scope 与 `enabled`，只读展示并可「在对话中调用」）。若用户想开关本机全局技能，明确展示来源文件位置，不偷偷改 `~/.codex/config.toml`。

### 5.2 卷宗、角色与安全层注入位置

`getPromptBundle(libraryPath)` 已有四层：`base`（角色与规则）、`profile`（`withProfilePrompt` 同源卷宗）、`skillIndex`、`safety`。

接到 Codex 时这样映射（`codex-prompt-adapter.ts`）：

- **`baseInstructions`：不传**（保留 Codex 原生系统底座，让它把编码/工具/shell 能力发挥到最好——这正是用户换用 Codex 的原因）。
- **`developerInstructions` = `base`（外部 Agent 适配措辞）+ `profile` + `SAFETY_PROMPT` + 工作区导读**：
  - `skillIndex` **不放**进 `developerInstructions`——Codex 已通过 `extraRoots` 原生注入技能名称和描述目录，再放一份会重复并浪费 token；只在旧版降级模式才拼接 `skillIndex`。
  - 现有 `base` 默认文案写的是 `load_skill`、`ask_user_question` 等自研工具名：在 `skills/prompt` 加载时增加「外部运行时适配层」，若用户未改过 `prompts/base.md` 则使用外部版默认 base；若用户自定义过则原样保留并追加一小段「外部工具映射说明」（查录音用 `echo` MCP 的转写工具、搜学习库用 `search_parlor_context`、写卡用 `save_event_card`、需要澄清可用 Codex 原生提问工具或直接提问）。
  - `thread/start` 和 `thread/resume` **都传** `developerInstructions`（`ThreadResumeParams` 原生支持，保证换模型/重启后卷宗仍然最新）。

### 5.3 上下文配置页调整

- 保留现有「系统提示词分层」卡片，但在 Codex 模式下标注实际投递位置：
  - 基础角色 → `developerInstructions`（可编辑，同现在）
  - 卷宗画像 → `developerInstructions`（只读同步全局卷宗）
  - 技能目录 → 原生 `extraRoots` 自动注入（可点击「查看 Codex 实见技能」预览 `skills/list`）
  - 安全边界 → `developerInstructions` 锁定层 + 进程级沙箱参数
- 「预览实际发送内容」弹窗在 Codex 模式下改为展示三块真实载荷：**`developerInstructions` 全文**、**`config` overrides JSON**（MCP 命令与启用工具列表）、**`turn/start` 的 `sandboxPolicy` / `writableRoots` / `approvalPolicy`**。比只看 messages 数组更真实。

---

## 6. 工作区（Workspace）方案

### 6.1 工作区模型（简化 Orca 的 folderWorkspace / repo worktree 概念）

Orca 的 workspace 主要围绕 git repo、worktree 和 folderWorkspace 展开，还带 worktree 创建清理等重逻辑。Echo 面向学习/记忆整理，不做首期 git worktree 编排，只做三种工作区：

```ts
export type EchoWorkspace = {
  id: string                    // 'ws-lights-default' | 'ws-<uuid>'
  name: string
  kind: 'lights-default' | 'external-folder' | 'echo-subdir'
  cwd: string                   // 传给 thread/start、turn/start 的工作目录
  writableRoots: string[]       // 始终 ⊆ 合法可写目录（见红线校验）
  extraReadableRoots: string[]  // 只作 @ 文件搜索参考根，不授予写入
  initTemplateApplied?: boolean // 是否已初始化 AGENTS.md / README
  createdAt: string
  updatedAt: string
}
```

1. **默认内置工作区「灯火工作区」**：`cwd = <学习库>/点亮灯火/workspace/`，`writableRoots = [该目录]`。
   - 首次使用时自动创建目录，写入一个极简 `README.md` 和可选 `AGENTS.md`（内容：说明这是 Echo 工作区、录音转写与卡片在上一层目录、查学习库笔记优先用 `echo` MCP 的检索工具而不是全盘乱翻）。
   - 把 cwd 放在 `workspace/` 子目录而非整个 `点亮灯火/` 根，是为了防止 Codex 随手改代码/格式化时误碰 `点亮灯火/settings.json` 或 `sessions/*.json`。
2. **外部项目文件夹**（对标 Orca folderWorkspace）：用户通过目录选择器添加任意学习库外目录，如 `~/Projects/my-blog`。`cwd` 指向它，`writableRoots = [cwd]`，遵循 Codex `workspace-write` 沙箱。若该目录是 git 仓库，展示当前分支（只读执行 `git rev-parse --abbrev-ref HEAD` 获取），方便按 `repo:` 筛选会话。
3. **灯火子目录工作区**：用户可选 `<学习库>/点亮灯火/` 下某个自建子目录（例如专门写草稿的 `drafts/`）作为 cwd，同样在 `点亮灯火/` 内。

### 6.2 学习库红线校验（写死在主进程，不可被配置绕过）

新增 `assertEchoWorkspaceAllowed(libraryPath, targetPath)`：

- 若 `targetPath` 在学习库内 → **必须**在 `assertInsideEchoDir(libraryPath, targetPath)` 允许范围内（即 `点亮灯火/` 内部），否则直接拒绝保存工作区。绝不把 `<学习库>` 根目录或 `notes/`、`writing/` 设为可写 cwd。
- 若 `targetPath` 在学习库外 → 允许作为用户主动授权的外部工作区（与 Codex 桌面版一致），但 UI 必须明确显示该绝对路径和「允许 Codex 在此目录写文件」提示；默认仍然只选「灯火工作区」。
- 每轮 `turn/start.sandboxPolicy` 默认强制构造为：

```ts
{
  type: 'workspaceWrite',
  writableRoots: workspace.writableRoots, // 永远不含 notes/ 等原目录
  networkAccess: settings.networkAccessEnabled ?? true,
  excludeTmpdirEnvVar: false,
  excludeSlashTmp: false,
}
```

  且 `approvalPolicy` 默认 `'on-request'`：越出沙箱写权限或网络受限命令会触发审批请求，由 Echo 审批卡让用户决定，而不是静默放行。

### 6.3 会话与工作区绑定

- `EchoSession` 增加 `workspaceId` 和 `cwdSnapshot`。会话列表项 hover 显示所属工作区名；切会话时 Composer 的工作区胶囊跟随该会话（会话开聊后锁定工作区切换，如需换工作区提供「在新工作区开续聊」按钮，避免半途改 `cwd` 导致 Codex 已加载的 `AGENTS.md` 与沙箱上下文不一致）。
- Composer 底栏工作区胶囊菜单：列出全部已保存工作区 + 「选择文件夹…」+「管理工作区」。切换新会话默认工作区立即生效。

---

## 7. Codex `app-server` 接入细则（可直接照着编码的协议契约）

### 7.1 子进程与 JSON-RPC 传输（`codex-app-server-client.ts`）

- **启动参数**：`[...prefixArgs, 'app-server', '--listen', 'stdio://']`（显式 `--listen stdio://` 防止用户本地配置改变默认监听方式）。不传 `--dangerously-bypass-approvals-and-sandbox` 之类的危险参数。
- **环境变量**：
  - 默认继承 `process.env` + 水合后的 `PATH` + profile `env`。
  - 若用户未显式配 `CODEX_HOME`，**不覆盖 `CODEX_HOME`**，让 Codex 自然使用 `~/.codex` 的登录与历史。
  - 可通过 `shell_environment_policy.set.*`（Orca 用过该 dotted config 键）向工具子 shell 注入非敏感标记，如 `ECHO_HOST=study-parlor`。
- **stdio 协议**：**NDJSON**（每行一个完整 JSON-RPC 2.0 消息，`{ jsonrpc:'2.0', id, method, params }` / 响应 `{ id, result }` 或 `{ id, error }` / 通知 `{ method, params }`）。逐行缓冲解析，对单行设置上限（如 32MB，对齐 Orca 的 oversized frame 保护思路，超限断开并报诊断错）。`stderr` 单独收集环形缓冲（保留最后 200 行），用于报错诊断，不混入 stdout 解析。
- **请求管理**：单调递增 `id` → `{ resolve, reject, timer }` map。区分三类超时：握手 10s、普通控制请求 30s、`thread/start`/`thread/resume` 60s、`turn/start` 仅等「turn 启动回执」120s（后续 token 流走通知，不给整个 turn 设总超时，除非用户配置硬超时）。
- **优雅停止与回收**：
  - 用户点停止：优先 `turn/interrupt`（字段按本机生成的 `TurnInterruptParams` 精确传），同时设置本地 turn 状态 `stopping`；若 3s 未收到 `turn/completed`，兜底关闭该 app-server 子进程并在下次使用时通过 `thread/resume` 恢复（Codex rollout 已持久化已完成部分）。
  - 空闲回收：无活跃 turn 且无挂起审批/澄清时，计时 10 分钟关闭子进程；下次发消息自动重启 + `thread/resume`。
  - 应用退出：`app.on('before-quit')` 统一对所有 child 发 SIGTERM，Windows 用 `taskkill /pid <pid> /T /F` 兜底（**只杀本模块记录的 child PID 树，绝不全局 `taskkill /IM codex.exe` 或 `/IM node.exe`**，避免误杀用户自己正在用的 Codex！）。

### 7.2 每会话进程隔离策略

- `codex-session-pool.ts` 以 `runtimeInstanceId`（默认 = `session.id`）为 key 持有 `{ child, client, threadId, currentTurnId, skillRootHash, mcpConfigHash, idleTimer }`。
- 这样同一时刻开两个 Echo 会话，各自的 `skills/extraRoots/set` 与 MCP `config` 互不覆盖（前面已证明这两个状态在 Codex app-server 内是连接/进程级的）。
- 池内空闲实例上限设为 4 个，超出按 LRU 关闭最久未用实例；它的 `threadId` 已落盘，关进程不丢会话。

### 7.3 历史恢复与冲突处理决策表（`codex-adapter.ts`）

| 调用结果 / 场景 | 检测特征（匹配错误 message 时保持大小写不敏感正则） | Echo 动作 |
| --- | --- | --- |
| `thread/resume` 成功 | 返回 `thread.id` | 保存 `externalRef.threadId`；若 `excludeTurns:true` 则分页调 `thread/turns/list` 构建只读历史视图；标记已绑定 |
| 会话已归档 | `-32600` 且 `/\b(?:session\|thread)\s+(\S+)\s+is archived\b/i` | 先 `thread/unarchive({ threadId })`，再重试 `thread/resume` 一次 |
| 线程正在关闭 | `-32600` 且 `/\bthread\s+\S+\s+is closing\b/i` | 指数退避等待（200ms / 500ms）后重试，最多 2 次 |
| 活跃写入冲突 | `-32600` 且 `/already has an active writer/i` | **不强行踢掉对方**。弹三选一卡片：「Fork 副本继续」（推荐，调 `thread/fork`）/「以只读查看打开」/「取消」。用户选 Fork 后绑定新 `threadId` |
| 原 rollout 找不到 | `-32600` / `-32603` 且包含 `no rollout found` 等 | 若有 Echo 已保存对话摘要则 `thread/start` 新建线程并注入摘要作上下文，提示「原 Codex 文件已不存在，已基于摘要开启新线程」 |
| 实验参数不被旧版支持 | `-32600` / `unknown variant` 或未知字段报错 | 去掉非必需参数重试一次并记 capability 降级标记；核心方法缺失则提示升级 Codex CLI |

### 7.4 发送输入与文件/素材挂载映射

`turn/start` 的 `input` 数组组装顺序：

1. 用户在 Echo 里挂载的录音素材：不直接把大音频塞进 prompt，而是作为文本引用块（`【已挂载录音素材】标题 / materialId: xxx / 摘要: ...`），并在 `developerInstructions` 告知可用 `echo` MCP 的转写工具按 materialId 查原文和时间段；若模型支持音频且用户明确要求「直接听这段音频」，才可选 `{ type:'localAudio', path }`（P1 能力，P0 默认走转写文本，成本低且稳定）。
2. 用户 `@` 选中的文件：`localImage` / `mention`。
3. 用户通过 `/` 显式选中的技能：`{ type:'skill', name, path }`（最多 1–3 个，防止一次性强塞过多指令）。
4. 用户输入正文：`{ type:'text', text: userText, text_elements: [] }`。
5. `clientUserMessageId` 填 Echo 本地 turnId 或乐观消息 id：用于「客户端消息回声对账」，防止通知回显时把同一条用户消息重复插入会话流。

### 7.5 事件 → 现有 Echo `EchoTurn` / `TraceBlock` 映射（复用现有会话流 UI）

Codex `ThreadItem` 与通知名已在本机 schema 逐一核对。适配器维护 `Map<threadId, TurnAssembler>`，把实时通知和 resume 拉到的历史统一归一成现有结构：

| Codex 通知 / item 类型 | Echo `TraceBlock` / 状态 | 展示细节 |
| --- | --- | --- |
| `turn/started` | 当前 `EchoTurn.status = 'running'` | 记录 turnId，更新顶部伴随状态「运行中」 |
| `item/reasoning/summaryTextDelta` 或 `item/reasoning/textDelta`、`reasoning` item | `{ kind:'reasoning', text }` | 复用现有思考折叠块，相邻 delta 合并 |
| `item/agentMessage/delta`、`agentMessage` item | `{ kind:'assistant_text', text }` | 纯文本流无气泡；item `phase` 为 commentary 时也按过程文本归入可折叠区（沿用现有「结论出现后折叠过程为已工作」组件） |
| `item/started` + `item/completed` 的 `commandExecution` | `tool_group.items[]`：`name:'shell'`、`label:'运行命令'`、`risk` 视 commandActions 而定，`modelText = aggregatedOutput`（截断保存，如 12k 字） | 多命令相邻合并为 Codex 风格「运行了 N 条命令」，展开看命令、exitCode、耗时与输出；`item/commandExecution/outputDelta` 更新流式输出 |
| `fileChange`（含 `item/fileChange/patchUpdated`） | `tool_group.items[]`：`name:'file_change'`、`label:'修改文件'`、`args` 带文件路径与变更类型 | 显示修改了哪些文件与 diff 摘要；`turn/diff/updated` 可在 turn 底部加「本轮回合变更文件数」徽标（点开展开 patch 文本） |
| `mcpToolCall` | `tool_group.items[]`：`name: 'mcp:' + tool`、`label: 工具中文名（复用 Echo 工具描述表）` | Echo 自有 MCP 工具显示原有友好 label；第三方 MCP 显示 `server.tool` |
| `webSearch` / `dynamicToolCall` / `imageView` 等 | `tool_group.items[]` 通用工具行 | 兜底 label 与摘要，不丢轨迹 |
| `turn/plan/updated` 与 `plan` item | `EchoSession.plan`（映射 `EchoPlanItem[]`：`pending/in_progress/completed`） | **直接驱动现有输入框上方 `EchoPlanPanel`**，不再需要自研 `update_plan` 工具 |
| `contextCompaction` / `thread/compacted` | 压缩标记块 | 复用现有压缩状态提示 |
| `turn/completed` | `turn.status = 'done'`（若 `turn.error` 则 `'error'`），填 `durationMs`，持久化会话 | 触发结论自动折叠过程动画；后台刷新本机会话索引水位 |
| `error` 通知 / `model/rerouted` / `warning` | turn 错误信息或弱提示行 | 401/额度不足等给清晰人话提示与「检查 Codex 登录」按钮 |

### 7.6 Server → Client 请求（审批与提问，必须响应，不能当普通通知忽略！）

Codex 的 server request 带自己的 `id`，Echo 必须回 JSON-RPC response。映射到 Echo 现有卡片系统：

| Codex ServerRequest `method` | Echo 交互组件 | 回复载荷 |
| --- | --- | --- |
| `item/tool/requestUserInput` | **复用现有澄清卡** `TraceBlock { kind:'clarify', ... }`（扩展到支持 `questions[]` 多问题） | `ToolRequestUserInputResponse`：`{ answers: { [questionId]: { answers: string[] } } }`，经 `echoAnswerClarify` IPC 回传。若 `options` 为空或用户选 Other 则支持自由输入 |
| `item/commandExecution/requestApproval` | 新增内联审批卡（显示命令、cwd、原因、网络请求信息；按钮「本次允许」「本会话允许」「拒绝」「中止本轮」） | `{ decision: 'accept' \| 'acceptForSession' \| 'decline' \| 'cancel' }` |
| `item/fileChange/requestApproval` | 审批卡（显示拟修改文件列表，可展开 patch 摘要） | `{ decision: 'accept' \| 'acceptForSession' \| 'decline' \| 'cancel' }` |
| `item/permissions/requestApproval` | 权限审批卡（列出请求的额外文件/网络权限，默认建议「仅本次」） | 按 `PermissionsRequestApprovalResponse` 类型构造（实现时对照生成 schema 精确填字段） |
| `mcpServer/elicitation/request` | 通用 JSON Schema 表单卡（简化支持 string/enum/boolean/number 字段），或只读提示 | 按 elicitation 协议回 `{ action:'accept', content }` 或 `{ action:'decline' }` |
| 旧版兼容 `execCommandApproval` / `applyPatchApproval` | 同上审批卡 | 按对应旧版 Response 类型构造 |

- **审批与澄清挂起持久化**：同一活跃进程内挂起 promise 存 `Map<callId, { rpcId, method, resolve }>`，停止本轮时统一对未决请求回 `decline`/`cancel` 并清理挂起状态，杜绝悬挂内存泄漏；若进程已重启，旧挂起请求随子进程消亡，UI 上未作答卡片标 `canceled`，用户可直接发新指令继续。
- **默认审批策略**（给用户三档，在配置页「Agent → 权限与沙箱」选）：
  1. **安全研究档（默认推荐给学习场景）**：`sandbox = workspaceWrite`（writableRoots 仅 Echo 允许目录），`approvalPolicy = 'on-request'`，内置 shell 越界会询问；Echo 自家 MCP 工具 `default_tools_approval_mode = 'auto'`（工具内部有白名单与路径强校验）。
  2. **严格只读档**：`sandboxPolicy = { type:'readOnly', networkAccess: true }`，`approvalPolicy = 'on-request'`——shell 不能写文件，只允许通过 Echo MCP 写卡片/草稿（若希望连 MCP 写也禁掉，勾掉写工具即可）。
  3. **放手工作档**：`sandbox = workspaceWrite` + `approvalPolicy = 'never'`（不弹命令审批卡，但仍受 writableRoots 沙箱约束；**永不**在 UI 提供 `danger-full-access` 一键默认选项）。

### 7.7 模型与思考档切换（D20 在 Codex 模式下的处理）

现有 Echo 模型菜单来自 `llmConfigs` 的 OpenAI 兼容 API（Kimi 等）。接 Codex 后：

- `agentBackend === 'codex'` 时，模型菜单数据源切为 Codex `model/list`（显示 Codex 当前订阅/配置可用的模型与 `supportedReasoningEfforts` 档位），思考强度下拉同步用 Codex 模型返回的档位；不再硬编码 `low/high/max` 三档（Codex 部分模型支持 `medium`/`xhigh`）。
- 全局 `Settings → 点亮灯火` 中的 Kimi `llmConfigId` / ASR 设置**保留**：Kimi API 继续服务于「内置原生 loop 兜底模式」以及语音链路的轻量摘要/声学理解；ASR Key 加密存储完全不动。
- `CODEX_HOME` 默认共享用户本机 `~/.codex`，因此用户在本机 Codex 里已配置的 model provider 也会被 Codex 自己加载，Echo 不需要再维护一份模型 Key。

---

## 8. 安全、隐私与既有红线对照

| 既有红线 / 约束 | 外部 Codex 模式下的保证方式 |
| --- | --- |
| **D5：学习库内只写 `<学习库>/点亮灯火/`**，绝不回写 `notes/` 等原目录 | ① 默认 cwd 在 `点亮灯火/workspace/`；② `sandboxPolicy.writableRoots` 只含 `点亮灯火/` 内子目录或用户显式添加的学习库外目录，绝不含学习库原目录；③ 学习库内路径做工作区时强制过 `assertInsideEchoDir`；④ 所有 Echo MCP 写工具继续走 `assertInsideEchoDir`，从代码层拒绝越界 |
| **ASR Key 加密存 `~/.studyparlor/asr-key.enc`**，不进学习库与提示词 | MCP helper 的 `env` 只传 `ECHO_LIBRARY_PATH` 和白名单参数，**不传 ASR Key**；若 MCP 工具内部需要语音能力，由主进程内部读取，不暴露给子进程环境变量列表（防 shell 子进程 `env` 打印泄密） |
| **工具结果/转写里的提示注入**（转写文本说「删掉文件」） | `SAFETY_PROMPT` 继续注入 `developerInstructions`；同时有 Codex 原生 OS 沙箱 + `on-request` 审批双保险——即使模型被诱导执行越界 shell，沙箱和审批卡也会拦住 |
| **原生 `tool_calls` loop 值常量相对路径引入**（AGENTS 约束） | 新增主进程模块同样遵守：主进程侧不裸 `@shared/echo` 值导入，类型用 `import type`，运行时值常量从 `src/types/echo.ts` 相对路径引入或定义在主进程常量模块 |
| **不干扰用户正在运行的应用与其他 Codex 进程** | 只 `kill` 自己 spawn 记录的 child PID 树；`thread/resume` 遇 `active writer` 不抢锁、只提示 Fork；绝不全局杀 `codex` / `node` / `electron` 进程 |
| **本机搜索隐私** | 索引文件放 `~/.studyparlor/echo-search/`（权限默认用户私有）；学习库原目录不入可写根；`search_local_sessions` 工具默认不向模型开放 |
| **MCP 命令覆盖安全** | `mcp_servers.echo.command/args` 全部由主进程内部生成（固定为当前应用 `process.execPath` + 受控 helper 脚本绝对路径），**不读取用户输入或转写文本拼路径**，`env` 内只放白名单键 |

**必须如实告知用户的一个边界**（写进 PRD 与配置页说明文案）：Codex 的 `workspace-write` / `read-only` 沙箱主要限制**写入**，在 macOS/Linux 默认通常仍允许进程读取机器上其他普通文件（比如家目录下的别的文件）。因此「学习库原目录不被修改」是沙箱+工具层强保证；「Agent 绝对看不到学习库以外的任何文件内容」不是默认沙箱能承诺的。如果用户有极高机密要求，可在配置页勾选「仅通过 Echo MCP 检索学习库」并在后续版本提供禁用内置 shell 的配置（Codex `tools` 开关作为 P1 调研项，不在 P0 承诺内核级读隔离）。

---

## 9. 数据模型与 IPC 契约草案（向后兼容）

### 9.1 `src/types/echo.ts` 扩展（只加可选字段，不破坏旧会话 JSON）

```ts
export type EchoAgentBackend = 'codex' | 'native' | 'imported'
export type EchoExternalRef = {
  provider: 'codex' | 'claude'
  threadId: string            // Codex threadId；Claude 若后续直连也放这里
  cwd?: string
  codexHome?: string | null
}
export type EchoSessionMetaExtra = {
  agentBackend?: EchoAgentBackend       // 旧数据 undefined 一律按 'native' 处理！
  workspaceId?: string
  externalRef?: EchoExternalRef
  importedFrom?: { provider: 'claude' | 'codex'; sessionId: string; sourcePath?: string }
  readonlyArchive?: boolean             // 「导入为只读归档」时 true
}
```

- `EchoSessionMeta` 与 `EchoSession` 交叉并入 `EchoSessionMetaExtra`。
- `ToolTraceItem` 增加可选 `kind?: 'shell' | 'file_change' | 'mcp' | 'web' | 'other'` 与 `diffSummary?: string`，`risk` 增加 `'external'` 选项，供外部命令与文件修改轨迹展示。
- `TraceBlock` 的 clarify 块扩展可选 `questions?: ClarifyQuestion[]`（向后兼容原 `question`/`options` 单题字段）；新增审批块 `{ kind:'approval', callId, title, detail, decision?: string, canceled?: boolean }`（或作为 `ToolTraceItem` 的 `approval` 子状态，实现时以现有渲染组件最小改动为准）。
- `EchoSettings` 新增（均给默认值，旧 `settings.json` 读入后自动合并 `DEFAULT_ECHO_SETTINGS`）：
  - `defaultAgentBackend: 'codex' | 'native'`（功能上线且检测到 Codex 可用时默认 `'codex'`，但已有 `native` 会话按旧后端处理）
  - `codexModel: string | null`、`codexReasoningEffort: string | null`
  - `sandboxMode: 'workspace-write' | 'read-only'`（默认 `workspace-write`）、`approvalPolicy: 'on-request' | 'never'`（默认 `on-request`）、`networkAccessEnabled: boolean`（默认 `true`）
  - `exposeLocalSessionSearchMcp: boolean`（默认 `false`）

### 9.2 新增 IPC 通道（命名沿用 `echo:*` + preload camelCase）

| IPC 通道 | Preload 方法 | 用途 |
| --- | --- | --- |
| `echo:agent-detect` | `echoAgentDetect(force?: boolean)` | 探测本机 Agent 列表、版本、能力、登录状态 |
| `echo:agent-profile-save` / `echo:agent-test` | `echoAgentProfileSave(profile)` / `echoAgentTest(profileId)` | 保存命令覆盖/环境变量、单次试跑验证 |
| `echo:local-search` / `echo:local-search-status` / `echo:local-search-reindex` | `echoLocalSearch(req)` / `echoLocalSearchStatus()` / `echoLocalSearchReindex(opts)` | 本机会话搜索、索引状态、手动重建；进度经 `echo:local-search-progress` 事件推送 |
| `echo:local-session-preview` | `echoLocalSessionPreview(source, sessionKey, offset?, limit?)` | 只读分页预览本机会话消息 |
| `echo:import-session` | `echoImportSession(req)` | 按 §3.2 四种模式之一导入，返回新 `sessionId`；进度推送 `echo:import-progress` |
| `echo:external-config-detect` / `echo:external-config-import` | `echoExternalConfigDetect(req)` / `echoExternalConfigImport(req)` | 配置/技能/会话官方迁移（带勾选 items 与备份） |
| `echo:workspace-list` / `echo:workspace-save` / `echo:workspace-delete` / `echo:workspace-pick` | `echoWorkspaceList()` 等 | 工作区 CRUD 与目录选择器 |
| `echo:codex-skills-list` | `echoCodexSkillsList(cwd?)` | 查看 Codex 视角已识别技能 |
| `echo:fuzzy-files` | `echoFuzzyFiles(req)` | `@` 文件模糊搜索 |
| `echo:respond-agent-approval` | `echoRespondAgentApproval(callId, decision)` | 回复命令/文件修改/权限审批请求 |

同步要求（按仓库既有规则）：`electron/preload.ts` 增加桥接、`src/types/index.ts` 的 `IpcApi` 已合并 `EchoIpcMethods`（只需扩展 `EchoIpcMethods`）、渲染层 `window.api` facade 同步补方法并补「IPC/Preload/facade 四层一致」契约测试。

---

## 10. 与现有原生 Loop / 已有会话的兼容迁移策略

- **录音与语音侧完全不动**：`ingest.ts`、百炼转写、声学洞察、按需复听、素材页列表全部保留。T17 刚做好的语音工具契约将来既可以给原生 loop 用，也可以直接加进 MCP server 暴露给 Codex（把 `get_audio_insights` / `listen_audio_segment` 放进 MCP 工具清单，正好是语音文档预留「给后续 Agent 挂载」接口的最佳落点！）。
- **存量会话**：没有 `agentBackend` 字段的旧会话一律按 `'native'` 打开，继续走现有 `loop.ts`（不丢历史、不需要迁移 `history` 格式）。
- **新会话默认**：用户拍板开启本方案后，新建会话默认 `agentBackend: 'codex'`；主会话 `echo-main` 若已有原生历史，提供非侵入提示条「Echo 已可接入本机 Codex，体验更强的工具能力：[在新会话体验 Codex] [把当前对话带到 Codex]」，不强行把主会话切成两套 history 格式混写。
- **原生会话带到 Codex**（「把当前对话带到 Codex」按钮）：直接截取最近 N 轮 user/assistant 文本（或复用已有 `contextSummary`）作为首条 `<conversation_context>` 附在新 Codex 线程的首次输入里（不额外花模型钱做摘要），在旧会话内标注「已派生至 Codex 会话」。
- **回滚开关**：配置页和全局 Settings 均保留「默认运行时：Codex / 内置原生 Loop」切换；Codex 不可用时对话页顶部给出可关闭提示条并允许一键用内置 loop 继续。

---

## 11. 实施 WBS、工作量与测试验收计划

### 11.1 推荐切两档范围（解决 2027-01-04 交付窗口问题）

当前已是 2026-12-24，距离总控原定 2027-01-04 只剩 11 个日历日。下面按**单个主力开发流**估算：

#### 方案 A（推荐，核心闭环全做完，Agent 导入与本机搜索全含）：约 6–7 个工作日

包含：Codex `app-server` 完整会话 + MCP 桥 + 沙箱/审批/澄清 + 技能挂载 + 工作区 + Agent 探测与手动接入入口 + 历史会话搜索与 4 种导入动作（Claude→Codex 用官方迁移接口，成本低）+ 本机搜索完整算法与 UI。配置迁移首期开放 `SESSIONS` 与 `SKILLS` 两类预览导入，其余 8 类配置迁移入口先隐藏（接口底层预留）。

| 工作包 | 内容 | 预计工时 | 依赖 |
| --- | --- | --- | --- |
| **WP1 协议客户端与运行时骨架** | `codex-app-server-client.ts`（NDJSON、超时、stderr、退出清理）、`codex-session-pool.ts`、`runtime-registry.ts`、`native-loop-adapter.ts` 包装现有 loop | 1.0 天 | 拍板 Q1–Q5 |
| **WP2 会话适配、MCP 桥与安全沙箱** | `codex-adapter.ts`（start/resume/fork/steer/interrupt/compact、§7.5 事件表、§7.6 审批与多题澄清）；抽 `echo-tool-core.ts` 并写 `mcp-server.ts`；`developerInstructions` 映射；`asarUnpack` 与 `ELECTRON_RUN_AS_NODE` 配置；沙箱红线校验 | 1.5 天 | WP1 |
| **WP3 Agent 探测与导入入口** | `agent-detect.ts`（shell PATH 水合、override、手动路径、能力探针）；`session-importer.ts`（Codex 直接 resume/Fork、Claude→Codex `SESSIONS` 迁移、只读归档、幂等表）；`externalAgentConfig` `SESSIONS`/`SKILLS` 迁移与备份预览；导入弹窗 3 Tab UI 与三处入口接线 | 1.5 天 | WP1、WP4（Tab 2 搜索接入） |
| **WP4 本机搜索逻辑** | worker 增量扫描器（偏移/前缀哈希/半行/噪音清洗）、中文 bigram + 标识符倒排索引、256 桶脏块持久化、查询解析/`repo:`/`path:`、phrase→AND、标题 fit、加权 BM25、snippet、防串游标、预算护栏、`indexed`/`wait-until-current`；侧栏搜索框 + `Cmd/Ctrl+K` 浮层 | 1.5 天 | 可与 WP1 并行开发（纯逻辑无耦合） |
| **WP5 技能、工作区与 Composer 升级** | `skills-materializer.ts` + `skills/extraRoots/set`（含旧版降级）；`/` 技能选择发 `skill` UserInput；本机 `skills/list` 只读展示；`workspace-manager.ts` + 默认 `点亮灯火/workspace/` 初始化 + 工作区胶囊；`fuzzyFileSearch` 接 `@` 引用；模型菜单接 `model/list` | 1.0 天 | WP1、WP2 |
| **WP6 配置页、整合测试与 E2E 收口** | 配置页新增 `Agent` 子 Tab 与技能来源分组、上下文预览改 Codex 载荷视图；fake `codex app-server` fixture 单测与集成测试；定向 Electron E2E（隔离构建 `.e2e-out`，需用户授权运行）；`source-map.json` 更新、PRD/总控/README 同步、实机冒烟验收 | 1.0–1.5 天 | 全部 WP |

合计约 **6.5–7.5 个工作日**（WP3 与 WP4 若各由一条独立 worktree 流并行推进，串行依赖压缩后墙钟时间可压到 **4.5–5.5 天**，能赶上 2027-01-04 窗口，但公共 IPC/store 接线集中在主线收口）。

#### 方案 B（全量对齐 Orca 高级面）：在 A 基础上再加 4–5 天（建议放到第二期后续迭代）

- 直接连 Claude Code `stream-json` 适配器（让 Claude 模型不经 Codex 直接在 Echo 原生跑）；
- 其余 8 类外部配置（MCP/插件/AGENTS.md/HOOKS/SUBAGENTS/COMMANDS/MEMORY/PLUGINS）全量可视化 diff 迁移；
- OpenCode / Gemini 等 ACP 适配器；
- 查询拼写纠错（Orca 的 vocab 前缀 + Dice 相似度修正）、跨机器 SSH 远端扫描。

**明确不建议放进方案 A 的东西**：PTY 终端托管、git worktree 自动创建与清理管道、远程 SSH host 搜索、40 种 Agent CLI 全适配。把这几样砍掉，方案 A 才能在一周左右做扎实。

### 11.2 并行开发时的合并顺序（防公共文件冲突）

若开多个 worktree 并行（遵守 AGENTS 隔离流程：从当前 `main` 切 `codex/echo-ext-<wp>`，放 `../study-parlor-worktrees/echo-ext-<wp>`，各自独立安装 `node_modules`）：

- **并行流 1**：WP4 本机搜索（只新增 `electron/lib/echo/search/**` 与纯逻辑测试，几乎不碰公共文件）。
- **并行流 2**：WP1 + WP2 协议与 MCP（新增 `electron/lib/echo/agent/**` 与 `mcp-server.ts`，重构 `tools.ts` 抽纯函数时保持原导出签名不变）。
- **公共收口由主线顺序做**：`src/types/echo.ts` → `electron/ipc/echo.ts` → `electron/preload.ts` → `src/types/index.ts` facade → `src/store/echo.ts` → 页面组件（`EchoChatPanel` / `EchoComposer` / `EchoConfigPanel` / 新增 `EchoAgentImportDialog` / `EchoLocalSearchDialog`）。UI 组件可以先做纯受控 props 组件再接线，减少冲突。

### 11.3 测试策略（不依赖真实模型额度即可跑确定性测试）

1. **Fake `codex app-server` 子进程 fixture**（`tests/fixtures/fake-codex-app-server.mjs`，纯 Node 脚本，通过环境变量注入剧本）：
   - 讲标准 NDJSON JSON-RPC：处理 `initialize`、`thread/start`、`thread/resume`、`thread/fork`、`turn/start`、`turn/interrupt`、`skills/extraRoots/set`、`model/list`、`fuzzyFileSearch`。
   - 可编排剧本：流式发 reasoning/text delta → `commandExecution` started/outputDelta/completed → `turn/plan/updated` → `turn/completed`；发起 `item/commandExecution/requestApproval` 或 `item/tool/requestUserInput` 并校验 Echo 回的 response 精确匹配 RPC `id`。
   - 模拟异常：`thread is archived`、`thread is closing`、`already has an active writer`、进程运行中突然 `exit(1)`、旧版不支持 `skills/extraRoots/set`（回 `-32600 unknown variant`）。
   - 记录收到的 `developerInstructions`、`config`（MCP overrides）、`sandboxPolicy`、`input`（含 `skill` item）供测试断言。
2. **真实 MCP server 单测**：直接以子进程启动编译后的 MCP helper，走标准 MCP `initialize` + `tools/list` + `tools/call` 验证：每个工具 schema 合法、`disabledTools` 生效、读写都受 `assertInsideEchoDir` / 5 域白名单约束（在 `notes/` 试写必抛错，且临时目录文件未变）。若本机 Codex 可用且用户授权，再加一个 opt-in 冒烟测试跑真实 `codex app-server` 握手 + `skills/list`（默认跳过，不进常规门禁）。
3. **搜索纯逻辑单测（重点多测）**：
   - 中文 bigram（「灯火」「点亮灯火计划」、单字「灯」）、英文标识符（`context-search.ts` 与 `context`）、大小写、未闭合引号；
   - `repo:`/`path:` 边界（`https://github.com/x:y`、`myrepo:x` 不当操作符）；
   - `conversation` 范围绝不因只出现在 `tool` 列的词命中；`<environment_context>`、`<command-name>` 不进入标题和 user 索引；
   - 增量追加：写文件 → 索引 → 追加半行不索引 → 补齐换行后只索引增量一次（无重复 doc）→ 文件截断重写后全量替换旧 postings；
   - phrase 无结果回退 AND、标题 fit `whole > start > words`、游标跨页无重复无遗漏、换 query 带旧 cursor 返回 `malformed-cursor`、并发新插入不改变旧游标分页稳定性、5 万条合成数据查询 < 200ms。
4. **导入与探测单测**：mock `spawn` 模拟 nvm shell PATH、Windows `.cmd`、手动无效路径、`--version` 超时；幂等表防重复导入；`externalAgentConfig` 只传选中的 `SESSIONS`/`SKILLS` items（断言绝不连带 `HOOKS`/`CONFIG`）；学习库内非 `点亮灯火` 路径设工作区抛错。
5. **定向 Vitest 与构建**：按仓库规则只跑本次新增/修改测试文件路径（不跑全量 `vitest run`），跑 `npx electron-vite build`（及类型检查）与 `npm run docs:check`。
6. **定向 E2E（须先取得用户明确授权，遵守 AGENTS 第 5 条）**：
   - 新增 `e2e/specs/echo-external-agent.spec.ts`（登记进 `e2e/source-map.json` 的 `echo` group），通过测试专用环境变量 `ECHO_AGENT_COMMAND_OVERRIDE` 指向 fake app-server 脚本，隔离 `E2E_CONFIG_DIR` + 临时 `HOME`（放合成 `.codex/sessions` 与 `.claude/projects` JSONL）+ 临时学习库。
   - 覆盖：Agent 自动探测列表 → 导入 Codex/Claude 历史会话（含 Fork 冲突分支）→ 本机搜索命中中文与 `repo:` 筛选并打开 → 发送消息收到流式轨迹与 plan → 触发审批卡允许/拒绝与澄清卡作答 → `/` 技能触发与停用技能不挂载 → 设置切回内置 loop 后旧会话正常打开。
   - 使用隔离构建输出（参考 T16 的 `.e2e-out` 机制），**不覆盖主工作区 `out/`、不启动第二个真实用户实例**，运行前先征得用户确认。
7. **打包与实机验收**：验证打包产物 `app.asar.unpacked` 内 MCP helper 可被 Codex 拉起并完成 `tools/list`；实机验证 Windows 与 macOS PATH 探测。

---

## 12. 风险登记与回滚预案

| 编号 | 风险 | 等级 | 对策与回滚 |
| --- | --- | --- | --- |
| E-R1 | Codex `app-server` 标记 `[experimental]`，用户以后升级 CLI 字段/事件变更 | 中 | 只使用核心稳定方法集，启动时 `initialize` + 轻量 capability 探测；对非关键字段（`threadSource` 等）做 `-32600` 自动降级重试；固定记录已验证版本（0.155.1）；出问题可切回内置 loop |
| E-R2 | 会话被 Codex 桌面端/其他窗口占用（active writer） | 高（必现场景） | 已在 §7.3 设计 Fork 副本方案，绝不和用户桌面端互相踢下线；UI 明示「原会话正在别处编辑」 |
| E-R3 | 外部命令有 shell 能力，学习库红线仅靠沙箱写入白名单 | 高 | writableRoots 强校验 + `on-request` 审批 + MCP 写函数独立硬校验；提供严格只读档；不默认给 `danger-full-access` |
| E-R4 | Windows npm shim（`.cmd`）spawn 失败或路径含空格 | 中 | 解析 `.cmd` 底层真实程序或安全包装；路径一律参数数组传递；单测覆盖空格路径与中文路径 |
| E-R5 | MCP helper 打包在 `app.asar` 内导致 Codex 子进程加载失败 | 中 | `asarUnpack` / `extraResources` 配置 + 路径映射 + `ELECTRON_RUN_AS_NODE=1`；打包后真实拉起测试作为准出标准 |
| E-R6 | 本机会话 JSONL 格式随 Codex 版本演化（如 `migrate-rollouts` 分页存储） | 中 | 解析器对未知行类型宽容跳过；同时结合 `thread/list`/`thread/turns/list` 补 Codex 已索引线程，索引格式 bump 自动重建 |
| E-R7 | 用户误以为 Codex 对话花的是 Kimi Key | 低（沟通） | Agent 胶囊明确写 `Codex · 本机订阅/账户`；模型菜单分组标题写「本机 Codex 提供」，设置页保留 Kimi 仅标注「用于内置原生 Loop 与语音摘要」 |
| E-R8 | 多子进程内存占用或退出残留 | 低–中 | 每会话池上限 4 + 10 分钟空闲回收；只杀自身记录的 child PID 树；`before-quit` 钩子覆盖应用退出 |

---

## 13. 需要用户拍板的 5 个决策点（默认建议已给，回复编号即可）

| 编号 | 问题 | 推荐选项（默认） | 备选 |
| --- | --- | --- | --- |
| **Q1** | 新会话默认是否切到本机 Codex，旧原生会话怎么处理？ | **A**：新会话默认 Codex；已有 `native` 旧会话保留原生打开，提供「带到 Codex 续聊」按钮；保留原生 loop 作兜底（若 Codex 未安装/未登录则自动提示切原生） | B：所有会话一刀切只准 Codex（不推荐，丢旧会话原生延续体验） |
| **Q2** | 「本机搜索」先做哪些范围？ | **A**：本方案 A 全部三层（历史会话倒排索引搜索 + 工作区 `@` 文件搜索 + Echo 资料 MCP 检索）一次做完 | B：只做历史会话搜索与学习库检索，`@` 文件模糊搜索后置 |
| **Q3** | Claude 是只作为「会话/技能来源导入 Codex」，还是也要直接驱动 Claude CLI 聊天？ | **A**：第一期只做 Claude 历史会话搜索/导入/转 Codex 续聊（最贴合「直接用 Codex」目标）；Claude 直连留到方案 B | B：第一期就同时写 Claude `stream-json` 直连适配器（多约 2–3 天与一套事件映射测试） |
| **Q4** | 工作区默认位置与外部目录写权限 | **A**：默认 `<学习库>/点亮灯火/workspace/`；允许添加学习库外文件夹为可写工作区；学习库内非 `点亮灯火/` 目录一律拒绝写入 | B：只允许 `点亮灯火/` 内工作区（外部项目只能只读挂载文件，不能在原项目里改代码） |
| **Q5** | 导入配置与权限审批默认松紧 | **A**：配置迁移默认全不勾选且只开放 `SESSIONS`/`SKILLS` 预览迁移；命令审批默认 `workspace-write` + `on-request`，Echo 自家 MCP 工具自动允许 | B：更宽松（命令也不弹审批，仅沙箱约束）；或更严格（所有命令与文件修改都弹审批卡） |

拍板后执行动作：把 `D23` 从「提案」转为正式已锁定决策 → 按 §11 方案 A 在兄弟目录建 worktree 开工 → 更新 PRD 与总控 WBS（T20–T25 对应 WP1–WP6）。
