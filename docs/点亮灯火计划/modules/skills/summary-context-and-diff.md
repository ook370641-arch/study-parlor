---
status: current
verified: 2026-12-26
---

# 夜航简报摘要共享库、变更日志与 Diff 契约

## 1. 统一摘要位置（与夜航简报共用）

唯一物理文件：`<学习库>/.catalog.json`，v3 结构：

```json
{
  "version": 3,
  "writing":    { "version": 2, "entries": {}, "groups": {}, "stamped": {} },
  "repository": { "version": 2, "entries": {}, "groups": {}, "stamped": {} },
  "briefing":   { "<itemId>": { "itemId": "...", "domain": "...", "title": "...", "summary": "..." } }
}
```

- 写作文件 `writing/...` 的摘要写 `writing.entries`，仓库文件 `repository/...` 写 `repository.entries`；**夜航简报写作列表、写作助手和 Echo Agent 读的是同一条记录**。`updateEntry` / `applyBriefingSummaryUpdates` 更新摘要时保留 `cover` 等已有字段，墙元数据更新也走同一 store。
- 其他域（`notes/`、学习报告、书籍、已保存博客文件）以及未落本地正文的远端列表条目写顶层 `briefing[itemId]`。读取视图 `loadUnifiedSummaryEntries` 合并三分区但不复制存储。
- **旧位置迁移**：`loadCatalog` / `readStore` 发现旧 `<学习库>/writing/.catalog.json` 或 `repository/.catalog.json` 时合并进根文件（同一 key 以旧文件当前显式写入为准），原子写根文件成功后删除旧文件；损坏 JSON 不阻断，按空条目重建。
- `WritingCatalogEntry` 扩展了可选字段 `contentHash`、`summarySource`、`summaryUpdatedAt`、`tags`；写作 catalog 中原有的 `groups` 分组签名依据条目 `mtimeMs` 计算，摘要更新改变 `mtimeMs` 后，下次 `writing:refreshCatalog` 会按原机制补算分组摘要。

## 2. 摘要来源优先级与何时调 LLM

扫描器 `collectObservedBriefingItems` 对本地 `.md`（排除 `.guide.md` / `.assistant.md` / `.annotations.md` 和点开头路径）按以下顺序选现成摘要：

1. 统一 `.catalog.json` 中**仍然新鲜**的条目摘要：有 `contentHash` 时必须等于当前正文 hash；无 `contentHash` 的旧记录要求 `entry.mtimeMs >= file.mtimeMs`。
2. frontmatter `progress_summary` 或 `summary`。
3. 同主文件名 `.guide.md` 的 `# 背景` 段（提取为纯文本前 320 字；guide 不作为独立 item）。
4. 临时正文摘录（空白归一前 160 字，`summarySource = 'excerpt'`，`needsAiSummary = true`）。

**远端列表条目**（`anthropic` 来源、URL 尚未对应任何本地保存 `.md`）以 `itemId = "url:" + url` 入索引，快照内容是由标题、列表摘要、URL、栏目、发布日期组成的规范化文本，`summarySource = 'listing'`。一旦同一 `source_url` 被保存为本地文章，本地正文 item 优先，不重复出现两条。

摘要生成纪律（`runtime.ts` 默认 summarize）：

- **首轮基线只建档与写快照、复用现成摘要，不批量跑 LLM 补全库**，避免首次上线就烧掉数百次模型请求；基线产生的 `changeCount` 为 0。
- 后续发生变更（added/modified）的条目进入摘要回调：若已有非 excerpt 的可靠摘要来源（frontmatter/guide/listing 等）则直接复用；只有缺现成摘要的变更正文才调用当前 Echo 模型配置生成 60–100 字摘要，写回统一 `.catalog.json`。失败时保留原文摘录/旧摘要，不阻塞 diff 事件落库。

## 3. `context-search` 检索与读取行为

- `search_parlor_context` 索引目录保持 `ECHO_DOMAIN_OPTIONS` 的 5 域（`notes` 含 `notes/` + `repository/`，`study`、`books`、`writing`、`anthropic`），明确排除 `点亮灯火/`、隐藏目录和边车 `.guide.md`。
- 本地文件 summary 直接读统一 `.catalog.json`（所有域），缓存指纹取根 `.catalog.json` 的 mtime/size，并同时检查源文件与 `.guide.md` mtime；远端列表条目也可从统一库进入检索。
- `read_parlor_items` 每次最多 8 个 `item_ids`，参数 `max_chars_per_item`（500–20000，默认 6000）与 `offset`（默认 0）。返回 `content`、`truncated`、`offset`、`totalChars`，截断提示里给出下一页 offset。普通本地路径走 `assertAllowedLibraryRead`（禁路径穿越、禁读 `点亮灯火/` 与越权目录）；形如 `url:...` 的列表条目改读共享快照文本。

## 4. 共享变更日志、快照与 diff

存储目录 `<学习库>/.briefing-changes/`：

- `journal.json`：单文件原子提交 `{ initialized, lastSeq, items, events, batches }`。事件最多保留最近 **5000** 条，批次最多 **300** 批；同一 `batchId` 重放直接返回原结果（`idempotentReplay: true`），不重复写事件或重算摘要。
- `snapshots/<sha256>.txt`：按规范化正文 hash 内容寻址去重保存。**变更事件保存 `beforeHash` 和 `afterHash`，diff 按需从历史快照重算**，因此也能查非相邻版本（传 `from_hash` / `to_hash`）而非只看最新覆盖。当前版本未做快照 blob GC（避免误删可查询历史），磁盘增长受正文 hash 去重控制。
- `added`：基线建立后新出现的 item；`modified`：同 `itemId` 的 contentHash 改变（纯文件 touch、CRLF 变化不会误判）；`removed`：**仅当该 item 所属 `scope` 在本次 `completeScopes` 中且未观察到**才生成。博客栏目失败或目录/文件读取失败不在 `completeScopes` 中，不会制造假删除。`removed` 的远端列表摘要也会从 `briefing` 区清理，历史值仍留在事件 `summaryBefore` 与快照里。
- 行级 diff 使用公共前后缀裁剪 + LCS（超大块回退分段替换），标准 unified 行前缀 ` ` / `-` / `+`，头部带 `--- before` / `+++ after`。

## 5. 工具与 IPC 契约

Team MCP 与旧 `executeEchoTool` 共用执行逻辑，均受全局 `disabledTools` 执行层硬拦截：

1. **`list_briefing_changes`**  
   入参：`since_seq?`、`batch_id?`、`item_id?`、`change_type?`（`added|modified|removed`）、`limit?`（默认 50，范围 1–200）、`order?`（默认 `asc` 便于 `since_seq` 游标正序翻页；UI「最近变更」与查看近期事件用 `desc`）。  
   返回 `structured`：`{ events, nextCursor, total }`；每条含 `seq, eventId, batchId, itemId, title, changeType, summaryBefore, summaryAfter, beforeHash, afterHash, sourceUrl?`。默认不返回大段 diff。
2. **`get_briefing_diff`**  
   入参：`event_ids?`（最多取前 30 个）或 `item_id`（必填其一），可选 `from_hash?`、`to_hash?`、`limit?`（1–50，默认 20）、`max_chars?`（默认 30000，上限 60000）。  
   返回 `structured: { items, truncated }` 以及带字符预算截断的文本视图。
3. 推荐 Agent 调用顺序：`list_briefing_changes(batch_id 或 since_seq)` → 选重要事件 `get_briefing_diff(event_ids)` → 需要全文上下文再 `read_parlor_items`。

主进程渲染侧 IPC（`echo:` 前缀 kebab-case）：

- `echoBriefingSyncStatus` → `echo:briefing-sync-status`
- `echoBriefingSyncNow` → `echo:briefing-sync-now`
- `echoBriefingChanges` → `echo:briefing-changes`
- `echoBriefingDiff` → `echo:briefing-diff`
