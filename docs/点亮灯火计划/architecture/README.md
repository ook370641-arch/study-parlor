---
status: current
verified: 2026-12-26
---

# 跨模块存储与数据边界（现行契约）

## 1. 学习库内统一布局（D28）

用户明确拍板：文章摘要与已有夜航简报摘要共用位置（在学习库），Agent 配置、会话等也在学习库。下表是当前真实路径：

| 数据类别 | 物理位置 | 说明 |
| --- | --- | --- |
| **统一摘要库** | `<学习库>/.catalog.json` | v3 单文件：含 `writing`（原写作 v2 catalog）、`repository`（原仓库 v2 catalog）与 `briefing`（其他域及远端列表条目的 `BriefingSummaryEntry`）。首次读取会把 `writing/.catalog.json`、`repository/.catalog.json` 合并迁入并**在原子写成功后删除旧文件**。 |
| 摘要并发保护 | `electron/lib/writing-catalog.ts` | 所有读写通过 `readStore` / `saveCatalog` / `applyBriefingSummaryUpdates`；批量更新单次读合并 + 临时文件 rename 原子写。写作/仓库分区直接供夜航简报 UI 使用，Agent 读取同一分区。 |
| **共享变更与快照** | `<学习库>/.briefing-changes/journal.json`、`<学习库>/.briefing-changes/snapshots/<sha256>.txt` | 跨夜航简报与 Echo 的变更事件、批次记录、当前指纹基线与内容寻址不可变正文快照。目录以 `.` 开头且不在检索域目录内。 |
| Agent 配置 | `<学习库>/点亮灯火/settings.json`、`<学习库>/点亮灯火/agents/<agentId>/agent.json` | 非敏感 Echo 设置、成员模型/权限/技能子集。 |
| Agent 人设/记忆/产物/工作区 | `<学习库>/点亮灯火/agents/<agentId>/` | `SOUL.md`、`MEMORY.md`、`memory/`、`artifacts/`、`workspace/`。 |
| 会话（Echo 与 Team） | `<学习库>/点亮灯火/sessions/*.json`、`<学习库>/点亮灯火/team-threads/*.json`、`<学习库>/点亮灯火/rooms/main-items.json` | 旧单聊会话与 Team 线程记录、主群消息与主动事件卡均在库内。 |
| **Team 原生 Codex 配置与底层会话** | `<学习库>/点亮灯火/runtime/codex-home/` | 生产默认 `CODEX_HOME`：含独立 `auth.json`、`config.toml`、`sessions/`（原生 rollout）等。首次迁移会从旧 `~/.studyparlor/echo-codex-home` 复制 `auth.json` / `config.toml` / `sessions` / `archived_sessions`（不覆盖新目录已有文件，旧目录保留不破坏）。显式 `codexHomeOverride` 或 `ECHO_CODEX_HOME` 仍优先供测试使用。 |
| 线程技能物化 | `<学习库>/点亮灯火/runtime/skills/<threadId>/` | 每轮从启用的选中技能写出 `SKILL.md` 及 references/scripts/assets，再经 Codex `skills/extraRoots/set` 挂载；测试可用 `ECHO_TEAM_RUNTIME_DIR` 隔离。 |
| 轮询运行状态 | `<学习库>/点亮灯火/briefing-sync.json` | 上次开始/成功时间、上次定时成功本地日期、最近一次批次结果；并发执行状态在内存 single-flight 中。 |

### 红线与例外（必须同时理解）

1. **不改用户原内容**：仍绝不回写 `notes/`、`writing/`、`Anthropic博客/` 等原 `.md` 文章正文/元数据，也不自动替用户把远端新文章保存成 `isSaved`。
2. **目录写权限例外（用户 D28 明确授权）**：学习库内允许写 `<学习库>/点亮灯火/`，并允许维护跨模块共享的 `<学习库>/.catalog.json` 与 `<学习库>/.briefing-changes/`。这是原「只写 `点亮灯火/`」红线的明确扩展，已同步到 `AGENTS.md`。
3. **密钥仍留库外**：ASR Key 继续加密存 `~/.studyparlor/asr-key.enc`；搜索 Key 与 LLM 配置走现有凭据/`state.json` 机制，不写进技能目录或摘要库。库内 `runtime/codex-home/auth.json` 是 Codex 运行时原生认证文件，目录权限按 0700、文件按 0600 尝试收紧。
4. **夜航简报列表缓存**：`anthropicBlogCache` 仍沿用应用 `state.json` 缓存（博客页 UI 实时状态来源），每日轮询通过共享刷新函数更新同一缓存，不另建一份远端列表缓存。个人外部 Codex/Claude 等历史会话是用户选择的本机只读搜索来源，不作为 Echo 自身配置/会话目录。

## 2. 跨模块共享服务（不重复造轮子）

- `electron/lib/anthropic-refresh.ts` → `runAnthropicBlogRefresh`：A 社博客页 `anthropic:discover` IPC 与 Echo 每日轮询共用同一个实现；内部调用原 `discoverArticles`，处理 `metaCache`、`onBackfill` 回填合并与 `state.json` loading/error/articles 写入。真实抓取进程级 single-flight，并发调用共享同一在途结果，同时广播所有订阅者的回填回调。
- `electron/lib/briefing/runtime.ts`：进程内按学习库维护唯一 `BriefingSyncService` 实例。博客 IPC 的 discover/import 成功后调用 `scheduleBriefingActivitySync` 做防抖增量扫描（`blog-realtime`），**只更新摘要库与变更/diff 快照，不主动触发 Agent 回复**。
- `electron/lib/briefing/source-scanner.ts`：统一收集本地 `.md` 与列表项、按 contentHash 判变更、解析现成摘要来源。严格排除 `.guide.md` / `.assistant.md` / `.annotations.md` 边车文件；本地目录或文件读取失败的域不会进入 `completeLocalScopes`，防止误报删除。
- 详细字段与工具契约见 [`../modules/skills/summary-context-and-diff.md`](../modules/skills/summary-context-and-diff.md) 与 [`../modules/skills/triggers-and-agent-events.md`](../modules/skills/triggers-and-agent-events.md)。

## 架构与文档治理决策

跨模块存储与文档治理决策由本模块持有。文档治理补充约定（2026-12-26 用户拍板）：**各模块决策写在对应模块 `README.md` 里，项目总控只写进度与里程碑，不再设集中决策登记表。**

| 编号 | 日期 | 决策内容 | 关键约束 / 理由 | 影响范围 |
| --- | --- | --- | --- | --- |
| D27（已锁定） | 12-26 | **点亮灯火 docs 按模块重构**：分 runtime/conversation/agents/skills/materials/settings 六模块；调研保留；已有正文无损拆分或整体搬移，重构后删除旧 `.md` 文件不留双份 | 用户明确要求「已有的文档不要少内容，尽量只做拆分搬移」「docs 重构之后把旧文档删了不必留下两份」；以哈希/拼回校验保证章节零丢失 | `docs/点亮灯火计划/README.md`、各 `modules/*/README.md`、`docs/README.md` |
| D28（已锁定） | 12-26 | **摘要与 Agent 配置/会话统一在学习库**：文章摘要与夜航简报摘要共用 `<学习库>/.catalog.json`；Agent 配置、记忆、Echo/Team 会话、原生 `CODEX_HOME`（含 rollout）与技能物化均在学习库内 | 统一根 `.catalog.json` v3 分区（writing/repository/briefing），迁移后删除旧两处 `.catalog.json`；`CODEX_HOME` 默认 `<学习库>/点亮灯火/runtime/codex-home` 并从旧 Echo home 迁移；ASR Key 等密钥仍按安全红线存库外 | `writing-catalog.ts`、`context-search.ts`、`codex-home.ts`、`skills-mounter.ts`、`architecture/README.md` |
| D5 | 12-22 | **回写与存储**：回写不做！学习库里也必须有属于点亮灯火的独立文件夹（必须要有）存录音转换记录等 | 强制目录 `<学习库>/点亮灯火/`；任何工具/代码不得写入该目录之外的学习库路径；Key 不放此目录 | 存储层、工具权限 |
